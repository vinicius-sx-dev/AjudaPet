import { createHash } from 'node:crypto';
import { z } from 'zod';
import { criarAtendimento } from './agenda.ts';
import type { DateTime } from 'luxon';
import type { EstadoRecorrencia, Prisma } from '@prisma/client';
import { codigoDaFalha, db, ausente, conflito, invalido, mutacao, serializar, type Log, type Tx } from './db.ts';
import { diaLocal, dinheiro, hoje, id, intervalo, iso, objeto, obs, type Intervalo } from './validacao.ts';

export const horizonteDias = 30;
export const limiteDias = 365;
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const modalidade = z.enum(['PETSHOP', 'PROPRIETARIO']);
const regra = objeto({
  animalId: id, diasSemana: z.array(z.number().int().min(1).max(7)).min(1).max(7)
    .transform(dias => [...new Set(dias)].sort()),
  horaInicio: hora, horaFim: hora, inicioLocal: z.iso.date(), fimLocal: z.iso.date().nullable().default(null),
  valorPrevisto: dinheiro, modalidadeRetirada: modalidade, modalidadeDevolucao: modalidade,
  observacoes: obs, servicoIds: z.array(id).min(1).max(100)
    .transform(ids => [...new Set(ids)].sort((a, b) => a - b))
});
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const previaSchema = objeto({ regra, serieId: id.optional() });
export const salvarSchema = objeto({ regra, hash, confirmar: z.literal(true) });
export const editarSchema = salvarSchema.extend({ versao: id });
export const estadoSchema = objeto({ versao: id, removerFuturos: z.boolean(), confirmar: z.literal(true) });
export const sincronizarSchema = objeto({ data: z.iso.date() });
export const resolverSchema = z.discriminatedUnion('acao', [
  objeto({ dataOriginal: z.iso.date(), acao: z.literal('pular') }),
  objeto({ dataOriginal: z.iso.date(), acao: z.literal('associar'), atendimentoId: id }),
  objeto({ dataOriginal: z.iso.date(), acao: z.literal('remarcar'), intervalo })
]);

type Regra = z.infer<typeof regra>;
type Calendario = { inicioLocal: string; fimLocal: string | null; diasSemana: number[] };
type Horario = { horaInicio: string; horaFim: string };
type Alvo = { conflito?: string; blocoId?: number; atendimentoId?: number };

const incluir = {
  servicos: { orderBy: { servicoId: 'asc' } }, animal: { include: { cliente: true } }
} satisfies Prisma.RecorrenciaAtendimentoInclude;
type RegistroSerie = Prisma.RecorrenciaAtendimentoGetPayload<{ include: typeof incluir }>;
type Serie = Omit<RegistroSerie, 'diasSemana'> & { diasSemana: number[] };

// diasSemana é Json no banco e só recebe a lista validada por regra.
const lerSerie = (registro: RegistroSerie): Serie => registro as Serie;

async function buscar(tx: Tx, id: number): Promise<Serie> {
  const serie = await tx.recorrenciaAtendimento.findUnique({ where: { id }, include: incluir });
  if (!serie) throw ausente('Horário fixo não encontrado.');
  return lerSerie(serie);
}

export function intervaloOcorrencia(dia: DateTime, { horaInicio, horaFim }: Horario): Intervalo {
  const converter = (data: DateTime, hora: string): Date => {
    const [hour, minute] = hora.split(':').map(Number);
    return data.set({ hour, minute }).toJSDate();
  };
  return {
    inicio: converter(dia, horaInicio),
    fim: converter(horaFim < horaInicio ? dia.plus({ days: 1 }) : dia, horaFim)
  };
}

export function datasOcorrencias(serie: Calendario, inicio: string, fim: string): string[] {
  const datas: string[] = [];
  for (let dia: DateTime = diaLocal(inicio); iso(dia) <= fim; dia = dia.plus({ days: 1 })) {
    const data = iso(dia);
    if (data >= serie.inicioLocal && (!serie.fimLocal || data <= serie.fimLocal) && serie.diasSemana.includes(dia.weekday)) {
      datas.push(data);
    }
  }
  return datas;
}

const fimHorizonte = (data: string, dias = horizonteDias): string => iso(diaLocal(data).plus({ days: dias - 1 }));
const chaveOcorrencia = (recorrenciaId: number, dataOriginal: string) => ({ recorrenciaId_dataOriginal: { recorrenciaId, dataOriginal } });
const camposAtendimento = (serie: Serie) => ({
  animalId: serie.animalId, servicoIds: serie.servicos.map(s => s.servicoId),
  valorPrevisto: serie.valorPrevisto, modalidadeRetirada: serie.modalidadeRetirada,
  modalidadeDevolucao: serie.modalidadeDevolucao, observacoes: serie.observacoes, statusInicial: 'AGUARDANDO' as const
});

async function ativoCatalogo(tx: Tx, ids: number[]) {
  return (await tx.servico.count({ where: { id: { in: ids }, ativo: true } })) === ids.length;
}

async function compararBloco(tx: Tx, datas: Intervalo, animalId: number, ignorados: number[] = []): Promise<Alvo> {
  const blocos = await tx.blocoHorario.findMany({
    where: { inicio: { lt: datas.fim }, fim: { gt: datas.inicio } },
    select: { id: true, inicio: true, fim: true, automatico: true,
      atendimentos: { select: { id: true, animalId: true } } },
    orderBy: { id: 'asc' }
  });
  for (const bloco of blocos) {
    const visitas = bloco.atendimentos.filter(item => !ignorados.includes(item.id));
    if (bloco.automatico && bloco.atendimentos.length && !visitas.length) continue;
    if (+bloco.inicio !== +datas.inicio || +bloco.fim !== +datas.fim) {
      return { conflito: 'O intervalo se sobrepõe a outro bloco.', blocoId: bloco.id };
    }
    const duplicado = visitas.find(item => item.animalId === animalId);
    return duplicado ? { conflito: 'O animal já está neste bloco.', blocoId: bloco.id, atendimentoId: duplicado.id } : { blocoId: bloco.id };
  }
  return {};
}

async function futurasEditaveis(tx: Tx, id: number, data: string) {
  const registros = await tx.ocorrenciaRecorrencia.findMany({
    where: { recorrenciaId: id, dataOriginal: { gte: data }, excecao: false,
      atendimento: { statusOperacional: 'AGUARDANDO' } },
    include: { atendimento: { select: { blocoHorarioId: true } } },
    orderBy: { dataOriginal: 'asc' }
  });
  return registros.flatMap(({ id, atendimentoId, atendimento }) =>
    atendimentoId !== null && atendimento ? [{ id, atendimentoId, blocoHorarioId: atendimento.blocoHorarioId }] : []);
}

export async function previaSerie(tx: Tx, { regra, serieId }: { regra: Regra; serieId?: number }, data = hoje()) {
  const atual = serieId ? await buscar(tx, serieId) : null;
  if (regra.inicioLocal < data && regra.inicioLocal !== atual?.inicioLocal) throw invalido('Escolha hoje ou uma data futura para o início.');
  diaLocal(regra.inicioLocal);
  if (regra.fimLocal) diaLocal(regra.fimLocal);
  if (regra.fimLocal && regra.fimLocal < regra.inicioLocal) throw invalido('O término deve ser igual ou posterior ao início.');
  if (regra.horaInicio === regra.horaFim) throw invalido('Informe horários diferentes para início e fim.');
  if (!await tx.animal.findUnique({ where: { id: regra.animalId }, select: { id: true } })) throw ausente('Animal não encontrado.');
  if (!await ativoCatalogo(tx, regra.servicoIds)) throw conflito('Selecione serviços ativos no catálogo.');
  const futuras = serieId ? await futurasEditaveis(tx, serieId, data) : [];
  const ignorados = futuras.map(o => o.atendimentoId);
  const excecoes = serieId ? await tx.ocorrenciaRecorrencia.findMany({
    where: { recorrenciaId: serieId, dataOriginal: { gte: data },
      OR: [{ excecao: true }, { atendimento: { statusOperacional: { in: ['RECEBIDO', 'ENTREGUE'] } } }] },
    select: { dataOriginal: true }
  }) : [];
  const preservadas = new Set(excecoes.map(o => o.dataOriginal));
  const inicio = regra.inicioLocal > data ? regra.inicioLocal : data;
  const fim = fimHorizonte(data);
  const ocorrencias: (Intervalo & Alvo & { data: string; preservada?: boolean })[] = [];
  for (const original of datasOcorrencias(regra, inicio, fim)) {
    const intervalo = intervaloOcorrencia(diaLocal(original), regra);
    ocorrencias.push({ data: original, ...intervalo, ...(
      preservadas.has(original) ? { preservada: true } : await compararBloco(tx, intervalo, regra.animalId, ignorados)
    ) });
  }
  const impacto = { futuras: futuras.map(o => [o.id, o.atendimentoId]), ocorrencias, versao: atual?.versao ?? null };
  const assinatura = createHash('sha256').update(JSON.stringify(serializar({ regra, ...impacto }))).digest('hex');
  return { hash: assinatura, ocorrencias, substituir: futuras.length, preservar: excecoes.length, versao: atual?.versao ?? null };
}

async function removerGeradas(tx: Tx, futuras: Awaited<ReturnType<typeof futurasEditaveis>>) {
  if (!futuras.length) return;
  const ids = futuras.map(o => o.atendimentoId);
  const blocos = [...new Set(futuras.map(o => o.blocoHorarioId))];
  await tx.ocorrenciaRecorrencia.updateMany({
    where: { id: { in: futuras.map(o => o.id) } }, data: { estado: 'PENDENTE', atendimentoId: null }
  });
  await tx.atendimento.deleteMany({ where: { id: { in: ids }, statusOperacional: 'AGUARDANDO' } });
  await tx.blocoHorario.deleteMany({ where: { id: { in: blocos }, automatico: true, atendimentos: { none: {} } } });
}

async function gerar(tx: Tx, serie: Serie, data: string) {
  const where = chaveOcorrencia(serie.id, data);
  const anterior = await tx.ocorrenciaRecorrencia.findUnique({ where });
  if (anterior?.excecao || anterior?.atendimentoId ||
      (anterior?.estado === 'CONFLITO' && anterior.versaoSerie === serie.versao)) return anterior;
  const campos = camposAtendimento(serie);
  const intervalo = intervaloOcorrencia(diaLocal(data), serie);
  const alvo = await compararBloco(tx, intervalo, serie.animalId);
  const motivo = !await ativoCatalogo(tx, campos.servicoIds) ? 'A série usa um serviço desativado.' : alvo.conflito;
  const registro: Pick<Prisma.OcorrenciaRecorrenciaUncheckedCreateInput, 'versaoSerie' | 'estado' | 'motivo' | 'atendimentoId'> =
    { versaoSerie: serie.versao, estado: motivo ? 'CONFLITO' : 'GERADA', motivo: motivo ?? null };
  if (!motivo) {
    const blocoHorarioId = alvo.blocoId ?? (await tx.blocoHorario.create({ data: { ...intervalo, automatico: true } })).id;
    registro.atendimentoId = (await criarAtendimento(tx, { ...campos, blocoHorarioId })).id;
  }
  return tx.ocorrenciaRecorrencia.upsert({
    where, update: registro, create: { ...registro, recorrenciaId: serie.id, dataOriginal: data }
  });
}

async function gerarJanela(tx: Tx, serie: Serie, data: string, fim: string) {
  for (const original of datasOcorrencias(serie, data, fim)) await gerar(tx, serie, original);
}

export async function salvarSerie(tx: Tx, serieId: number | undefined, dados: { regra: Regra; hash: string; versao?: number }) {
  const data = hoje();
  const previa = await previaSerie(tx, { regra: dados.regra, serieId }, data);
  if (previa.hash !== dados.hash || (serieId && previa.versao !== dados.versao)) {
    throw conflito('A série ou a agenda mudou. Gere uma nova prévia.', previa);
  }
  const { servicoIds, ...regra } = dados.regra;
  const servicos = { create: servicoIds.map(servicoId => ({ servicoId })) };
  let serie: Serie;
  if (serieId) {
    const atual = await buscar(tx, serieId);
    if (atual.estado === 'ENCERRADA') throw conflito('O horário fixo foi encerrado.');
    await removerGeradas(tx, await futurasEditaveis(tx, serieId, data));
    serie = lerSerie(await tx.recorrenciaAtendimento.update({
      where: { id: serieId }, data: { ...regra, versao: { increment: 1 }, servicos: { deleteMany: {}, ...servicos } }, include: incluir
    }));
    await tx.ocorrenciaRecorrencia.updateMany({
      where: { recorrenciaId: serieId, dataOriginal: { gte: data }, estado: 'CONFLITO', excecao: false },
      data: { estado: 'PENDENTE', motivo: null }
    });
  } else {
    serie = lerSerie(await tx.recorrenciaAtendimento.create({ data: { ...regra, servicos }, include: incluir }));
  }
  if (serie.estado === 'ATIVA') await gerarJanela(tx, serie, data, fimHorizonte(data));
  return detalheSerie(tx, serie.id);
}

export async function mudarEstado(tx: Tx, id: number,
  { versao, removerFuturos }: { versao: number; removerFuturos: boolean }, estado: EstadoRecorrencia) {
  const serie = await buscar(tx, id);
  if (serie.versao !== versao || serie.estado === 'ENCERRADA') throw conflito('Atualize o horário fixo antes de continuar.');
  const data = hoje();
  if (estado !== 'ATIVA' && removerFuturos) await removerGeradas(tx, await futurasEditaveis(tx, id, data));
  const atual = lerSerie(await tx.recorrenciaAtendimento.update({
    where: { id }, data: { estado, versao: { increment: 1 } }, include: incluir
  }));
  if (estado === 'ATIVA') await gerarJanela(tx, atual, data, fimHorizonte(data));
  return detalheSerie(tx, id);
}

export async function detalheSerie(tx: Tx, id: number, pagina = 1) {
  const serie = await buscar(tx, id);
  const ocorrencias = await tx.ocorrenciaRecorrencia.findMany({
    where: { recorrenciaId: id, dataOriginal: { gte: hoje() } },
    include: { atendimento: { select: { bloco: { select: { inicio: true, fim: true } } } } },
    orderBy: { dataOriginal: 'asc' }, skip: (pagina - 1) * 30, take: 30
  });
  return { ...serie, ocorrencias };
}

export async function listarSeries(tx: Tx, { pagina, limite, busca, estado }:
  { pagina: number; limite: number; busca?: string; estado?: EstadoRecorrencia }) {
  const where: Prisma.RecorrenciaAtendimentoWhereInput = { estado, ...(busca && { animal: { OR: [
    { nome: { contains: busca } }, { cliente: { nome: { contains: busca } } }
  ] } }) };
  const [itens, total] = await Promise.all([
    tx.recorrenciaAtendimento.findMany({ where, include: incluir, orderBy: { id: 'desc' }, skip: (pagina - 1) * limite, take: limite }),
    tx.recorrenciaAtendimento.count({ where })
  ]);
  return { itens, total, pagina, limite };
}

export async function conflitosData(tx: Tx, data: string) {
  return tx.ocorrenciaRecorrencia.findMany({
    where: { dataOriginal: data, estado: 'CONFLITO', recorrencia: { estado: 'ATIVA' } },
    select: { motivo: true, recorrenciaId: true, recorrencia: { select: { animal: { select: { nome: true } } } } },
    orderBy: { id: 'asc' }
  });
}

export async function resolverOcorrencia(tx: Tx, id: number, dados: z.infer<typeof resolverSchema>) {
  const serie = await buscar(tx, id);
  const where = chaveOcorrencia(id, dados.dataOriginal);
  const item = await tx.ocorrenciaRecorrencia.findUnique({ where });
  if (!item || item.estado !== 'CONFLITO' || serie.estado !== 'ATIVA' || item.dataOriginal < hoje()) {
    throw conflito('Este conflito não está mais disponível para resolução.');
  }
  let atendimentoId: number | undefined;
  const campos = camposAtendimento(serie);
  if (dados.acao === 'associar') {
    const visita = await tx.atendimento.findUnique({
      where: { id: dados.atendimentoId }, include: { bloco: true, ocorrencia: true, servicos: true }
    });
    const intervalo = intervaloOcorrencia(diaLocal(item.dataOriginal), serie);
    if (!visita || visita.statusOperacional !== 'AGUARDANDO' || visita.animalId !== serie.animalId ||
      visita.ocorrencia || +visita.bloco.inicio !== +intervalo.inicio || +visita.bloco.fim !== +intervalo.fim ||
      visita.servicos.length !== campos.servicoIds.length ||
      visita.servicos.some(s => !campos.servicoIds.includes(s.servicoId))) throw conflito('Selecione um atendimento compatível que esteja aguardando.');
    atendimentoId = visita.id;
  } else if (dados.acao === 'remarcar') {
    const alvo = await compararBloco(tx, dados.intervalo, serie.animalId);
    if (alvo.conflito) throw conflito(alvo.conflito, alvo);
    if (!await ativoCatalogo(tx, campos.servicoIds)) throw conflito('A série usa um serviço desativado.');
    if (dados.intervalo.inicio < diaLocal(hoje()).toJSDate()) throw invalido('Escolha hoje ou uma data futura.');
    atendimentoId = (await criarAtendimento(tx, { ...campos, ...(alvo.blocoId
      ? { blocoHorarioId: alvo.blocoId } : { intervalo: dados.intervalo }) })).id;
  }
  return tx.ocorrenciaRecorrencia.update({
    where, data: { atendimentoId, excecao: true, motivo: null, estado: atendimentoId ? 'GERADA' : 'IGNORADA' }
  });
}

export async function sincronizarData(tx: Tx, data: string) {
  const inicio = hoje();
  if (data < inicio || data > fimHorizonte(inicio, limiteDias + 1)) throw invalido('Escolha uma data entre hoje e os próximos 365 dias.');
  const anterior = iso(diaLocal(data).minus({ days: 1 }));
  const series = await tx.recorrenciaAtendimento.findMany({
    where: { estado: 'ATIVA', inicioLocal: { lte: data }, OR: [{ fimLocal: null }, { fimLocal: { gte: anterior } }] },
    orderBy: { id: 'asc' }, include: incluir
  });
  for (const serie of series) await gerarJanela(tx, lerSerie(serie), anterior < inicio ? inicio : anterior, data);
  return { data, conflitos: await conflitosData(tx, data) };
}

export function iniciarRecorrencias(log: Log = console) {
  let execucao: Promise<void> | undefined;
  let parar = false;
  async function reconciliar() {
    const data = hoje();
    const fim = fimHorizonte(data);
    let ultimo = 0;
    while (!parar) {
      const lote = await db.recorrenciaAtendimento.findMany({
        where: { id: { gt: ultimo }, estado: 'ATIVA', inicioLocal: { lte: fim }, OR: [{ fimLocal: null }, { fimLocal: { gte: data } }] },
        select: { id: true }, orderBy: { id: 'asc' }, take: 20
      });
      const final = lote.at(-1);
      if (!final) break;
      for (const { id } of lote) {
        if (parar) break;
        try {
          const serie = await buscar(db, id);
          const existentes = await db.ocorrenciaRecorrencia.findMany({
            where: { recorrenciaId: id, dataOriginal: { gte: data, lte: fim } },
            select: { dataOriginal: true, atendimentoId: true, excecao: true, estado: true, versaoSerie: true }
          });
          const completos = new Set(existentes.filter(o => o.atendimentoId || o.excecao ||
            (o.estado === 'CONFLITO' && o.versaoSerie === serie.versao)).map(o => o.dataOriginal));
          for (const dia of datasOcorrencias(serie, data, fim)) {
            if (parar) break;
            if (completos.has(dia)) continue;
            await mutacao(async tx => {
              const atual = await buscar(tx, id);
              if (atual.estado === 'ATIVA' && atual.versao === serie.versao) await gerar(tx, atual, dia);
            });
          }
        } catch (erro) {
          log.error({ evento: 'recorrencias_serie', codigo: codigoDaFalha(erro) });
        }
      }
      ultimo = final.id;
    }
  }
  function executar() {
    if (parar || execucao) return;
    execucao = reconciliar().catch(erro => log.error({ evento: 'recorrencias_worker', codigo: codigoDaFalha(erro) }))
      .finally(() => { execucao = undefined; });
  }
  const timer = setInterval(executar, 15 * 60 * 1000);
  timer.unref();
  executar();
  return async () => { parar = true; clearInterval(timer); await execucao; };
}

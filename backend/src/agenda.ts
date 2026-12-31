import { Prisma, type StatusOperacional } from '@prisma/client';
import { calcularPreco, configuracaoPreco, cotarPreco, dadosPreco as schemaPreco, perfilPreco } from './precificacao.ts';
import { db, ausente, conflito, Erro, type Tx } from './db.ts';
import { diaLocal, hoje, type EdicaoAtendimento, type Intervalo, type NovoAtendimento } from './validacao.ts';

export const atendimentoDetalhes = {
  animal: { include: { cliente: true } },
  servicos: { orderBy: { servicoId: 'asc' } }
} satisfies Prisma.AtendimentoInclude;

type Destino = { intervalo?: Intervalo; blocoHorarioId?: number };
type BlocoEsperado = Intervalo & { id: number; atendimentos: { id: number; statusOperacional: StatusOperacional }[] };
// As séries reaproveitam o preço Decimal já persistido. O formulário envia texto validado.
type CriacaoAtendimento = Omit<NovoAtendimento, 'valorPrevisto'> & { valorPrevisto: string | Prisma.Decimal };

function sobreposicao(inicio: Date, fim: Date) {
  return { inicio: { lt: fim }, fim: { gt: inicio } };
}

async function intervaloLivre(tx: Tx, intervalo: Intervalo, id?: number) {
  const { inicio, fim } = intervalo;
  const conflitoAtual = await tx.blocoHorario.findFirst({
    where: { ...sobreposicao(inicio, fim), ...(id && { id: { not: id } }) },
    select: { id: true, inicio: true, fim: true },
    orderBy: { inicio: 'asc' }
  });
  if (conflitoAtual) throw conflito('O intervalo se sobrepõe a um bloco da agenda.', conflitoAtual);
  return intervalo;
}

export async function criarBloco(tx: Tx, intervalo: Intervalo) {
  return tx.blocoHorario.create({ data: await intervaloLivre(tx, intervalo) });
}

export async function editarBloco(tx: Tx, id: number, dados: Intervalo | { novoInicio: Date }) {
  const bloco = await tx.blocoHorario.findUnique({ where: { id } });
  if (!bloco) throw ausente('Bloco não encontrado.');
  if (await tx.atendimento.findFirst({ where: { blocoHorarioId: id, statusOperacional: 'ENTREGUE' } })) {
    throw conflito('O bloco contém atendimento entregue.');
  }
  const intervalo = 'novoInicio' in dados
    ? { inicio: dados.novoInicio, fim: new Date(+dados.novoInicio + (+bloco.fim - +bloco.inicio)) }
    : dados;
  return tx.blocoHorario.update({ where: { id }, data: await intervaloLivre(tx, intervalo, id) });
}

export async function trocarBlocos(tx: Tx, { dia: data, blocos: esperados, adjacentes }:
  { dia: string; blocos: BlocoEsperado[]; adjacentes: boolean }) {
  const dia = diaLocal(data);
  const limite = dia.plus({ days: 1 }).startOf('day');
  const agenda = await tx.blocoHorario.findMany({
    where: sobreposicao(dia.toJSDate(), limite.toJSDate()),
    orderBy: { inicio: 'asc' }
  });
  const indices = esperados.map(esperado => agenda.findIndex(bloco =>
    bloco.id === esperado.id && +bloco.inicio === +esperado.inicio && +bloco.fim === +esperado.fim
  )).sort((a, b) => a - b);
  const falha = (codigo: string, mensagem: string) => new Erro(409, codigo, mensagem);
  const desatualizada = () => falha('AGENDA_ATUALIZADA', 'A agenda mudou. Confira os horários e tente novamente.');
  if (indices[0] < 0 || indices[0] === indices[1] || (indices[1] === indices[0] + 1) !== adjacentes) {
    throw desatualizada();
  }
  const [a, b] = indices.map(i => agenda[i]);
  const ids = [a.id, b.id];
  const atendimentos = await tx.atendimento.findMany({
    where: { blocoHorarioId: { in: ids } },
    select: { id: true, blocoHorarioId: true, statusOperacional: true }
  });
  if (atendimentos.some(item => item.statusOperacional === 'ENTREGUE')) {
    throw falha('BLOCO_PROTEGIDO', 'Um dos horários contém atendimento finalizado e não pode ser movido.');
  }
  for (const bloco of esperados) {
    const atuais = atendimentos.filter(item => item.blocoHorarioId === bloco.id);
    const statusPorId = new Map(bloco.atendimentos.map(item => [item.id, item.statusOperacional]));
    if (atuais.length !== bloco.atendimentos.length || statusPorId.size !== atuais.length
      || atuais.some(item => statusPorId.get(item.id) !== item.statusOperacional)) throw desatualizada();
  }

  const duracaoA = +a.fim - +a.inicio;
  const duracaoB = +b.fim - +b.inicio;
  const inicioA = adjacentes ? +b.fim - duracaoA : +b.inicio;
  const novos = [
    { id: b.id, inicio: a.inicio, fim: new Date(+a.inicio + duracaoB) },
    { id: a.id, inicio: new Date(inicioA), fim: new Date(inicioA + duracaoA) }
  ];
  const [primeiro, segundo] = novos;
  if (primeiro.fim > segundo.inicio || novos.some(bloco => +bloco.inicio < dia.toMillis() || +bloco.fim > limite.toMillis())) {
    throw falha('TROCA_SEM_ESPACO', 'Um dos horários não cabe no espaço disponível para a troca.');
  }
  const ocupado = await tx.blocoHorario.findFirst({
    where: { id: { notIn: ids }, OR: novos.map(({ inicio, fim }) => sobreposicao(inicio, fim)) }
  });
  if (ocupado) throw falha('TROCA_SEM_ESPACO', 'Um dos horários não cabe no espaço disponível para a troca.');

  const resultado = [];
  for (const { id, ...dados } of novos) {
    resultado.push(await tx.blocoHorario.update({ where: { id }, data: dados }));
  }
  return resultado;
}

export async function removerBloco(tx: Tx, id: number) {
  if (await tx.atendimento.findFirst({ where: { blocoHorarioId: id } })) {
    throw conflito('Remova ou mova os atendimentos antes de excluir o bloco.');
  }
  return tx.blocoHorario.delete({ where: { id } });
}

async function blocoDestino(tx: Tx, { intervalo, blocoHorarioId }: Destino) {
  if (intervalo) return criarBloco(tx, intervalo);
  const bloco = await tx.blocoHorario.findUnique({ where: { id: blocoHorarioId } });
  if (!bloco) throw ausente('Bloco não encontrado.');
  return bloco;
}

async function snapshots(tx: Tx, ids: number[], antigos: { servicoId: number; nomeServicoSnapshot: string }[] = []) {
  const catalogo = await tx.servico.findMany({ where: { id: { in: ids }, ativo: true } });
  return ids.map(servicoId => {
    const atual = antigos.find(servico => servico.servicoId === servicoId);
    const nomeServicoSnapshot = atual?.nomeServicoSnapshot ?? catalogo.find(servico => servico.id === servicoId)?.nome;
    if (!nomeServicoSnapshot) throw conflito('Selecione serviços ativos no catálogo.');
    return { servicoId, nomeServicoSnapshot };
  });
}

async function verificarAnimal(tx: Tx, blocoHorarioId: number, animalId: number, id?: number) {
  if (await tx.atendimento.findFirst({
    where: { blocoHorarioId, animalId, ...(id && { id: { not: id } }) }
  })) throw conflito('Este animal já está no bloco selecionado.');
}

export async function criarAtendimento(tx: Tx, dados: CriacaoAtendimento) {
  const { clienteId, animalId, intervalo, blocoHorarioId, servicoIds, statusInicial, salvarPerfilPreco, dadosPreco, ...campos } = dados;
  const animal = await tx.animal.findUnique({ where: { id: animalId } });
  if (!animal) throw ausente('Animal não encontrado.');
  if (clienteId && clienteId !== animal.clienteId) throw conflito('O animal pertence a outro cliente.');
  const bloco = await blocoDestino(tx, { intervalo, blocoHorarioId });
  await verificarAnimal(tx, bloco.id, animalId);
  const servicos = await snapshots(tx, servicoIds);
  let precoDoDia = dadosPreco;
  if (dadosPreco && !dadosPreco.manual) {
    const cotacao = await cotarPreco(tx, { animalId, servicoIds, dados: dadosPreco });
    campos.valorPrevisto = cotacao.sugerido;
    if (cotacao.combinado) precoDoDia = { ...dadosPreco, adicional: 0, desconto: 0, manual: true };
  }
  if (dadosPreco && salvarPerfilPreco) {
    await tx.animal.update({ where: { id: animalId }, data: { perfilPreco: perfilPreco.strip().parse(dadosPreco) } });
  }
  return tx.atendimento.create({
    data: {
      ...campos, dadosPreco: precoDoDia, animalId, blocoHorarioId: bloco.id, statusOperacional: statusInicial,
      recebidoEm: statusInicial === 'RECEBIDO' ? new Date() : null,
      servicos: { create: servicos }
    },
    include: atendimentoDetalhes
  });
}

export async function buscarAtendimento(tx: Tx, id: number) {
  const item = await tx.atendimento.findUnique({ where: { id }, include: atendimentoDetalhes });
  if (!item) throw ausente('Atendimento não encontrado.');
  return item;
}

export async function editarAtendimento(tx: Tx, id: number, dados: EdicaoAtendimento) {
  const { intervalo, blocoHorarioId, servicoIds, revisaoEsperada, salvarPerfilPreco, dadosPreco, ...editaveis } = dados;
  const campos: Prisma.AtendimentoUncheckedUpdateInput = editaveis;
  const atual = await buscarAtendimento(tx, id);
  if (revisaoEsperada && +atual.updatedAt !== +revisaoEsperada) {
    throw conflito('O atendimento mudou em outro aparelho. Confira a agenda atualizada.');
  }
  if (atual.statusOperacional === 'ENTREGUE') throw conflito('Atendimento entregue só admite correção financeira.');
  if (intervalo || blocoHorarioId) {
    const bloco = await blocoDestino(tx, { intervalo, blocoHorarioId });
    await verificarAnimal(tx, bloco.id, atual.animalId, id);
    campos.blocoHorarioId = bloco.id;
  }
  if (servicoIds) {
    const novos = await snapshots(tx, servicoIds, atual.servicos);
    await tx.atendimentoServico.deleteMany({ where: { atendimentoId: id } });
    campos.servicos = { create: novos };
  }
  if (dadosPreco) {
    campos.dadosPreco = dadosPreco;
    if (!dadosPreco.manual) {
      const pedido = { animalId: atual.animalId, servicoIds: servicoIds ?? atual.servicos.map(item => item.servicoId), dados: dadosPreco };
      const cotacao = await cotarPreco(tx, pedido);
      campos.valorPrevisto = cotacao.sugerido;
      if (cotacao.combinado) campos.dadosPreco = { ...dadosPreco, adicional: 0, desconto: 0, manual: true };
    }
    if (salvarPerfilPreco) {
      await tx.animal.update({ where: { id: atual.animalId }, data: { perfilPreco: perfilPreco.strip().parse(dadosPreco) } });
    }
  }
  return tx.atendimento.update({ where: { id }, data: campos, include: atendimentoDetalhes });
}

export async function removerAtendimento(tx: Tx, id: number) {
  const atual = await buscarAtendimento(tx, id);
  if (atual.statusOperacional !== 'AGUARDANDO') throw conflito('Só é possível remover um animal que ainda está aguardando.');
  return tx.atendimento.delete({ where: { id } });
}

export async function receber(tx: Tx, id: number) {
  const atual = await buscarAtendimento(tx, id);
  if (atual.statusOperacional === 'RECEBIDO') return atual;
  if (atual.statusOperacional !== 'AGUARDANDO') throw conflito('O atendimento já foi entregue.');
  return tx.atendimento.update({
    where: { id }, data: { statusOperacional: 'RECEBIDO', recebidoEm: new Date() },
    include: atendimentoDetalhes
  });
}

const detalhesAgenda = {
  ...atendimentoDetalhes,
  ocorrencia: { select: { recorrenciaId: true, dataOriginal: true, excecao: true } }
} satisfies Prisma.AtendimentoInclude;

type VisitaComPreco = Prisma.AtendimentoGetPayload<{ include: typeof atendimentoDetalhes }>;

async function atualizarPrevisoes<T extends VisitaComPreco>(visitas: T[]): Promise<T[]> {
  if (!visitas.some(visita => visita.dadosPreco && visita.statusOperacional !== 'ENTREGUE')) return visitas;
  const registro = await db.configuracaoPrecificacao.findUnique({ where: { id: 1 } });
  const config = configuracaoPreco.safeParse(registro?.dados);
  return visitas.map(visita => {
    if (visita.statusOperacional === 'ENTREGUE') return visita;
    const dados = schemaPreco.safeParse(visita.dadosPreco);
    if (!dados.success || dados.data.manual) return visita;
    const combinado = visita.animal.precoCombinado;
    if (combinado) return { ...visita, valorPrevisto: combinado };
    if (!config.success) return visita;
    try {
      const servicoIds = visita.servicos.map(item => item.servicoId);
      const cotacao = calcularPreco(config.data, { animalId: visita.animalId, servicoIds, dados: dados.data });
      return { ...visita, valorPrevisto: new Prisma.Decimal(cotacao.sugerido) };
    } catch (erro) {
      // Um serviço sem regra continua visível e pode ser corrigido no formulário.
      if (erro instanceof Erro && erro.codigo === 'ENTRADA_INVALIDA') return visita;
      throw erro;
    }
  });
}

export async function agenda(data: unknown) {
  const dia = diaLocal(data);
  const blocos = await db.blocoHorario.findMany({
    where: sobreposicao(dia.toJSDate(), dia.plus({ days: 1 }).startOf('day').toJSDate()),
    include: { atendimentos: { include: detalhesAgenda, orderBy: { id: 'asc' } } },
    orderBy: { inicio: 'asc' }
  });
  const visitas = await atualizarPrevisoes(blocos.flatMap(bloco => bloco.atendimentos));
  const porId = new Map(visitas.map(visita => [visita.id, visita]));
  return blocos.map(bloco => ({ ...bloco, atendimentos: bloco.atendimentos.map(visita => porId.get(visita.id) ?? visita) }));
}

export async function operacional(data: unknown) {
  const dia = diaLocal(data);
  const filtro: Prisma.AtendimentoWhereInput[] = [
    { bloco: sobreposicao(dia.toJSDate(), dia.plus({ days: 1 }).startOf('day').toJSDate()) }
  ];
  if (dia.toISODate() === hoje()) {
    // Inclui recebidos de dias anteriores e os que chegaram antes do dia agendado.
    filtro.push({ statusOperacional: 'RECEBIDO' });
  }
  const visitas = await db.atendimento.findMany({
    where: { OR: filtro },
    include: { ...detalhesAgenda, bloco: true },
    orderBy: [{ bloco: { inicio: 'asc' } }, { id: 'asc' }]
  });
  return atualizarPrevisoes(visitas);
}

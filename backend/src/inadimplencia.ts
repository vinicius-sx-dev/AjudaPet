import { agendarDigest, entregarDigest } from './push.ts';
import type { Prisma } from '@prisma/client';
import { codigoDaFalha, db, mutacao, serializar, snapshot, type Log, type Tx } from './db.ts';
import { estadoDivida, fatosDivida, zero, type Decimal, type DividaFato } from './indicadoresFinanceiros.ts';
import { iso } from './validacao.ts';
import { civilBanco, classificarDivida, dataBanco, dataCivil, inicioCivil, politicaVencimento, vencimentoDe } from './vencimento.ts';

type Situacao = ReturnType<typeof classificarDivida>['situacao'];
type Pessoa = { id: number; nome: string };
interface DividaLinha extends DividaFato {
  id: number; atendimentoId: number; vencimento: Date | null;
  atendimento: { entregueEm: Date | null; animal: Pessoa & { cliente: Pessoa }; servicos: { nomeServicoSnapshot: string }[] };
  cobrancas?: { cobranca: { confirmadaEm: Date | null } }[];
}
type Linha = NonNullable<ReturnType<typeof linhaDivida>>;

const atendimento = {
  select: {
    entregueEm: true,
    animal: { select: { id: true, nome: true, cliente: { select: { id: true, nome: true } } } },
    servicos: { select: { nomeServicoSnapshot: true } }
  }
} satisfies Prisma.DividaSelect['atendimento'];

export function linhaDivida(divida: DividaLinha, corte: Date) {
  const { entregueEm, animal, servicos } = divida.atendimento;
  if (!entregueEm) return null;
  const vencimento = civilBanco(divida.vencimento) ?? vencimentoDe(entregueEm);
  const { saldo, valor, pagamentos, compensacoes } = estadoDivida(divida, corte);
  const { dias, situacao } = classificarDivida(vencimento, saldo, new Date(+corte - 1));
  return {
    id: divida.id, atendimentoId: divida.atendimentoId, entregueEm, cliente: animal.cliente,
    pet: { id: animal.id, nome: animal.nome }, servicos: servicos.map(item => item.nomeServicoSnapshot),
    vencimento, dias, situacao, saldo, valor, valorOriginal: divida.valorOriginal, pagamentos, compensacoes,
    cobrada: divida.cobrancas?.some(item => item.cobranca.confirmadaEm && item.cobranca.confirmadaEm < corte) ?? false
  };
}

async function* lotes(tx: Tx, corte: Date, clienteId?: number): AsyncGenerator<DividaLinha[]> {
  let ultimo = 0;
  while (true) {
    const lote = await tx.divida.findMany({
      where: { id: { gt: ultimo }, createdAt: { lt: corte },
        atendimento: { entregueEm: { lt: corte }, ...(clienteId && { animal: { clienteId } }) } },
      select: { id: true, atendimentoId: true, valorOriginal: true, vencimento: true, atendimento,
        ajustes: { ...fatosDivida.ajustes, where: { createdAt: { lt: corte } }, take: -1 },
        abatimentos: { ...fatosDivida.abatimentos, where: { createdAt: { lt: corte },
          movimentacao: { createdAt: { lt: corte }, OR: [{ estornadaEm: null }, { estornadaEm: { gte: corte } }] }
        } },
        ...(clienteId && { cobrancas: { where: { cobranca: { confirmadaEm: { lt: corte } } }, take: 1,
          select: { cobranca: { select: { confirmadaEm: true } } } } })
      },
      orderBy: { id: 'asc' }, take: 75
    });
    const final = lote.at(-1);
    if (!final) return;
    // cobrancas só é selecionada no detalhe de um cliente, por isso é opcional em DividaLinha.
    yield lote as (typeof lote[number] & Pick<DividaLinha, 'cobrancas'>)[];
    ultimo = final.id;
  }
}

function resumoVazio() {
  return { saldo: zero, clientes: new Set<number>(), pets: new Set<number>(), atendimentos: 0, servicos: 0 };
}

function acumular(resumo: ReturnType<typeof resumoVazio>, item: Linha) {
  resumo.saldo = resumo.saldo.plus(item.saldo);
  resumo.clientes.add(item.cliente.id);
  resumo.pets.add(item.pet.id);
  resumo.atendimentos++;
  resumo.servicos += item.servicos.length;
}

interface FiltroRelatorio {
  data?: string; filtro?: Situacao; busca?: string; clienteId?: number; faixa?: string; ordem?: 'saldo' | 'atraso';
  pagina?: number; limite?: number; resumoApenas?: boolean;
}
interface GrupoCliente extends Pessoa {
  saldo: Decimal; saldoVencido: Decimal; saldoInadimplente: Decimal;
  dias: number; vencimentoMaisAntigo: string; atendimentos: number; dividas: Linha[];
}

export async function relatorio(tx: Tx, { data, filtro, busca, clienteId, faixa, ordem, pagina = 1, limite = 20,
  resumoApenas = false }: FiltroRelatorio = {}, agora = new Date()) {
  const corte = data && data < dataCivil(agora) ? inicioCivil(data).plus({ days: 1 }).toJSDate() : agora;
  const normalizar = (texto: string) => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const termo = normalizar(busca ?? '');
  const grupos = new Map<number, GrupoCliente>();
  const resumo = { receber: resumoVazio(), aVencer: resumoVazio(), vencido: resumoVazio(),
    inadimplente: resumoVazio(), filtrado: resumoVazio() };
  for await (const lote of lotes(tx, corte, clienteId)) {
    for (const divida of lote) {
      const item = linhaDivida(divida, corte);
      if (!item || ![item.cliente.nome, item.pet.nome].some(nome => normalizar(nome).includes(termo))) continue;
      if (item.saldo.gt(0)) {
        acumular(resumo.receber, item);
        acumular(item.dias ? resumo.vencido : resumo.aVencer, item);
        if (item.dias >= 7) acumular(resumo.inadimplente, item);
      }
      if (filtro && !(filtro === 'VENCIDO' ? item.saldo.gt(0) && item.dias > 0 : item.situacao === filtro)) continue;
      const faixaItem = item.dias <= 6 ? '1-6' : item.dias <= 14 ? '7-14' : item.dias <= 30 ? '15-30' : '31+';
      if (faixa && (!item.dias || !item.saldo.gt(0) || faixaItem !== faixa)) continue;
      acumular(resumo.filtrado, item);
      if (resumoApenas) continue;
      const grupo = grupos.get(item.cliente.id) ?? {
        ...item.cliente, saldo: zero, saldoVencido: zero, saldoInadimplente: zero,
        dias: 0, vencimentoMaisAntigo: item.vencimento, atendimentos: 0, dividas: []
      };
      grupo.saldo = grupo.saldo.plus(item.saldo);
      if (item.dias) grupo.saldoVencido = grupo.saldoVencido.plus(item.saldo);
      if (item.dias >= 7) grupo.saldoInadimplente = grupo.saldoInadimplente.plus(item.saldo);
      if (item.saldo.gt(0)) grupo.dias = Math.max(grupo.dias, item.dias);
      if (item.vencimento < grupo.vencimentoMaisAntigo) grupo.vencimentoMaisAntigo = item.vencimento;
      grupo.atendimentos++;
      if (clienteId) grupo.dividas.push(item);
      grupos.set(item.cliente.id, grupo);
    }
  }
  const chaveSaldo = filtro === 'INADIMPLENTE' ? 'saldoInadimplente' : filtro === 'VENCIDO' ? 'saldoVencido' : 'saldo';
  const itens = [...grupos.values()].sort((a, b) =>
    (ordem === 'atraso' ? b.dias - a.dias : b[chaveSaldo].cmp(a[chaveSaldo])) || a.id - b.id);
  const contar = (valor: ReturnType<typeof resumoVazio>) =>
    ({ ...valor, clientes: valor.clientes.size, pets: valor.pets.size });
  return { corte, versaoPolitica: politicaVencimento, total: itens.length,
    resumo: { receber: contar(resumo.receber), aVencer: contar(resumo.aVencer), vencido: contar(resumo.vencido),
      inadimplente: contar(resumo.inadimplente), filtrado: contar(resumo.filtrado) },
    itens: itens.slice((pagina - 1) * limite, pagina * limite) };
}

export async function historicoRelatorios(tx: Tx, limite: number, cursor?: { data: string; versao: string }) {
  const data = cursor && dataBanco(cursor.data);
  const registros = await tx.relatorioInadimplencia.findMany({
    ...(cursor && { where: { OR: [
      { dataLocal: { lt: data } },
      { dataLocal: data, versaoPolitica: { lt: cursor.versao } }
    ] } }),
    orderBy: [{ dataLocal: 'desc' }, { versaoPolitica: 'desc' }],
    take: limite + 1
  });
  const itens = registros.slice(0, limite);
  const ultimo = itens.at(-1);
  return { itens, proximo: ultimo && registros.length > limite
    ? { data: civilBanco(ultimo.dataLocal), versao: ultimo.versaoPolitica } : null };
}

export async function processarInadimplencia(agora = new Date(), { dryRun = false } = {}) {
  const data = dataCivil(agora);
  const corteSnapshot = inicioCivil(data).plus({ hours: 9 }).toJSDate();
  const vencidasAte = dataBanco(iso(inicioCivil(data).minus({ days: 7 })));
  let revisadas = 0;
  let cursor = 0;
  while (true) {
    const lote = await db.divida.findMany({
      where: { id: { gt: cursor }, createdAt: { lt: agora },
        OR: [{ vencimento: { lte: vencidasAte } }, { vencimento: null }] },
      select: { id: true }, orderBy: { id: 'asc' }, take: 75
    });
    const final = lote.at(-1);
    if (!final) break;
    cursor = final.id;
    revisadas += lote.length;
    if (dryRun) continue;
    await mutacao(async tx => {
      const atuais = await tx.divida.findMany({
        where: { id: { in: lote.map(item => item.id) } },
        include: { ...fatosDivida, atendimento, alertas: { orderBy: { id: 'desc' }, take: 1 } }
      });
      for (const divida of atuais) {
        const linha = linhaDivida(divida, agora);
        if (!linha) continue;
        if (linha.situacao !== 'INADIMPLENTE') {
          if (divida.alertas[0] && !divida.alertas[0].resolvidaEm) {
            await tx.alertaInadimplencia.updateMany({ where: { dividaId: divida.id, resolvidaEm: null }, data: { resolvidaEm: agora } });
          }
          continue;
        }
        const marco = Math.floor(linha.dias / 7) * 7;
        const anterior = divida.alertas[0];
        const episodio = (anterior?.episodio ?? 0) + Number(Boolean(anterior?.resolvidaEm));
        if (anterior?.marco === marco && anterior.episodio === episodio) continue;
        await tx.alertaInadimplencia.create({ data: { dividaId: divida.id, marco, episodio, createdAt: agora } });
      }
    });
  }
  if (!dryRun && agora >= corteSnapshot) {
    const chave = { dataLocal: dataBanco(data), versaoPolitica: politicaVencimento };
    const where = { dataLocal_versaoPolitica: chave };
    if (!await db.relatorioInadimplencia.findUnique({ where })) {
      const { resumo } = await snapshot(tx => relatorio(tx, { resumoApenas: true }, corteSnapshot));
      try {
        await db.relatorioInadimplencia.create({ data: { ...chave, corte: corteSnapshot, resumo: serializar(resumo) as Prisma.InputJsonObject } });
      } catch (erro) {
        if (codigoDaFalha(erro) !== 'P2002' || !await db.relatorioInadimplencia.findUnique({ where })) throw erro;
      }
    }
  }
  if (!dryRun && process.env.INADIMPLENCIA_PUSH === '1') {
    await mutacao(tx => agendarDigest(tx, agora));
    await entregarDigest(agora);
  }
  return { revisadas, dryRun };
}

export function iniciarInadimplencia(log: Log = console) {
  let atual: Promise<unknown> | undefined;
  const executar = () => {
    if (atual) return;
    atual = processarInadimplencia()
      .catch(erro => log.error({ evento: 'inadimplencia', codigo: codigoDaFalha(erro) }))
      .finally(() => { atual = undefined; });
  };
  const timer = setInterval(executar, 15 * 60 * 1000);
  executar();
  return async () => { clearInterval(timer); await atual; };
}

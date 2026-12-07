import { createHash } from 'node:crypto';
import { DateTime } from 'luxon';
import { diaLocal, fuso } from './validacao.js';
import { conflito, invalido, serializar } from './db.js';
import { somar, caixa, estadoDivida, fatosDivida } from './indicadoresFinanceiros.js';

export const versaoRelatorio = 1;
const dentro = (data, inicio, fim) => data && data >= inicio && data < fim;
const minimo = (a, b) => a < b ? a : b;

async function fatos(tx, inicio, corte, fimPlanejado) {
  const fim = { lt: corte };
  const animal = { select: { id: true, nome: true, clienteId: true, cliente: { select: { nome: true } } } };
  const [dividas, movimentos, operacao] = await Promise.all([
    tx.divida.findMany({
      where: { createdAt: fim, atendimento: { entregueEm: fim } },
      orderBy: { id: 'asc' },
      include: { ...fatosDivida, atendimento: { select: {
        id: true, entregueEm: true, animal,
        servicos: { orderBy: { servicoId: 'asc' }, select: {
          servicoId: true, nomeServicoSnapshot: true, servico: { select: { nome: true } }
        } }
      } } }
    }),
    tx.movimentacao.findMany({
      where: { OR: [{ createdAt: { gte: inicio, ...fim } }, { estornadaEm: { gte: inicio, ...fim } }] },
      select: { id: true, tipo: true, valor: true, createdAt: true, estornadaEm: true, referenciaOriginalId: true },
      orderBy: { id: 'asc' }
    }),
    tx.atendimento.findMany({
      where: { createdAt: fim, OR: [
        { bloco: { inicio: { lt: fimPlanejado }, fim: { gt: inicio } } },
        { recebidoEm: fim, OR: [{ entregueEm: null }, { entregueEm: { gte: inicio } }] }
      ] },
      select: { id: true, animal, valorPrevisto: true, recebidoEm: true, entregueEm: true,
        modalidadeRetirada: true, modalidadeDevolucao: true, bloco: { select: { inicio: true, fim: true } } },
      orderBy: { id: 'asc' }
    })
  ]);
  return { dividas, movimentos, operacao };
}

export function resumir({ dividas, movimentos, operacao }, inicio, corte, fimPlanejado) {
  const noCorte = dividas.filter(d => d.createdAt < corte && d.atendimento.entregueEm < corte)
    .map(d => ({ ...d, estado: estadoDivida(d, corte) }));
  const antigas = noCorte.filter(d => d.createdAt < inicio && d.atendimento.entregueEm < inicio);
  const coorte = noCorte.filter(d => dentro(d.atendimento.entregueEm, inicio, corte));
  const inicioContas = antigas.map(d => estadoDivida(d, inicio));
  const total = (lista, chave) => somar(lista.map(item => item.estado[chave]));
  const faturado = total(coorte, 'valor');
  const novasDividas = somar(noCorte.filter(d => d.createdAt >= inicio || d.atendimento.entregueEm >= inicio)
    .map(d => d.valorOriginal));
  const saldoInicial = somar(inicioContas.map(e => e.saldo));
  const saldoGeral = total(noCorte, 'saldo');
  const ajustes = total(noCorte, 'valor').minus(somar(inicioContas.map(e => e.valor))).minus(novasDividas);
  const pagamentosLiquidos = total(noCorte, 'pagamentos').minus(somar(inicioContas.map(e => e.pagamentos)));
  const compensacoesLiquidas = total(noCorte, 'compensacoes').minus(somar(inicioContas.map(e => e.compensacoes)));
  const pagosAntigos = total(antigas, 'pagamentos').minus(somar(inicioContas.map(e => e.pagamentos)));
  const pagamentosNovosAntigos = somar(antigas.flatMap(d => d.abatimentos.filter(a =>
    a.movimentacao.tipo === 'PAGAMENTO' && !a.movimentacao.referenciaOriginalId &&
    dentro(a.movimentacao.createdAt, inicio, corte) && a.createdAt < corte
  ).map(a => a.valor)));

  const servicos = new Map();
  for (const { atendimento } of coorte) {
    for (const linha of atendimento.servicos) {
      const item = servicos.get(linha.servicoId) ?? {
        id: linha.servicoId, nome: linha.servico.nome, quantidade: 0, variantes: []
      };
      item.quantidade++;
      if (!item.variantes.includes(linha.nomeServicoSnapshot)) item.variantes.push(linha.nomeServicoSnapshot);
      servicos.set(linha.servicoId, item);
    }
  }
  const previstos = operacao.filter(a => a.bloco.inicio < fimPlanejado && a.bloco.fim > inicio && a.createdAt < corte);
  const recebidos = operacao.filter(a => dentro(a.recebidoEm, inicio, corte));
  const pendentes = operacao.filter(a => a.recebidoEm < corte && a.recebidoEm && (!a.entregueEm || a.entregueEm >= corte));
  return {
    previstos: previstos.length, entregas: coorte.length, recebidos: recebidos.length,
    retiradasPetshop: recebidos.filter(a => a.modalidadeRetirada === 'PETSHOP').length,
    devolucoesPetshop: operacao.filter(a => dentro(a.entregueEm, inicio, corte) && a.modalidadeDevolucao === 'PETSHOP').length,
    aguardando: previstos.filter(a => !a.recebidoEm || a.recebidoEm >= corte).length,
    pendentes: pendentes.map(a => ({ id: a.id, animal: a.animal.nome, clienteId: a.animal.clienteId })),
    pets: new Set(coorte.map(d => d.atendimento.animal.id)).size,
    clientes: new Set(coorte.map(d => d.atendimento.animal.clienteId)).size,
    servicos: [...servicos.values()].sort((a, b) => a.id - b.id),
    faturado, previsao: somar(previstos.map(a => a.valorPrevisto)),
    ticketMedio: coorte.length ? faturado.div(coorte.length) : null,
    caixa: caixa(movimentos, inicio, corte),
    coorte: { pagamentos: total(coorte, 'pagamentos'), compensacoes: total(coorte, 'compensacoes'), saldo: total(coorte, 'saldo') },
    pagosAntigos, pagamentosNovosAntigos, realocacaoAntigas: pagosAntigos.minus(pagamentosNovosAntigos),
    contas: { saldoInicial, novasDividas, ajustes, pagamentosLiquidos, compensacoesLiquidas, saldoGeral },
    detalhes: coorte.map(({ atendimento, estado }) => ({
      id: atendimento.id, entregueEm: atendimento.entregueEm, animal: atendimento.animal,
      servicos: atendimento.servicos, valor: estado.valor, saldo: estado.saldo
    }))
  };
}

function periodo(data, agora) {
  const dia = diaLocal(data ?? DateTime.fromJSDate(agora, { zone: fuso }).toISODate());
  if (dia.toMillis() > +agora) throw invalido('Escolha hoje ou uma data anterior.');
  return dia;
}

const variacao = (atual, anterior) => anterior.isZero() ? null
  : atual.minus(anterior).div(anterior.abs()).times(100).toDecimalPlaces(2).toNumber();

export async function balanco(tx, data, agora = new Date()) {
  const inicio = periodo(data, agora).startOf('week');
  const fim = inicio.plus({ weeks: 1 });
  const anterior = inicio.minus({ weeks: 1 });
  const corte = minimo(fim.toJSDate(), agora);
  const registros = await fatos(tx, anterior.toJSDate(), corte, fim.toJSDate());
  const resumo = resumir(registros, inicio.toJSDate(), corte, fim.toJSDate());
  const base = resumir(registros, anterior.toJSDate(), inicio.toJSDate(), inicio.toJSDate());
  const serie = [];
  for (let dia = inicio; +dia < +corte; dia = dia.plus({ days: 1 })) {
    const fimDia = dia.plus({ days: 1 }).toJSDate();
    const { faturado, caixa, entregas } = resumir(registros, dia.toJSDate(), minimo(fimDia, corte), fimDia);
    serie.push({ data: dia.toISODate(), faturado, caixa, entregas });
  }
  return { inicio: inicio.toISODate(), fim: fim.minus({ days: 1 }).toISODate(), corte, parcial: corte < fim.toJSDate(),
    resumo, serie, comparacao: { base: 'Semana anterior completa', faturado: base.faturado,
      caixa: base.caixa.liquido, variacaoFaturado: variacao(resumo.faturado, base.faturado),
      variacaoCaixa: variacao(resumo.caixa.liquido, base.caixa.liquido) } };
}

function canonico(valor) {
  if (Array.isArray(valor)) return valor.map(canonico);
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(Object.keys(valor).sort().map(chave => [chave, canonico(valor[chave])]));
  }
  return valor;
}

export async function previaFechamento(tx, data, agora = new Date()) {
  const inicio = periodo(data, agora);
  const fim = inicio.plus({ days: 1 }).toJSDate();
  const corteEm = minimo(fim, agora);
  const registros = await fatos(tx, inicio.toJSDate(), corteEm, fim);
  const resumo = serializar(resumir(registros, inicio.toJSDate(), corteEm, fim));
  const hash = createHash('sha256').update(JSON.stringify(canonico({ data, versaoRelatorio, resumo }))).digest('hex');
  const ultimo = await tx.fechamentoDiario.findFirst({ where: { dataLocal: data }, orderBy: { revisao: 'desc' } });
  return { dataLocal: data, corteEm, resumo, hash, versaoRegra: versaoRelatorio,
    retroativo: corteEm.getTime() === fim.getTime(), ultimo, desatualizado: Boolean(ultimo && ultimo.hash !== hash) };
}

export async function fecharDia(tx, data, { hash }, agora = new Date()) {
  const previa = await previaFechamento(tx, data, agora);
  if (hash !== previa.hash) throw conflito('Os dados mudaram. Abra uma nova prévia antes de fechar o dia.');
  if (previa.ultimo?.hash === hash) return previa.ultimo;
  return tx.fechamentoDiario.create({ data: {
    dataLocal: data, revisao: (previa.ultimo?.revisao ?? 0) + 1, geradoEm: agora,
    corteEm: previa.corteEm, resumo: previa.resumo, hash, versaoRegra: versaoRelatorio
  } });
}

export async function fechamentos(tx, { inicio, fim, pagina }, dataLocal) {
  if (inicio && fim && inicio > fim) throw invalido('O fim deve ser igual ou posterior ao início.');
  const where = dataLocal ? { dataLocal } : { dataLocal: { gte: inicio, lte: fim } };
  const [itens, total] = await Promise.all([
    tx.fechamentoDiario.findMany({
      where, orderBy: [{ dataLocal: 'desc' }, { revisao: 'desc' }], skip: (pagina - 1) * 20, take: 20,
      ...(!dataLocal && { omit: { resumo: true } })
    }), tx.fechamentoDiario.count({ where })
  ]);
  return { itens, total, pagina, limite: 20 };
}

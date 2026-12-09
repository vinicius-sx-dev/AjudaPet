import { civilBanco, vencimentoDe, inicioCivil, dataCivil } from './vencimento.js';
import { Decimal, zero, somar, estadoDivida, fatosDivida } from './indicadoresFinanceiros.js';
import { ausente } from './db.js';

const dia = 86400000;
export const formula = Object.freeze({
  versao: 'v1', visita: 10, servico: 2, carenciaDias: 7, limitePorDivida: 30,
  bonus: [[1, 8], [7, 4], [15, 1]]
});

export function metricasDivida(divida, corte, versao = 'v1') {
  const estado = estadoDivida(divida, corte);
  const origem = divida.atendimento.entregueEm;
  const limite = +corte - 1;
  if (!origem || divida.abatimentos.some(item => !item.createdAt || !item.movimentacao.createdAt)) {
    return { ...estado, insuficiente: true, penalidade: zero, dias: null, bonus: 0, atraso: false };
  }
  const vencimento = versao === 'v2' ? civilBanco(divida.vencimento) ?? vencimentoDe(origem) : null;
  const primeiroAtraso = vencimento && inicioCivil(vencimento).plus({ days: 1 });
  const eventos = [];
  for (const ajuste of divida.ajustes) {
    eventos.push({ tempo: +ajuste.createdAt, ordem: 0, id: ajuste.id, valor: ajuste.valorPosterior });
  }
  const vigentes = new Set(estado.abatimentos.map(item => item.id));
  for (const item of divida.abatimentos) {
    const inicio = Math.max(+item.createdAt, +item.movimentacao.createdAt);
    const estorno = item.movimentacao.estornadaEm;
    if (estorno && +estorno <= inicio) continue;
    eventos.push({ tempo: inicio, ordem: 2, id: item.id, delta: item.valor, efetivo: vigentes.has(item.id) ? item.valor : zero });
    if (estorno) eventos.push({ tempo: +estorno, ordem: 1, id: item.id, delta: item.valor.negated() });
  }
  eventos.sort((a, b) => a.tempo - b.tempo || a.ordem - b.ordem || a.id - b.id);
  let valor = divida.valorOriginal;
  let abatido = zero;
  let efetivo = zero;
  let quitadaEm = null;
  let cursor = +origem;
  let penalidade = zero;
  const integrar = fim => {
    if (primeiroAtraso) {
      const inicio = inicioCivil(dataCivil(new Date(Math.max(cursor, +primeiroAtraso))));
      const primeiro = +inicio < cursor ? inicio.plus({ days: 1 }) : inicio;
      const ultimo = inicioCivil(dataCivil(new Date(fim - 1)));
      const dias = ultimo.diff(primeiro, 'days').days + 1;
      if (dias > 0 && valor.gt(0) && valor.gt(abatido)) {
        const fracao = Decimal.min(1, valor.minus(abatido).div(valor));
        penalidade = Decimal.min(formula.limitePorDivida, penalidade.plus(fracao.times(dias)));
      }
      return;
    }
    const primeiro = Math.max(formula.carenciaDias + 1, Math.ceil((cursor - +origem) / dia));
    const ultimo = Math.floor((fim - 1 - +origem) / dia);
    if (ultimo >= primeiro && valor.gt(0) && valor.gt(abatido)) {
      const fracao = Decimal.min(1, valor.minus(abatido).div(valor));
      penalidade = Decimal.min(formula.limitePorDivida, penalidade.plus(fracao.times(ultimo - primeiro + 1)));
    }
  };
  for (let i = 0; i < eventos.length;) {
    const tempo = eventos[i].tempo;
    if (tempo > limite) break;
    integrar(tempo);
    while (eventos[i]?.tempo === tempo) {
      const evento = eventos[i++];
      if (evento.valor !== undefined) valor = evento.valor;
      if (evento.delta) abatido = abatido.plus(evento.delta);
      if (evento.efetivo) efetivo = efetivo.plus(evento.efetivo);
    }
    if (valor.gt(0) && efetivo.gte(valor)) quitadaEm ??= tempo;
    else quitadaEm = null;
    cursor = tempo;
  }
  integrar(limite + 1);
  const elegivel = quitadaEm !== null && estado.valor.gt(0) && estado.saldo.isZero() && estado.compensacoes.isZero();
  const dias = elegivel ? Math.max(0, quitadaEm - +origem) / dia : null;
  const bonus = dias === null ? 0 : (formula.bonus.find(([ate]) => dias <= ate)?.[1] ?? 0);
  const diasAtraso = vencimento ? inicioCivil(dataCivil(new Date(limite))).diff(inicioCivil(vencimento), 'days').days : 0;
  return { ...estado, dias, bonus, penalidade,
    pontual: elegivel && (vencimento ? dataCivil(new Date(quitadaEm)) <= vencimento : dias <= formula.carenciaDias),
    inadimplente: estado.saldo.gt(0) && diasAtraso >= 7,
    atraso: estado.saldo.gt(0) && (vencimento ? diasAtraso > 0 : limite - +origem > formula.carenciaDias * dia) };
}

export function pontuar(atendimentos, corte, versao = 'v1') {
  const visitas = atendimentos.length;
  const servicos = atendimentos.reduce((total, item) => total + item._count.servicos, 0);
  const dividas = atendimentos.filter(item => item.divida).map(item => metricasDivida({
    ...item.divida, atendimento: item
  }, corte, versao));
  const elegiveis = dividas.filter(item => item.dias !== null);
  const pontuais = elegiveis.filter(item => item.pontual).length;
  const pontosVisitas = visitas * formula.visita;
  const pontosServicos = servicos * formula.servico;
  const bonusPagamentos = dividas.reduce((total, item) => total + item.bonus, 0);
  const penalidade = somar(dividas.map(item => item.penalidade));
  const penalidadeArredondada = penalidade.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  return {
    visitas, servicos, score: pontosVisitas + pontosServicos + bonusPagamentos - penalidadeArredondada,
    pontosVisitas, pontosServicos, bonusPagamentos, penalidade: penalidade.toFixed(6), penalidadeArredondada,
    elegiveis: elegiveis.length, pontuais, pontualidade: elegiveis.length ? pontuais / elegiveis.length : null,
    diasMedios: elegiveis.length ? elegiveis.reduce((total, item) => total + item.dias, 0) / elegiveis.length : null,
    saldo: somar(dividas.map(item => item.saldo)), atraso: dividas.some(item => item.atraso),
    inadimplente: dividas.some(item => item.inadimplente),
    dividasAbertas: dividas.filter(item => item.saldo.gt(0)).length,
    dividasCompensadas: dividas.filter(item => item.compensacoes.gt(0)).length,
    dadosInsuficientes: dividas.some(item => item.insuficiente)
  };
}

export async function ranking(tx, { busca, filtro, pagina = 1, limite = 20, clienteId } = {}, corte = new Date()) {
  const clientes = await tx.cliente.findMany({ select: { id: true, nome: true, animais: { select: { nome: true } } } });
  const atendimentos = await tx.atendimento.findMany({
    where: { statusOperacional: 'ENTREGUE', entregueEm: { lt: corte } },
    select: {
      entregueEm: true, animal: { select: { clienteId: true } },
      _count: { select: { servicos: true } },
      divida: { include: fatosDivida }
    }
  });
  const grupos = new Map();
  for (const item of atendimentos) {
    const id = item.animal.clienteId;
    if (!grupos.has(id)) grupos.set(id, []);
    grupos.get(id).push(item);
  }
  const ordem = new Intl.Collator('pt-BR', { sensitivity: 'base' });
  const lista = clientes.map(cliente => ({ ...cliente, ...pontuar(grupos.get(cliente.id) ?? [], corte, 'v2') }))
    .sort((a, b) => b.score - a.score || b.visitas - a.visitas || ordem.compare(a.nome, b.nome) || a.id - b.id)
    .map((item, i) => ({ ...item, posicao: i + 1 }));
  const metadados = { calculadoEm: corte, versaoFormula: 'v2' };
  if (clienteId) {
    const detalhe = lista.find(item => item.id === clienteId);
    if (!detalhe) throw ausente('Cliente não encontrado.');
    return { ...metadados, ...detalhe };
  }
  const normalizar = texto => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');
  const termo = normalizar(busca ?? '');
  const filtrados = lista.filter(item =>
    (!filtro || item.atraso === (filtro === 'com-atraso')) &&
    [item.nome, ...item.animais.map(animal => animal.nome)].some(nome => normalizar(nome).includes(termo)));
  return { ...metadados, total: filtrados.length, pagina, limite, itens: filtrados.slice((pagina - 1) * limite, pagina * limite) };
}

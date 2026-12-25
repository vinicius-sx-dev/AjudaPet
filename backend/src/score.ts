import { DateTime } from 'luxon';
import { fuso } from './validacao.ts';
import { civilBanco, vencimentoDe, inicioCivil, dataCivil } from './vencimento.ts';
import { Decimal, zero, estadoDivida, fatosDivida, type DividaFato } from './indicadoresFinanceiros.ts';
import { ausente, type Tx } from './db.ts';

type Versao = 'v1' | 'v2';
type DividaPontuada = DividaFato & { vencimento?: Date | null };
interface Visita { entregueEm: Date | null; _count: { servicos: number }; divida: DividaPontuada | null }
interface Evento { tempo: number; ordem: number; id: number; valor?: Decimal; delta?: Decimal; efetivo?: Decimal }

const dia = 86400000;
export const formula = Object.freeze({
  versao: 'v1', visita: 10, servico: 2, carenciaDias: 7, limitePorDivida: 30,
  bonus: [[1, 8], [7, 4], [15, 1]]
});

function memoCivil<K, V>(calcular: (chave: K) => V) {
  const valores = new Map<K, V>();
  return (chave: K): V => {
    const conhecido = valores.get(chave);
    if (conhecido !== undefined) return conhecido;
    const valor = calcular(chave);
    if (valores.size >= 2048) for (const antiga of valores.keys()) { valores.delete(antiga); break; }
    valores.set(chave, valor);
    return valor;
  };
}

function contextoCivil() {
  const inicio = memoCivil(inicioCivil);
  const data = memoCivil((ms: number) => dataCivil(new Date(ms)));
  const vencimento = memoCivil((ms: number) => vencimentoDe(new Date(ms)));
  const diaSeguinte = memoCivil((dia: string) => inicio(dia).plus({ days: 1 }));
  const diferenca = memoCivil((chave: string) => {
    const [final, primeiro] = chave.split(':').map(Number);
    return DateTime.fromMillis(final, { zone: fuso }).diff(DateTime.fromMillis(primeiro, { zone: fuso }), 'days').days;
  });
  return { inicio, data, vencimento, diaSeguinte,
    diferenca: (final: DateTime, primeiro: DateTime) => diferenca(+final + ':' + +primeiro) };
}

type Civil = ReturnType<typeof contextoCivil>;
interface Metrica extends ReturnType<typeof estadoDivida> {
  insuficiente?: boolean; penalidade: Decimal; dias: number | null; bonus: number;
  pontual?: boolean; inadimplente?: boolean; atraso: boolean;
}

export function metricasDivida(divida: DividaPontuada & { atendimento: { entregueEm: Date | null } }, corte: Date,
  versao: Versao = 'v1', civil?: Civil): Metrica {
  const estado = estadoDivida(divida, corte);
  const origem = divida.atendimento.entregueEm;
  const limite = +corte - 1;
  if (!origem || divida.abatimentos.some(item => !item.createdAt || !item.movimentacao.createdAt)) {
    return { ...estado, insuficiente: true, penalidade: zero, dias: null, bonus: 0, atraso: false };
  }
  const vencimento = versao === 'v2' ? civilBanco(divida.vencimento) ?? (civil ? civil.vencimento(+origem) : vencimentoDe(origem)) : null;
  const primeiroAtraso = vencimento && (civil ? civil.diaSeguinte(vencimento) : inicioCivil(vencimento).plus({ days: 1 }));
  const data = (instante: number): string => civil ? civil.data(instante) : dataCivil(new Date(instante));
  const inicioDoDia = (data: string): DateTime => civil ? civil.inicio(data) : inicioCivil(data);
  const diferenca = (fim: DateTime, inicio: DateTime): number => civil ? civil.diferenca(fim, inicio) : fim.diff(inicio, 'days').days;
  const eventos: Evento[] = [];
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
  let quitadaEm: number | null = null;
  let cursor = +origem;
  let penalidade = zero;
  const integrar = (fim: number): void => {
    if (primeiroAtraso) {
      const dataInicio = data(Math.max(cursor, +primeiroAtraso));
      const inicio = inicioDoDia(dataInicio);
      const primeiro = +inicio < cursor ? (civil ? civil.diaSeguinte(dataInicio) : inicio.plus({ days: 1 })) : inicio;
      const ultimo = inicioDoDia(data(fim - 1));
      const dias = diferenca(ultimo, primeiro) + 1;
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
  const dias = elegivel && quitadaEm !== null ? Math.max(0, quitadaEm - +origem) / dia : null;
  const bonus = dias === null ? 0 : (formula.bonus.find(([ate]) => dias <= ate)?.[1] ?? 0);
  const diasAtraso = vencimento ? diferenca(inicioDoDia(data(limite)), inicioDoDia(vencimento)) : 0;
  return { ...estado, dias, bonus, penalidade,
    pontual: quitadaEm !== null && dias !== null && (vencimento ? data(quitadaEm) <= vencimento : dias <= formula.carenciaDias),
    inadimplente: estado.saldo.gt(0) && diasAtraso >= 7,
    atraso: estado.saldo.gt(0) && (vencimento ? diasAtraso > 0 : limite - +origem > formula.carenciaDias * dia) };
}

function acumulador() {
  return { visitas: 0, servicos: 0, elegiveis: 0, pontuais: 0, dias: 0,
    bonusPagamentos: 0, penalidade: zero, saldo: zero, atraso: false, inadimplente: false,
    dividasAbertas: 0, dividasCompensadas: 0, dadosInsuficientes: false };
}

type Acumulado = ReturnType<typeof acumulador>;

function acumular(total: Acumulado, item: Visita, corte: Date, versao: Versao, civil?: Civil) {
  total.visitas++;
  total.servicos += item._count.servicos;
  if (!item.divida) return;
  const metrica = metricasDivida({ ...item.divida, atendimento: item }, corte, versao, civil);
  if (metrica.dias !== null) {
    total.elegiveis++;
    total.pontuais += Number(Boolean(metrica.pontual));
    total.dias += metrica.dias;
  }
  total.bonusPagamentos += metrica.bonus;
  total.penalidade = total.penalidade.plus(metrica.penalidade);
  total.saldo = total.saldo.plus(metrica.saldo);
  total.atraso ||= Boolean(metrica.atraso);
  total.inadimplente ||= Boolean(metrica.inadimplente);
  total.dividasAbertas += Number(metrica.saldo.gt(0));
  total.dividasCompensadas += Number(metrica.compensacoes.gt(0));
  total.dadosInsuficientes ||= Boolean(metrica.insuficiente);
}

function concluir({ dias, ...total }: Acumulado) {
  const pontosVisitas = total.visitas * formula.visita;
  const pontosServicos = total.servicos * formula.servico;
  const penalidadeArredondada = total.penalidade.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  return { ...total, pontosVisitas, pontosServicos, penalidadeArredondada,
    penalidade: total.penalidade.toFixed(6),
    score: pontosVisitas + pontosServicos + total.bonusPagamentos - penalidadeArredondada,
    pontualidade: total.elegiveis ? total.pontuais / total.elegiveis : null,
    diasMedios: total.elegiveis ? dias / total.elegiveis : null };
}

export function pontuar(atendimentos: Visita[], corte: Date, versao: Versao = 'v1') {
  const total = acumulador();
  for (const item of atendimentos) acumular(total, item, corte, versao);
  return concluir(total);
}

export async function ranking(tx: Tx, { busca, filtro, pagina = 1, limite = 20, clienteId }:
  { busca?: string; filtro?: 'com-atraso' | 'sem-atraso'; pagina?: number; limite?: number; clienteId?: number } = {}, corte = new Date()) {
  const clientes = await tx.cliente.findMany({ select: { id: true, nome: true, animais: { select: { nome: true } } } });
  const grupos = new Map(clientes.map(cliente => [cliente.id, acumulador()]));
  const grupo = (id: number): Acumulado => {
    const existente = grupos.get(id) ?? acumulador();
    grupos.set(id, existente);
    return existente;
  };
  const tamanho = 1000;
  const civil = contextoCivil();
  let ultimo = 0;
  while (true) {
    const atendimentos = await tx.atendimento.findMany({
      where: { id: { gt: ultimo }, statusOperacional: 'ENTREGUE', entregueEm: { lt: corte } },
      orderBy: { id: 'asc' }, take: tamanho,
      select: {
        id: true, entregueEm: true, animal: { select: { clienteId: true } },
        _count: { select: { servicos: true } },
        divida: { select: { vencimento: true, valorOriginal: true, ...fatosDivida } }
      }
    });
    for (const item of atendimentos) {
      acumular(grupo(item.animal.clienteId), item, corte, 'v2', civil);
    }
    const final = atendimentos.at(-1);
    if (!final || atendimentos.length < tamanho) break;
    ultimo = final.id;
  }
  const ordem = new Intl.Collator('pt-BR', { sensitivity: 'base' });
  const lista = clientes.map(cliente => ({ ...cliente, ...concluir(grupo(cliente.id)) }))
    .sort((a, b) => b.score - a.score || b.visitas - a.visitas || ordem.compare(a.nome, b.nome) || a.id - b.id)
    .map((item, i) => ({ ...item, posicao: i + 1 }));
  const metadados = { calculadoEm: corte, versaoFormula: 'v2' };
  if (clienteId) {
    const detalhe = lista.find(item => item.id === clienteId);
    if (!detalhe) throw ausente('Cliente não encontrado.');
    return { ...metadados, ...detalhe };
  }
  const normalizar = (texto: string) => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');
  const termo = normalizar(busca ?? '');
  const filtrados = lista.filter(item =>
    (!filtro || item.atraso === (filtro === 'com-atraso')) &&
    [item.nome, ...item.animais.map(animal => animal.nome)].some(nome => normalizar(nome).includes(termo)));
  return { ...metadados, total: filtrados.length, pagina, limite, itens: filtrados.slice((pagina - 1) * limite, pagina * limite) };
}

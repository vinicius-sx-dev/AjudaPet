import test from 'node:test';
import assert from 'node:assert/strict';
import { Decimal, caixa, estadoDivida } from '../src/indicadoresFinanceiros.ts';
import { metricasDivida, pontuar } from '../src/score.ts';
import { datasOcorrencias, intervaloOcorrencia } from '../src/recorrencias.ts';
import { fecharDia, previaFechamento, resumir } from '../src/relatorios.ts';
import { diaLocal } from '../src/validacao.ts';

const dia = 86400000;
const origem = new Date('2025-01-05T03:00:00.000Z');
const em = (dias, ms = 0) => new Date(+origem + dias * dia + ms);
const decimal = valor => new Decimal(valor);
function pagamento(id, dias, valor, { estorno, ms, tipo = 'PAGAMENTO', referenciaOriginalId } = {}) {
  const createdAt = em(dias, ms);
  return { id, createdAt, valor: decimal(valor), movimentacao: {
    id, createdAt, tipo, referenciaOriginalId, estornadaEm: estorno === undefined ? null : em(estorno)
  } };
}
function divida(abatimentos = [], ajustes = [], valor = 100) {
  return { id: 1, createdAt: origem, atendimento: { entregueEm: origem }, valorOriginal: decimal(valor), abatimentos, ajustes };
}

test('SCORE-01/02 visita, serviços, bônus único, visita gratuita e inatividade', () => {
  const montar = d => ({ ...d.atendimento, divida: d, _count: { servicos: 2 } });
  const paga = montar(divida([pagamento(1, 0, 40), pagamento(2, 1, 60)]));
  assert.equal(pontuar([paga], em(2)).score, 22);
  assert.equal(pontuar([paga], em(183)).score, 22);
  assert.equal(pontuar([], em(183)).score, 0);
  assert.equal(pontuar([montar(divida([], [], 0))], em(183)).score, 14);
});

test('SCORE-03 fronteiras de 24h, 7 e 15 dias e de saldo aberto', () => {
  for (const [dias, ms, bonus] of [[1, 0, 8], [1, 1, 4], [7, 0, 4], [7, 1, 1], [15, 0, 1], [15, 1, 0]]) {
    const metrica = metricasDivida(divida([pagamento(1, dias, 100, { ms })]), em(16));
    assert.equal(metrica.bonus, bonus);
  }
  assert.equal(metricasDivida(divida(), em(7, 1)).atraso, false);
  assert.equal(metricasDivida(divida(), em(7, 2)).atraso, true);
});

test('SCORE-04/05 parcial pondera marcos, estorno reabre e compensação não dá bônus', () => {
  const parcial = pagamento(1, 10.5, 50);
  assert.equal(metricasDivida(divida([parcial]), em(14, 1)).penalidade.toString(), '5');
  const quitada = pagamento(2, 14.5, 50);
  assert.equal(metricasDivida(divida([parcial, quitada]), em(50)).penalidade.toString(), '5');
  assert.equal(metricasDivida(divida(), em(10000)).penalidade.toString(), '30');
  const misturada = metricasDivida(divida([parcial, pagamento(3, 14, 50, { tipo: 'COMPENSACAO' })]), em(50));
  assert.equal(misturada.dias, null);
  assert.equal(misturada.bonus, 0);
  const corrigida = [pagamento(1, 1, 100, { estorno: 12 }), pagamento(2, 12, 20, { referenciaOriginalId: 1 })];
  assert.equal(metricasDivida(divida(corrigida), em(13)).penalidade.toString(), '0.8');
  assert.equal(metricasDivida(divida(corrigida), em(13)).bonus, 0);
  const ajustada = [{ id: 1, createdAt: em(13), valorPosterior: decimal(20) }];
  const resultado = metricasDivida(divida(corrigida, ajustada), em(30));
  assert.equal(resultado.bonus, 1);
  assert.equal(resultado.dias, 13);
  assert.equal(resultado.penalidade.toString(), '0.8');
});

test('REP-04/05/06 conciliação por corte e estorno com substituta em outro período', () => {
  const pagamento1 = pagamento(1, 0, '100.01', { estorno: 8 });
  const substituta = pagamento(2, 8, '80.01', { referenciaOriginalId: 1 });
  const movimentos = [pagamento1, substituta].map(a => ({ ...a.movimentacao, valor: a.valor }));
  assert.equal(caixa(movimentos, origem, em(7)).liquido.toFixed(2), '100.01');
  const semanaB = caixa(movimentos, em(7), em(14));
  assert.equal(semanaB.bruto.toFixed(2), '0.00');
  assert.equal(semanaB.liquido.toFixed(2), '-20.00');
  assert.equal(estadoDivida(divida([pagamento1, substituta], [], '100.01'), em(7)).saldo.toFixed(2), '0.00');
  assert.equal(estadoDivida(divida([pagamento1, substituta], [], '100.01'), em(14)).saldo.toFixed(2), '20.00');
  const itens = [pagamento(1, 2, 60), pagamento(2, 2, 10, { tipo: 'COMPENSACAO' })];
  const d = divida(itens);
  const resumo = resumir({ dividas: [{ ...d, atendimento: { ...d.atendimento, id: 1, animal: { id: 1, clienteId: 1 }, servicos: [] } }],
    movimentos: itens.map(a => ({ ...a.movimentacao, valor: a.valor })), operacao: [] }, origem, em(7), em(7));
  assert.equal(resumo.faturado.toFixed(2), '100.00');
  assert.equal(resumo.caixa.liquido.toFixed(2), '60.00');
  assert.equal(resumo.coorte.saldo.toFixed(2), '30.00');
  assert.equal(resumo.contas.saldoGeral.toFixed(2), '30.00');
});

test('FEC-01/03 meia-noite, manhã, tarde e noite têm prévia e confirmam manualmente', async () => {
  const registros = [];
  const findMany = async () => [];
  const tx = {
    $queryRaw: async () => [], divida: { findMany }, movimentacao: { findMany }, atendimento: { findMany },
    fechamentoDiario: {
      findFirst: async () => registros.at(-1),
      create: async ({ data }) => { registros.push(data); return data; }
    }
  };
  for (const hora of ['00:00', '07:15', '13:00', '18:29', '18:30', '23:59']) {
    const agora = new Date('2025-01-05T' + hora + ':00-03:00');
    const previa = await previaFechamento(tx, '2025-01-05', agora);
    assert.equal(previa.corteEm, agora);
    assert.equal(registros.length, hora === '00:00' ? 0 : 1);
    assert.equal((await fecharDia(tx, '2025-01-05', previa, agora)).revisao, 1);
  }
  await assert.rejects(fecharDia(tx, '2025-01-05', { hash: 'alterado' }, em(1)), { status: 409 });
  await assert.rejects(previaFechamento(tx, '2025-01-07', em(1)), { status: 422 });
  assert.equal(registros.length, 1);
});

test('REC-01 calendário ISO, datas inclusivas e janela cruzando meia-noite', () => {
  const regra = { inicioLocal: '2025-12-27', fimLocal: '2026-01-04', diasSemana: [1, 3, 6, 7] };
  assert.deepEqual(datasOcorrencias(regra, '2025-12-26', '2026-01-10'), [
    '2025-12-27', '2025-12-28', '2025-12-29', '2025-12-31', '2026-01-03', '2026-01-04'
  ]);
  const horario = intervaloOcorrencia(diaLocal('2025-12-31'), { horaInicio: '23:30', horaFim: '01:00' });
  assert.equal(horario.inicio.toISOString(), '2026-01-01T02:30:00.000Z');
  assert.equal(horario.fim.toISOString(), '2026-01-01T04:00:00.000Z');
});

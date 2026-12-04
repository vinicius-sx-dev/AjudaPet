import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import * as financeiro from '../src/financeiro.js';

const D = valor => new Prisma.Decimal(valor);
function divida(id, valor, abatimentos = [], cobrancas = []) {
  return {
    id, atendimentoId: id, valorAtual: D(valor), abatimentos, cobrancas, ajustes: [],
    atendimento: { animal: { nome: 'Thor' }, entregueEm: new Date('2026-12-03T02:59Z'), servicos: [{ nomeServicoSnapshot: 'Banho' }] }
  };
}
const abatimento = (valor, tipo = 'PAGAMENTO') => ({ valor: D(valor), movimentacao: { tipo } });
function txPara(dividas = []) {
  return {
    cliente: { findUnique: mock.fn(async () => ({ id: 1, nome: 'João & Família', telefone: '5541900000000' })) },
    divida: {
      findMany: mock.fn(async () => dividas),
      findUnique: mock.fn(async () => dividas[0] ?? null),
      update: mock.fn(async args => args.data),
      create: mock.fn(async args => args.data)
    },
    movimentacao: {
      findMany: mock.fn(async () => []), findUnique: mock.fn(async () => ({ id: 4, clienteId: 1, tipo: 'PAGAMENTO', valor: D(20), estornadaEm: null })),
      create: mock.fn(async args => args.data), update: mock.fn(async args => args.data)
    },
    cobrancaDivida: { updateMany: mock.fn(async () => ({})) },
    cobranca: {
      findMany: mock.fn(async () => []), findFirst: mock.fn(async () => ({ id: 5, clienteId: 1, confirmadaEm: null })),
      create: mock.fn(async args => args.data), update: mock.fn(async args => args.data)
    },
    atendimento: {
      findUnique: mock.fn(async () => ({ id: 1, statusOperacional: 'RECEBIDO', animal: { clienteId: 1 } })),
      update: mock.fn(async args => args.data)
    },
    ajusteFinanceiro: { create: mock.fn(async args => args.data) }
  };
}
test('dívidas calculam saldo e status sem arredondamento binário', async () => {
  const tx = txPara([divida(1, '0.30', [abatimento('0.10')]), divida(2, '0.00'), divida(3, '10.00')]);
  const resultado = await financeiro.dividasCliente(tx, 1);
  assert.deepEqual(resultado.map(item => [item.saldo.toFixed(2), item.statusPagamento]), [
    ['0.20', 'PARCIALMENTE_QUITADO'], ['0.00', 'QUITADO'], ['10.00', 'PENDENTE']
  ]);
  assert.equal(financeiro.resumo(resultado).saldo.toFixed(2), '10.20');
});
test('cobertura usa maior snapshot confirmado e limita saldo não cobrado a zero', async () => {
  const tx = txPara([divida(1, 60, [], [{ coberturaVigente: D(50) }, { coberturaVigente: D(20) }]), divida(2, 10, [], [{ coberturaVigente: D(15) }])]);
  const resultado = await financeiro.dividasCliente(tx, 1);
  assert.deepEqual(resultado.map(item => item.saldoNaoCobrado.toFixed(2)), ['10.00', '0.00']);
  assert.equal(resultado[1].statusCobranca, 'COBRADO');
});
for (const tipo of ['PAGAMENTO', 'COMPENSACAO']) {
  test(tipo + ' FIFO abate 60/30/0 e respeita cliente', async () => {
    const tx = txPara([divida(1, 60), divida(2, 40), divida(3, 80)]);
    const resultado = await financeiro.baixarFIFO(tx, 1, tipo, '90.00', 'Acordo');
    assert.equal(resultado.tipo, tipo);
    assert.equal(resultado.clienteId, 1);
    assert.deepEqual(resultado.abatimentos.create.map(item => [item.dividaId, item.valor.toFixed(2)]), [[1, '60.00'], [2, '30.00']]);
    assert.equal(tx.cobrancaDivida.updateMany.mock.callCount(), 2);
  });
}
for (const valor of ['0.00', '-1.00', '10.01']) {
  test('movimentação inválida ' + valor + ' não grava', async () => {
    const tx = txPara([divida(1, 10)]);
    await assert.rejects(financeiro.baixarFIFO(tx, 1, 'PAGAMENTO', valor), { status: valor === '10.01' ? 409 : 422 });
    assert.equal(tx.movimentacao.create.mock.callCount(), 0);
  });
}
test('FIFO ignora dívida quitada e paga centavos exatos', async () => {
  const tx = txPara([divida(1, 10, [abatimento(10)]), divida(2, '0.30')]);
  const resultado = await financeiro.baixarFIFO(tx, 1, 'PAGAMENTO', '0.30');
  assert.equal(resultado.abatimentos.create.length, 1);
  assert.equal(resultado.abatimentos.create[0].dividaId, 2);
});
test('finalização gratuita cria dívida zero e dispensa pagamento', async () => {
  const tx = txPara();
  const resultado = await financeiro.finalizar(tx, 1, { valorFinal: '0.00', pagamentoRecebido: '0.00' });
  assert.equal(resultado.divida.valorAtual, '0.00');
  assert.equal(resultado.pagamento, null);
  assert.ok(resultado.atendimento.entregueEm instanceof Date);
  assert.equal(resultado.atendimento.statusOperacional, 'ENTREGUE');
});
test('finalização rejeita estado inválido antes de gravar', async () => {
  const tx = txPara();
  tx.atendimento.findUnique = async () => ({ statusOperacional: 'AGUARDANDO' });
  await assert.rejects(financeiro.finalizar(tx, 1, { valorFinal: '20.00', pagamentoRecebido: '0.00' }), { status: 409 });
  assert.equal(tx.divida.create.mock.callCount(), 0);
});
test('correção financeira sincroniza preço e registra motivo', async () => {
  const tx = txPara([divida(1, 60, [abatimento(20)])]);
  const resultado = await financeiro.ajustarDivida(tx, 1, { valor: '20.00', motivo: 'Revisão' });
  assert.equal(resultado.ajustes.create.valorAnterior.toFixed(2), '60.00');
  assert.equal(resultado.ajustes.create.motivo, 'Revisão');
  assert.equal(tx.atendimento.update.mock.calls[0].arguments[0].data.valorFinal, '20.00');
  await assert.rejects(financeiro.ajustarDivida(tx, 1, { valor: '19.99', motivo: 'Teste' }), { status: 409 });
});
test('estorno integral mantém original e auditoria sem substituta', async () => {
  const tx = txPara();
  const resultado = await financeiro.ajustarMovimento(tx, 4, { valor: '0.00', motivo: 'Engano' });
  assert.equal(resultado.substituta, null);
  assert.ok(tx.movimentacao.update.mock.calls[0].arguments[0].data.estornadaEm instanceof Date);
  assert.equal(tx.ajusteFinanceiro.create.mock.callCount(), 1);
});
test('correção positiva cria substituta FIFO e mantém referência', async () => {
  const tx = txPara([divida(1, 30)]);
  const resultado = await financeiro.ajustarMovimento(tx, 4, { valor: '10.00', motivo: 'Engano' });
  assert.equal(resultado.substituta.referenciaOriginalId, 4);
});
test('correção de movimento estornado é rejeitada', async () => {
  const tx = txPara();
  tx.movimentacao.findUnique = async () => ({ estornadaEm: new Date() });
  await assert.rejects(financeiro.ajustarMovimento(tx, 4, { valor: '0.00', motivo: 'Teste' }), { status: 409 });
});
test('prévia inclui só dívidas abertas, abatimentos e data local', async () => {
  const tx = txPara([divida(1, 100, [abatimento(20), abatimento(10, 'COMPENSACAO')]), divida(2, 40, [abatimento(40)])]);
  const resultado = await financeiro.previaCobranca(tx, 1);
  assert.equal(resultado.valorTotal.toFixed(2), '70.00');
  assert.equal(resultado.itens.length, 1);
  assert.match(resultado.mensagem, /02\/12\/2026/);
  assert.match(resultado.mensagem, /Pagamentos abatidos: R\$ 20,00/);
  assert.match(resultado.mensagem, /Compensações abatidas: R\$ 10,00/);
  assert.doesNotMatch(resultado.mensagem, /40,00/);
});
test('preparação persiste snapshot e confirmação repetida não regrava', async () => {
  const tx = txPara([divida(1, 50)]);
  const snapshot = await financeiro.prepararCobranca(tx, 1);
  assert.equal(snapshot.itens.create[0].saldoContemplado.toFixed(2), '50.00');
  assert.ok((await financeiro.confirmarCobranca(tx, 1, 5)).confirmadaEm instanceof Date);
  tx.cobranca.findFirst = async () => ({ id: 5, confirmadaEm: new Date() });
  await financeiro.confirmarCobranca(tx, 1, 5);
  assert.equal(tx.cobranca.update.mock.callCount(), 1);
});
test('financeiro agrega histórico e valida cliente', async () => {
  const tx = txPara([divida(1, 10)]);
  const resultado = await financeiro.financeiro(tx, 1);
  assert.equal(resultado.saldo.toFixed(2), '10.00');
  assert.deepEqual(resultado.movimentacoes, []);
  assert.deepEqual(resultado.cobrancas, []);
  tx.cliente.findUnique = async () => null;
  await assert.rejects(financeiro.financeiro(tx, 1), { status: 404 });
});
test('registros inexistentes e cobrança vazia são rejeitados', async () => {
  const tx = txPara();
  await assert.rejects(financeiro.previaCobranca(tx, 1), { status: 409 });
  await assert.rejects(financeiro.ajustarDivida(tx, 1, {}), { status: 404 });
  tx.movimentacao.findUnique = async () => null;
  await assert.rejects(financeiro.ajustarMovimento(tx, 1, {}), { status: 404 });
  tx.cobranca.findFirst = async () => null;
  await assert.rejects(financeiro.confirmarCobranca(tx, 1, 5), { status: 404 });
});

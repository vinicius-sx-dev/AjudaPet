import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import * as agenda from '../src/agenda.ts';
import { db } from '../src/db.ts';
import { hoje } from '../src/validacao.ts';

function transacao(item = {}) {
  return {
    blocoHorario: {
      findFirst: mock.fn(async () => null),
      findUnique: mock.fn(async () => ({ id: 2, inicio: new Date('2026-12-03T11:00Z'), fim: new Date('2026-12-03T12:20Z') })),
      create: mock.fn(async ({ data }) => ({ id: 2, ...data })),
      update: mock.fn(async ({ data }) => data),
      delete: mock.fn(async () => ({ id: 2 }))
    },
    atendimento: {
      findFirst: mock.fn(async () => null),
      findUnique: mock.fn(async () => ({ id: 3, animalId: 4, statusOperacional: 'AGUARDANDO', servicos: [], ...item })),
      create: mock.fn(async ({ data }) => data),
      update: mock.fn(async ({ data }) => data),
      delete: mock.fn(async () => ({ id: 3 }))
    },
    animal: { findUnique: mock.fn(async () => ({ id: 4, clienteId: 5 })) },
    servico: { findMany: mock.fn(async () => [{ id: 1, nome: 'Banho' }]) },
    atendimentoServico: { deleteMany: mock.fn(async () => ({})) }
  };
}
const janela = { inicio: new Date('2026-12-03T13:00Z'), fim: new Date('2026-12-03T14:00Z') };
const dados = { animalId: 4, blocoHorarioId: 2, servicoIds: [1], statusInicial: 'AGUARDANDO', valorPrevisto: '25.00' };
const erro = status => ({ status });

test('bloco livre usa intervalo semiaberto', async () => {
  const tx = transacao();
  assert.equal((await agenda.criarBloco(tx, janela)).id, 2);
  assert.deepEqual(tx.blocoHorario.findFirst.mock.calls[0].arguments[0].where, {
    inicio: { lt: janela.fim }, fim: { gt: janela.inicio }
  });
});
test('conflito carrega o intervalo e impede gravação', async () => {
  const tx = transacao();
  tx.blocoHorario.findFirst = async () => ({ id: 9, ...janela });
  await assert.rejects(agenda.criarBloco(tx, janela), { status: 409, detalhes: { id: 9, ...janela } });
  assert.equal(tx.blocoHorario.create.mock.callCount(), 0);
});
test('mover bloco preserva duração e exclui próprio ID', async () => {
  const tx = transacao();
  const resultado = await agenda.editarBloco(tx, 2, { novoInicio: janela.inicio });
  assert.equal(+resultado.fim - +resultado.inicio, 80 * 60000);
  assert.deepEqual(tx.blocoHorario.findFirst.mock.calls[0].arguments[0].where.id, { not: 2 });
});
test('edição de bloco inexistente retorna 404', async () => {
  const tx = transacao();
  tx.blocoHorario.findUnique = async () => null;
  await assert.rejects(agenda.editarBloco(tx, 2, janela), erro(404));
});
test('entrega impede alteração do bloco', async () => {
  const tx = transacao();
  tx.atendimento.findFirst = async () => ({ id: 3 });
  await assert.rejects(agenda.editarBloco(tx, 2, janela), erro(409));
  assert.equal(tx.blocoHorario.update.mock.callCount(), 0);
});
test('bloco ocupado impede exclusão e bloco vazio permite', async () => {
  const tx = transacao();
  await agenda.removerBloco(tx, 2);
  tx.atendimento.findFirst = async () => ({ id: 3 });
  await assert.rejects(agenda.removerBloco(tx, 2), erro(409));
  assert.equal(tx.blocoHorario.delete.mock.callCount(), 1);
});
for (const statusInicial of ['AGUARDANDO', 'RECEBIDO']) {
  test('inclusão registra estado ' + statusInicial, async () => {
    const tx = transacao();
    const resultado = await agenda.criarAtendimento(tx, { ...dados, statusInicial, intervalo: janela });
    assert.equal(resultado.statusOperacional, statusInicial);
    assert.equal(resultado.recebidoEm instanceof Date, statusInicial === 'RECEBIDO');
    assert.deepEqual(resultado.servicos.create, [{ servicoId: 1, nomeServicoSnapshot: 'Banho' }]);
  });
}
test('proprietário divergente e animal ausente impedem criação', async () => {
  const tx = transacao();
  await assert.rejects(agenda.criarAtendimento(tx, { ...dados, clienteId: 9 }), erro(409));
  tx.animal.findUnique = async () => null;
  await assert.rejects(agenda.criarAtendimento(tx, dados), erro(404));
  assert.equal(tx.atendimento.create.mock.callCount(), 0);
});
test('bloco ausente, animal duplicado e serviço inativo impedem inclusão', async () => {
  const tx = transacao();
  tx.blocoHorario.findUnique = async () => null;
  await assert.rejects(agenda.criarAtendimento(tx, dados), erro(404));
  tx.blocoHorario.findUnique = async () => ({ id: 2 });
  tx.atendimento.findFirst = async () => ({ id: 3 });
  await assert.rejects(agenda.criarAtendimento(tx, dados), erro(409));
  tx.atendimento.findFirst = async () => null;
  tx.servico.findMany = async () => [];
  await assert.rejects(agenda.criarAtendimento(tx, dados), erro(409));
  assert.equal(tx.atendimento.create.mock.callCount(), 0);
});
test('editar serviços preserva snapshot antigo mesmo desativado', async () => {
  const tx = transacao({ servicos: [{ servicoId: 1, nomeServicoSnapshot: 'Banho antigo' }] });
  tx.servico.findMany = async () => [];
  const resultado = await agenda.editarAtendimento(tx, 3, { servicoIds: [1], blocoHorarioId: 2 });
  assert.equal(resultado.servicos.create[0].nomeServicoSnapshot, 'Banho antigo');
  assert.deepEqual(tx.atendimento.findFirst.mock.calls[0].arguments[0].where.id, { not: 3 });
});
test('atendimento entregue impede edição, remoção e novo recebimento', async () => {
  const tx = transacao({ statusOperacional: 'ENTREGUE' });
  await assert.rejects(agenda.editarAtendimento(tx, 3, {}), erro(409));
  await assert.rejects(agenda.removerAtendimento(tx, 3), erro(409));
  await assert.rejects(agenda.receber(tx, 3), erro(409));
});
test('atendimento recebido não pode ser removido e repetir recebimento mantém timestamp', async () => {
  const tx = transacao({ statusOperacional: 'RECEBIDO', recebidoEm: janela.inicio });
  await assert.rejects(agenda.removerAtendimento(tx, 3), erro(409));
  assert.equal((await agenda.receber(tx, 3)).recebidoEm, janela.inicio);
  assert.equal(tx.atendimento.update.mock.callCount(), 0);
});
test('receber grava timestamp e remover aguardando exclui', async () => {
  const tx = transacao();
  assert.ok((await agenda.receber(tx, 3)).recebidoEm instanceof Date);
  await agenda.removerAtendimento(tx, 3);
  assert.equal(tx.atendimento.delete.mock.callCount(), 1);
});
test('consulta de agenda e operacional inclui limites locais e pendências somente em hoje', async t => {
  const blocos = substituir(t, db.blocoHorario, 'findMany', async () => []);
  const atendimentos = substituir(t, db.atendimento, 'findMany', async () => []);
  await agenda.agenda('2026-12-03');
  const consulta = blocos.mock.calls[0].arguments[0];
  assert.equal(consulta.where.fim.gt.toISOString(), '2026-12-03T03:00:00.000Z');
  assert.equal(consulta.where.inicio.lt.toISOString(), '2026-12-04T03:00:00.000Z');
  await agenda.operacional('2020-01-01');
  await agenda.operacional(hoje());
  assert.equal(atendimentos.mock.calls[0].arguments[0].where.OR.length, 1);
  assert.equal(atendimentos.mock.calls[1].arguments[0].where.OR.length, 2);
  assert.equal(blocos.mock.callCount(), 1);
  assert.equal(atendimentos.mock.callCount(), 2);
});

function substituir(t, objeto, campo, executar) {
  const original = objeto[campo];
  const substituto = mock.fn(executar);
  objeto[campo] = substituto;
  t.after(() => { objeto[campo] = original; });
  return substituto;
}

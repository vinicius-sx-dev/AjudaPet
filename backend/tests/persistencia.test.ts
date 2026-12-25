import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import { db, mutacao, serializar, ausente, invalido, conflito } from '../src/db.ts';
import { clientes, perfil, historico } from '../src/cadastros.ts';
import { novoAtendimento, editarAtendimento, id, texto, obs } from '../src/validacao.ts';

test('serialização preserva arrays, datas, decimais, null e valores primitivos', () => {
  assert.deepEqual(serializar({ dados: [new Prisma.Decimal('0.30'), new Date('2026-01-01Z'), null, true, 2] }), {
    dados: ['0.30', '2026-01-01T00:00:00.000Z', null, true, 2]
  });
  assert.equal(ausente().status, 404);
  assert.equal(invalido('Teste').status, 422);
  assert.equal(conflito('Teste').status, 409);
});
test('mutação adquire bloqueio antes do callback e mantém isolamento', async t => {
  const eventos = [];
  substituir(t, db, '$transaction', async (acao, configuracao) => {
    assert.equal(configuracao.isolationLevel, 'ReadCommitted');
    return acao({ $queryRaw: async () => { eventos.push('lock'); return [{ id: 1 }]; } });
  });
  assert.equal(await mutacao(async () => { eventos.push('execução'); return 3; }), 3);
  assert.deepEqual(eventos, ['lock', 'execução']);
});
test('mesma operação com propriedades reordenadas retorna resultado original', async t => {
  let anterior;
  let execucoes = 0;
  const tx = {
    $queryRaw: async () => [{ id: 1 }],
    operacao: { findUnique: async () => anterior, create: async ({ data }) => { anterior = data; } }
  };
  substituir(t, db, '$transaction', async acao => acao(tx));
  const executar = async () => { execucoes++; return { valor: new Prisma.Decimal(5) }; };
  const operacao = { chave: 'teste-fixture', escopo: 'pagamento', dados: { b: 2, a: { d: 4, c: 3 } } };
  assert.deepEqual(await mutacao(executar, operacao), { valor: '5.00' });
  assert.deepEqual(await mutacao(executar, { ...operacao, dados: { a: { c: 3, d: 4 }, b: 2 } }), { valor: '5.00' });
  await assert.rejects(mutacao(executar, { ...operacao, escopo: 'outra-rota' }), { status: 409 });
  assert.equal(execucoes, 1);
});
test('administrador ausente impede mutação e erro de callback não grava resultado', async t => {
  const gravar = mock.fn();
  const tx = { $queryRaw: async () => [], operacao: { findUnique: async () => null, create: gravar } };
  substituir(t, db, '$transaction', async acao => acao(tx));
  await assert.rejects(mutacao(async () => 1), /Administrador inicial ausente/);
  tx.$queryRaw = async () => [{ id: 1 }];
  await assert.rejects(mutacao(async () => { throw new Error('Falha simulada'); }, { chave: 'x', escopo: 'x', dados: {} }), /Falha simulada/);
  assert.equal(gravar.mock.callCount(), 0);
});
function cadastros() {
  return {
    $queryRaw: async () => [],
    cliente: { findMany: mock.fn(async () => [{ id: 1, nome: 'Maria' }]), findUnique: async () => ({ id: 1, animais: [] }) },
    animal: { findUnique: async () => ({ id: 4 }) },
    divida: { findMany: async () => [] },
    atendimento: { findMany: mock.fn(async () => [
      { id: 1, entregueEm: new Date('2027-01-01T02:59Z') },
      { id: 2, entregueEm: new Date('2027-01-01T03:01Z') }
    ]) }
  };
}
test('busca reúne cliente e animal e retorna saldo vazio', async () => {
  const tx = cadastros();
  assert.equal((await clientes(tx, 'Thor'))[0].saldo.toFixed(2), '0.00');
  assert.equal(tx.cliente.findMany.mock.calls[0].arguments[0].where.OR[1].animais.some.nome.contains, 'Thor');
  await clientes(tx);
  assert.deepEqual(tx.cliente.findMany.mock.calls[1].arguments[0].where, {});
  assert.deepEqual((await perfil(tx, 1)).animais, []);
});
test('histórico usa entrega local e inclui limites do dia', async () => {
  const tx = cadastros();
  const resultado = await historico(tx, 'animal', 4, { inicio: '2026-12-31', fim: '2026-12-31' });
  assert.equal(resultado.total, 2);
  assert.deepEqual(resultado.porAno, { 2026: 1, 2027: 1 });
  assert.deepEqual(resultado.visitas.map(item => item.id), [1]);
  assert.equal(tx.atendimento.findMany.mock.calls[0].arguments[0].where.statusOperacional, 'ENTREGUE');
  await historico(tx, 'cliente', 1, {});
  assert.equal(tx.atendimento.findMany.mock.calls[1].arguments[0].where.animal.clienteId, 1);
});
test('histórico rejeita período invertido e cadastros ausentes', async () => {
  const tx = cadastros();
  await assert.rejects(historico(tx, 'animal', 4, { inicio: '2027-01-02', fim: '2027-01-01' }), { status: 422 });
  tx.animal.findUnique = async () => null;
  await assert.rejects(historico(tx, 'animal', 4, {}), { status: 404 });
  tx.cliente.findUnique = async () => null;
  await assert.rejects(perfil(tx, 1), { status: 404 });
  await assert.rejects(historico(tx, 'cliente', 1, {}), { status: 404 });
});
test('validação do atendimento exige destino único, serviços únicos e proíbe campos de auditoria', () => {
  const dados = { animalId: 1, blocoHorarioId: 1, servicoIds: [1], valorPrevisto: '0.00', modalidadeRetirada: 'PETSHOP', modalidadeDevolucao: 'PROPRIETARIO' };
  assert.equal(novoAtendimento.parse(dados).statusInicial, 'AGUARDANDO');
  for (const campos of [{ blocoHorarioId: undefined }, { servicoIds: [] }, { servicoIds: [1, 1] }, { statusInicial: 'ENTREGUE' }, { entregueEm: '2026-01-01' }]) {
    assert.equal(novoAtendimento.safeParse({ ...dados, ...campos }).success, false);
  }
  assert.equal(editarAtendimento.safeParse({ statusOperacional: 'ENTREGUE' }).success, false);
  assert.equal(id.safeParse(2147483648).success, false);
  assert.equal(texto(2).safeParse('abc').success, false);
  assert.equal(obs.safeParse('a'.repeat(2001)).success, false);
});

function substituir(t, objeto, campo, executar) {
  const original = objeto[campo];
  const substituto = mock.fn(executar);
  objeto[campo] = substituto;
  t.after(() => { objeto[campo] = original; });
  return substituto;
}

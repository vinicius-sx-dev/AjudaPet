const { test } = require('node:test');
const assert = require('node:assert/strict');
const { instante, local, dinheiro, centavos, decimal, situacao, whatsapp } = require('../src/formatos.cjs');

test('WhatsApp inclui DDI e escapa acentos, linhas, espaços, & e #', () => {
  const mensagem = 'Olá, João & Família #1!\nR$ 10,00';
  const url = new URL(whatsapp('5541900000000', mensagem));
  assert.equal(url.origin, 'https://wa.me');
  assert.equal(url.pathname, '/5541900000000');
  assert.equal(url.searchParams.get('text'), mensagem);
  assert.equal(url.hash, '');
  assert.throws(() => whatsapp('+55 41', mensagem));
});

test('labels operacionais respeitam as quatro combinações independentes', () => {
  for (const retirada of ['PETSHOP', 'PROPRIETARIO']) {
    for (const devolucao of ['PETSHOP', 'PROPRIETARIO']) {
      const item = { modalidadeRetirada: retirada, modalidadeDevolucao: devolucao };
      assert.equal(situacao({ ...item, statusOperacional: 'AGUARDANDO' }), retirada === 'PETSHOP' ? 'A retirar' : 'Aguardando chegada');
      assert.equal(situacao({ ...item, statusOperacional: 'RECEBIDO' }), retirada === 'PETSHOP' ? 'Retirado' : 'Recebido');
      assert.equal(situacao({ ...item, statusOperacional: 'ENTREGUE' }), devolucao === 'PETSHOP' ? 'Devolvido' : 'Entregue');
    }
  }
});

test('local converte a meia-noite, rejeita data impossível e preserva centavos', () => {
  assert.equal(instante('2026-12-06 00:05'), '2026-12-06T03:05:00.000Z');
  assert.equal(local('2026-12-06T02:59:00Z'), '2026-12-05 23:59');
  assert.throws(() => instante('2026-02-30 08:00'));
  assert.equal(decimal(centavos(dinheiro('0,1')) + centavos(dinheiro('0,20'))), '0.30');
  assert.throws(() => dinheiro('0,001'));
});

const { datasDosAlvos, destinoValido } = require('../src/alvosAgenda.cjs');
const { requisicao } = require('../src/requisicao.cjs');

test('alvos de arraste distinguem bloco, intervalo livre e animal duplicado', () => {
  const item = { id: 3, animalId: 4, blocoHorarioId: 7 };
  const blocoA = { id: 7, inicio: '2026-12-05T11:00:00.000Z', fim: '2026-12-05T12:00:00.000Z', atendimentos: [item] };
  const blocoB = { id: 8, inicio: '2026-12-05T13:00:00.000Z', fim: '2026-12-05T14:00:00.000Z', atendimentos: [] };
  const [antes, origem, meio, destino, depois] = datasDosAlvos([blocoA, blocoB], '2026-12-05');
  assert.deepEqual([antes.fim, meio.inicio, meio.fim, depois.inicio], [blocoA.inicio, blocoA.fim, blocoB.inicio, blocoB.fim]);
  assert.equal(destinoValido({ tipo: 'animal', item }, destino), true);
  assert.equal(destinoValido({ tipo: 'animal', item }, origem), false);
  assert.equal(destinoValido({ tipo: 'animal', item }, { bloco: { ...blocoB, atendimentos: [item] } }), false);
  assert.equal(destinoValido({ tipo: 'bloco', bloco: blocoA }, destino), false);
  assert.equal(destinoValido({ tipo: 'bloco', bloco: blocoA }, meio), true);
});

test('cliente HTTP sinaliza sessão expirada, conflito e indisponibilidade', async t => {
  let expirou = false;
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ erro: { mensagem: 'Sessão expirada' } }), { status: 401 }));
  await assert.rejects(requisicao('http://teste', '/agenda', { token: 'fixture', expirar: () => { expirou = true; } }), /Sessão expirada/);
  assert.equal(expirou, true);
  fetch.mock.mockImplementation(async () =>
    new Response(JSON.stringify({ erro: { mensagem: 'Horário ocupado', requestId: 'fixture' } }), { status: 409 }));
  await assert.rejects(requisicao('http://teste', '/agenda'), { message: 'Horário ocupado', status: 409, requestId: 'fixture' });
  fetch.mock.mockImplementation(async () => { throw new TypeError('fetch failed'); });
  await assert.rejects(requisicao('http://teste', '/agenda'), /Não foi possível conectar/);
});

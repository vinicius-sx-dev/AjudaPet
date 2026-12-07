import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { criarApp } from '../src/app.js';
import { db } from '../src/db.js';
import { reservarUsoGoogle } from '../src/rotas.js';
import { hoje } from '../src/validacao.js';

const banco = new URL(process.env.DATABASE_URL);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(banco.hostname) || !banco.pathname.endsWith('_test')) {
  throw new Error('Use um banco de teste local.');
}

const token = jwt.sign({ sub: '1' }, process.env.JWT_SECRET, { issuer: 'ajudapet', expiresIn: 60 });
const provider = {
  configurado: true, base: '',
  geocodificar: async () => null,
  rota: async () => ({ ordem: [0], metros: 20, segundos: 10, linha: '' }),
  mapa: async () => 'imagem'
};
let servidor;
let base;
before(async () => {
  const app = criarApp({ segredo: process.env.JWT_SECRET, googleMaps: provider, log: { info() {}, error: console.error } });
  servidor = app.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  base = 'http://127.0.0.1:' + servidor.address().port;
});
after(async () => {
  await new Promise(resolve => servidor.close(resolve));
  await db.$disconnect();
});

async function chamar(rota, { metodo = 'GET', dados, status = 200, auth = true } = {}) {
  const res = await fetch(base + rota, { method: metodo, headers: {
    ...(auth && { Authorization: 'Bearer ' + token }), 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID()
  }, body: dados && JSON.stringify(dados) });
  const corpo = await res.json();
  assert.equal(res.status, status, JSON.stringify(corpo));
  return corpo.dados ?? corpo.erro;
}

test('seleciona bloco atual, agrupa por casa e registra apenas o que foi feito', async () => {
  const agora = Date.now();
  const cliente = await chamar('/clientes', { metodo: 'POST', dados: { nome: 'Tutor Rotas', endereco: 'Incompleto',
    telefone: '5541900000000' }, status: 201 });
  const animal = especie => chamar('/clientes/' + cliente.id + '/animais', {
    metodo: 'POST', dados: { nome: especie, porte: 'Médio', especie }, status: 201
  });
  const gato = await animal('GATO');
  const cao = await animal('CAO');
  const bloco = await chamar('/agenda/blocos', { metodo: 'POST',
    dados: { inicio: new Date(agora - 30000).toISOString(), fim: new Date(agora + 30000).toISOString() }, status: 201 });
  const servico = await db.servico.findFirst({ where: { ativo: true } });
  const agendar = (pet, retirada) => chamar('/atendimentos', { metodo: 'POST', status: 201, dados: {
    animalId: pet.id, blocoHorarioId: bloco.id, valorPrevisto: '50.00', modalidadeRetirada: retirada,
    modalidadeDevolucao: 'PETSHOP', servicoIds: [servico.id]
  } });
  const a = await agendar(gato, 'PETSHOP');
  const b = await agendar(cao, 'PETSHOP');
  await chamar('/rotas/preparacao?tipo=retirada', { auth: false, status: 401 });
  const previa = await chamar('/rotas/preparacao?tipo=retirada');
  assert.equal(previa.blocoId, bloco.id);
  assert.deepEqual(previa.clientes.find(c => c.id === cliente.id).itens.map(p => p.especie), ['GATO', 'CAO']);
  const pedido = { tipo: 'retirada', blocoId: bloco.id, origem: { lat: -24.5, lng: -51.65 }, clientes: [{ id: cliente.id }] };
  const falha = await chamar('/rotas/calcular', { metodo: 'POST', dados: pedido });
  assert.equal(falha.indisponiveis[0].id, cliente.id);
  pedido.clientes[0].endereco = { lat: -24.51, lng: -51.65 };
  const calculada = await chamar('/rotas/calcular', { metodo: 'POST', dados: pedido });
  assert.equal(calculada.paradas[0].itens.length, 2);
  assert.equal((await db.cliente.findUnique({ where: { id: cliente.id } })).endereco, 'Incompleto');
  await chamar('/atendimentos/' + a.id + '/status', { metodo: 'PATCH', dados: { status: 'RECEBIDO' } });
  const volta = await chamar('/rotas/preparacao?tipo=entrega');
  assert.deepEqual(volta.clientes.find(c => c.id === cliente.id).itens.map(p => p.id), [a.id]);
  assert.equal((await chamar('/rotas/situacao?ids=' + a.id + ',' + b.id)).length, 2);
  await chamar('/atendimentos/' + a.id + '/finalizar', { metodo: 'POST', dados: { valorFinal: '50.00', pagamentoRecebido: '0.00' } });
  const resumo = await chamar('/gestao/transportes/' + hoje());
  assert.deepEqual(resumo.retirados.find(c => c.id === cliente.id).pets.map(p => p.id), [a.id]);
  assert.deepEqual(resumo.entregues.find(c => c.id === cliente.id).pets.map(p => p.id), [a.id]);
  assert.deepEqual(resumo.retiradasPendentes.find(c => c.id === cliente.id).pets.map(p => p.id), [b.id]);
  assert.equal(resumo.entregasPendentes.some(c => c.id === cliente.id), false);
});

test('cota mensal em MySQL bloqueia excesso mesmo com chamadas concorrentes', async () => {
  const resultados = await Promise.allSettled(Array.from({ length: 7 }, () => reservarUsoGoogle('routes', 3)));
  assert.equal(resultados.filter(r => r.status === 'fulfilled').length, 3);
  for (const r of resultados.filter(r => r.status === 'rejected')) assert.equal(r.reason.codigo, 'MAPAS_LIMITE');
});

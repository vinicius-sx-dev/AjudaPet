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

test('GEO/RT V2 confirma base, persiste uma rota ativa e mantém o pet pendente ao cancelar', async () => {
  const { assinarPlano, encerrarRota, iniciarRota, mudarParada, rotaAtiva } = await import('../src/rotaPersistente.js');
  const { mutacao } = await import('../src/db.js');
  const antes = provider.geocodificar;
  const ponto = { lat: -24.5, lng: -51.6, placeId: 'fixture-place', municipio: 'Fixture',
    uf: 'PR', pais: 'BR', cep: '85200000', numero: '12', endereco: 'Rua Fixture' };
  provider.geocodificar = async () => ponto;
  try {
    const endereco = { nome: 'Petshop fixture', logradouro: 'Rua Fixture', numero: '12',
      municipio: 'Fixture', uf: 'PR', cep: '85200-000', raioKm: 30, municipiosVizinhos: [] };
    await chamar('/configuracoes/petshop', { auth: false, status: 401 });
    const confirmacao = await chamar('/configuracoes/petshop/validar-endereco', { metodo: 'POST', dados: endereco });
    const configuracao = await chamar('/configuracoes/petshop', {
      metodo: 'PATCH', dados: { endereco, placeId: confirmacao.placeId, revisao: 0 }
    });
    assert.equal((await chamar('/configuracoes/petshop')).atual.revisao, configuracao.revisao);
    const visita = await db.atendimento.findFirstOrThrow({ where: {
      modalidadeRetirada: 'PETSHOP', statusOperacional: 'AGUARDANDO'
    }, include: { animal: { include: { cliente: true } } } });
    const cliente = visita.animal.cliente;
    const { candidatos } = await import('../src/rotas.js');
    const paradas = (await candidatos(db, 'retirada', visita.blocoHorarioId, new Date(), [cliente.id]))
      .map(parada => ({ ...parada, ponto }));
    const entrada = { tipo: 'retirada', blocoId: visita.blocoHorarioId };
    const planoToken = assinarPlano(process.env.JWT_SECRET, entrada, { paradas, destino: ponto, retorno: 'Petshop' }, configuracao.revisao);
    const iniciar = iniciarRota(process.env.JWT_SECRET);
    const resultados = await Promise.allSettled([1, 2].map(() => mutacao(tx => iniciar(tx, undefined, { planoToken }))));
    assert.equal(resultados.filter(item => item.status === 'fulfilled').length, 1);
    const rota = await rotaAtiva();
    assert.equal((await chamar('/rotas/ativa')).id, rota.id);
    assert.deepEqual(rota.plano.destino, { placeId: ponto.placeId });
    const pulada = await mutacao(tx => mudarParada(tx, { rota: rota.id, parada: cliente.id }, { revisao: rota.revisao, pulada: true }));
    assert.equal(pulada.plano.paradas[0].pulada, true);
    await assert.rejects(mutacao(tx => mudarParada(tx, { rota: rota.id, parada: cliente.id }, { revisao: rota.revisao, pulada: false })),
      erro => erro.status === 409);
    const cancelar = encerrarRota('CANCELADA');
    await mutacao(tx => cancelar(tx, rota.id));
    assert.equal((await chamar('/rotas/' + rota.id)).status, 'CANCELADA');
    assert.equal(await rotaAtiva(), null);
    assert.equal((await db.atendimento.findUnique({ where: { id: visita.id } })).statusOperacional, 'AGUARDANDO');
  } finally {
    provider.geocodificar = antes;
  }
});

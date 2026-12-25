import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { criarApp } from '../src/app.ts';
import { db } from '../src/db.ts';
import { reservarUsoGoogle } from '../src/rotas.ts';
import { diaLocal, hoje } from '../src/validacao.ts';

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
// A retirada só vale para blocos do dia corrente.
const blocoDeHoje = () => ({ inicio: { lte: new Date() }, fim: { gte: diaLocal(hoje()).toJSDate() } });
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
  const configBase = { nome: 'Petshop fixture', logradouro: 'Rua Fixture', numero: '12',
    municipio: 'Fixture', uf: 'PR', cep: '85200-000', raioKm: 30, municipiosVizinhos: [] };
  const geoBase = { lat: -24.5, lng: -51.6, placeId: 'fixture-place', municipio: 'Fixture',
    uf: 'PR', pais: 'BR', cep: '85200000', numero: '12' };
  const antes = provider.geocodificar;
  provider.geocodificar = async texto => texto.includes('Rua Fixture') ? geoBase : null;
  provider.geocodificarCoordenadas = async ponto => ({ ...geoBase, ...ponto, placeId: undefined });
  const { revisao } = await chamar('/configuracoes/petshop', {
    metodo: 'PATCH', dados: { endereco: configBase, placeId: geoBase.placeId, revisao: 0 }
  });
  try {
    const pedido = { tipo: 'retirada', blocoId: bloco.id, origem: { lat: -24.5, lng: -51.65 }, clientes: [{ id: cliente.id }] };
    const falha = await chamar('/rotas/calcular', { metodo: 'POST', dados: pedido });
    assert.equal(falha.indisponiveis[0].id, cliente.id);
    pedido.clientes[0].endereco = { lat: -24.51, lng: -51.65 };
    const calculada = await chamar('/rotas/calcular', { metodo: 'POST', dados: pedido });
    assert.equal(calculada.paradas[0].itens.length, 2);
    assert.equal(calculada.modoNavegacao, 'externa');
    const rota = await chamar('/rotas', { metodo: 'POST', dados: { planoToken: calculada.planoToken }, status: 201 });
    assert.equal(rota.plano.versaoPlano, 2);
    assert.equal((await chamar('/rotas/ativa')).id, rota.id);
    const chegar = await chamar('/rotas/' + rota.id + '/progresso', { metodo: 'PATCH',
      dados: { revisao: rota.revisao, paradaId: cliente.id, acao: 'chegar' } });
    assert.equal(chegar.plano.progresso.paradaId, cliente.id);
    assert.equal((await db.atendimento.findUnique({ where: { id: b.id } })).statusOperacional, 'AGUARDANDO');
    await chamar('/rotas/' + rota.id + '/cancelar', { metodo: 'POST' });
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
  } finally {
    provider.geocodificar = antes;
    await db.configuracaoPetshop.deleteMany({ where: { id: 1, revisao } });
  }
});

test('cota mensal em MySQL bloqueia excesso mesmo com chamadas concorrentes', async () => {
  const resultados = await Promise.allSettled(Array.from({ length: 7 }, () => reservarUsoGoogle('routes', 3)));
  assert.equal(resultados.filter(r => r.status === 'fulfilled').length, 3);
  for (const r of resultados.filter(r => r.status === 'rejected')) assert.equal(r.reason.codigo, 'MAPAS_LIMITE');
});

test('GEO/RT V2 confirma base, persiste uma rota ativa e mantém o pet pendente ao cancelar', async () => {
  const { assinarPlano, encerrarRota, iniciarRota, mudarParada, rotaAtiva } = await import('../src/rotaPersistente.ts');
  const { mutacao } = await import('../src/db.ts');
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
      modalidadeRetirada: 'PETSHOP', statusOperacional: 'AGUARDANDO', bloco: blocoDeHoje()
    }, include: { animal: { include: { cliente: true } } } });
    const cliente = visita.animal.cliente;
    const { candidatos } = await import('../src/rotas.ts');
    const paradas = (await candidatos(db, 'retirada', visita.blocoHorarioId, new Date(), [cliente.id]))
      .map(parada => ({ ...parada, ponto }));
    const entrada = { tipo: 'retirada', blocoId: visita.blocoHorarioId };
    const planoToken = assinarPlano(process.env.JWT_SECRET, entrada, { paradas, destino: ponto, retorno: 'Petshop' }, configuracao.revisao);
    const iniciar = iniciarRota(process.env.JWT_SECRET);
    const resultados = await Promise.allSettled([1, 2].map(() => mutacao(tx => iniciar(tx, undefined, { planoToken }))));
    assert.equal(resultados.filter(item => item.status === 'fulfilled').length, 1);
    const rota = await rotaAtiva();
    const { versaoPlano, progresso, ...legado } = rota.plano;
    await db.rotaTransporte.update({ where: { id: rota.id }, data: { plano: legado } });
    const restaurada = await chamar('/rotas/ativa');
    assert.equal(restaurada.id, rota.id);
    assert.equal(restaurada.plano.versaoPlano, undefined);
    assert.match(restaurada.plano.enderecoBase, /Rua Fixture/);
    assert.deepEqual(rota.plano.destino, { placeId: ponto.placeId });
    const pulada = await mutacao(tx => mudarParada(tx, { rota: rota.id, parada: cliente.id }, { revisao: rota.revisao, pulada: true }));
    assert.equal(pulada.plano.paradas[0].pulada, true);
    assert.equal(pulada.plano.versaoPlano, 2);
    const repetida = await mutacao(tx => mudarParada(tx, { rota: rota.id, parada: cliente.id }, { revisao: rota.revisao, pulada: true }));
    assert.equal(repetida.revisao, pulada.revisao);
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

test('R01/R05 reotimização explícita muda só pendências e rejeita revisão velha antes de calcular', async () => {
  const visita = await db.atendimento.findFirstOrThrow({ where: {
    modalidadeRetirada: 'PETSHOP', statusOperacional: 'AGUARDANDO', bloco: blocoDeHoje()
  }, include: { animal: true } });
  const cliente = await chamar('/clientes', { metodo: 'POST', status: 201,
    dados: { nome: 'Tutor Reotimização', endereco: 'Rua Dois', telefone: '5541900000000' } });
  const animal = await chamar('/clientes/' + cliente.id + '/animais', { metodo: 'POST', status: 201,
    dados: { nome: 'Pet Reotimização', porte: 'Médio' } });
  const servico = await db.servico.findFirstOrThrow({ where: { ativo: true } });
  const pet = await chamar('/atendimentos', { metodo: 'POST', status: 201, dados: {
    animalId: animal.id, blocoHorarioId: visita.blocoHorarioId, valorPrevisto: '35.00',
    modalidadeRetirada: 'PETSHOP', modalidadeDevolucao: 'PETSHOP', servicoIds: [servico.id]
  } });
  const baseGeo = { lat: -24.5, lng: -51.6, placeId: 'fixture-place', municipio: 'Fixture', uf: 'PR', pais: 'BR' };
  const anterior = { ...provider };
  let chamadas = 0;
  provider.geocodificar = async () => baseGeo;
  provider.geocodificarCoordenadas = async ponto => ({ ...baseGeo, ...ponto, placeId: undefined });
  provider.rota = async (_, __, paradas) => {
    chamadas++;
    const ordem = paradas.map((__, i) => i);
    return { ordem: chamadas === 2 ? ordem.reverse() : ordem, linha: '', metros: 100, segundos: 60 };
  };
  try {
    const origem = { lat: -24.5, lng: -51.61 };
    const previa = await chamar('/rotas/calcular', { metodo: 'POST', dados: {
      tipo: 'retirada', blocoId: visita.blocoHorarioId, origem,
      clientes: [visita.animal.clienteId, cliente.id].map((id, i) => ({
        id, endereco: { lat: -24.5, lng: -51.61 - i * 0.001 }
      }))
    } });
    const rota = await chamar('/rotas', { metodo: 'POST', status: 201, dados: { planoToken: previa.planoToken } });
    const endpoint = '/rotas/' + rota.id + '/reotimizar';
    const dados = { origem, revisao: rota.revisao };
    const reordenada = await chamar(endpoint, { metodo: 'POST', dados });
    assert.deepEqual(reordenada.registro.plano.paradas.map(p => p.id), [cliente.id, visita.animal.clienteId]);
    assert.equal(reordenada.registro.revisao, rota.revisao + 1);
    await chamar(endpoint, { metodo: 'POST', dados, status: 409 });
    assert.equal(chamadas, 2);
    await db.cliente.update({ where: { id: cliente.id }, data: { endereco: 'Rua Três após confirmação' } });
    const invalidada = await chamar('/rotas/ativa');
    assert.equal(invalidada.modoNavegacao, 'lista');
    assert.deepEqual(invalidada.enderecosInvalidos, [cliente.id]);
    await chamar(endpoint, { metodo: 'POST', dados: { origem, revisao: invalidada.revisao }, status: 409 });
    assert.equal(chamadas, 2);
    assert.equal((await db.atendimento.findUnique({ where: { id: pet.id } })).statusOperacional, 'AGUARDANDO');
    await chamar('/rotas/' + rota.id + '/cancelar', { metodo: 'POST' });
  } finally {
    Object.assign(provider, anterior);
  }
});

test('R10 prazo agregado aborta o provedor e libera a resposta 504', async () => {
  const temporario = criarApp({ segredo: process.env.JWT_SECRET, prazoRotasMs: 150,
    log: { info() {}, error: console.error },
    googleMaps: { ...provider, geocodificar: (_, signal) => new Promise((resolver, rejeitar) => {
      signal.addEventListener('abort', () => rejeitar(signal.reason), { once: true });
    }), rota: () => assert.fail('Não deve chamar a etapa de cálculo depois do prazo') }
  }).listen(0, '127.0.0.1');
  await once(temporario, 'listening');
  try {
    const visita = await db.atendimento.findFirstOrThrow({ where: {
      modalidadeRetirada: 'PETSHOP', statusOperacional: 'AGUARDANDO', bloco: blocoDeHoje()
    }, include: { animal: true } });
    const res = await fetch('http://127.0.0.1:' + temporario.address().port + '/rotas/calcular', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tipo: 'retirada', blocoId: visita.blocoHorarioId, clientes: [{ id: visita.animal.clienteId }] })
    });
    assert.equal(res.status, 504);
    assert.equal((await res.json()).erro.codigo, 'MAPAS_TIMEOUT');
  } finally {
    await new Promise(resolve => temporario.close(resolve));
  }
});

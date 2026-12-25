import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { criarApp } from '../src/app.ts';
import { db, Erro, snapshot } from '../src/db.ts';
import { candidatos } from '../src/rotas.ts';
import { previaFechamento } from '../src/relatorios.ts';
import { diaLocal, hoje } from '../src/validacao.ts';

const banco = new URL(process.env.DATABASE_URL);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(banco.hostname) || !banco.pathname.endsWith('_test')) {
  throw new Error('Use um banco de teste local.');
}
const log = { info() {}, error: console.error };
let servidor;
let url;
let token;
let servicos;

async function chamar(rota, { metodo = 'GET', dados, status = 200, chave = randomUUID() } = {}) {
  const resposta = await fetch(url + rota, {
    method: metodo,
    headers: { ...(token && { Authorization: 'Bearer ' + token }), 'Content-Type': 'application/json', 'Idempotency-Key': chave },
    body: dados && JSON.stringify(dados)
  });
  const corpo = await resposta.json();
  assert.equal(resposta.status, status, JSON.stringify(corpo));
  return { valor: corpo.dados ?? corpo.erro, repetida: resposta.headers.get('Idempotency-Replayed') };
}
const get = async rota => (await chamar(rota)).valor;
const post = async (rota, dados, status = 201) => (await chamar(rota, { metodo: 'POST', dados, status })).valor;
const dia = dias => diaLocal(hoje()).plus({ days: dias }).toISODate();
const intervalo = (data, inicio, fim) => ({ inicio: `${data}T${inicio}:00-03:00`, fim: `${data}T${fim}:00-03:00` });

async function tutor(nome, pets) {
  const cliente = await post('/clientes', { nome, telefone: '+5541900000000', endereco: 'Rua Fixture, 12' });
  const animais = [];
  for (const pet of pets) animais.push(await post(`/clientes/${cliente.id}/animais`, { nome: pet, porte: 'Médio' }));
  return { cliente, animais };
}
const agendar = (animalId, destino, extra = {}) => post('/atendimentos', {
  animalId, ...destino, servicoIds: servicos, valorPrevisto: '80.00',
  modalidadeRetirada: 'PETSHOP', modalidadeDevolucao: 'PETSHOP', ...extra
});

before(async () => {
  servidor = criarApp({ segredo: process.env.JWT_SECRET, log }).listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  url = 'http://127.0.0.1:' + servidor.address().port;
  token = (await post('/auth/login', { login: process.env.ADMIN_LOGIN, senha: process.env.ADMIN_PASSWORD }, 200)).token;
  servicos = [(await get('/servicos')).find(s => s.ativo).id];
});
after(async () => {
  await new Promise(resolve => servidor.close(resolve));
  await db.$disconnect();
});

test('ID 05/14 cenário de Ana: resposta perdida, FIFO, compensação e caixa', async () => {
  const antes = (await get(`/gestao/fechamentos/${hoje()}/previa`)).resumo;
  const { cliente, animais: [primeiro, segundo] } = await tutor('Ana Fixture', ['Bidu', 'Mel']);
  const antiga = await agendar(primeiro.id, { intervalo: intervalo('2026-11-02', '08:00', '09:00') }, { statusInicial: 'RECEBIDO' });
  await post(`/atendimentos/${antiga.id}/finalizar`, { valorFinal: '30.00' }, 200);
  // A dívida anterior precisa pertencer a outro período para separar caixa de faturamento.
  const passado = new Date('2026-11-02T15:00:00Z');
  await db.atendimento.update({ where: { id: antiga.id }, data: { recebidoEm: passado, entregueEm: passado } });
  await db.divida.update({ where: { atendimentoId: antiga.id }, data: { createdAt: passado } });

  const visita = await agendar(primeiro.id, { intervalo: intervalo('2026-11-03', '08:00', '09:00') }, { statusInicial: 'RECEBIDO' });
  const outra = await agendar(segundo.id, { blocoHorarioId: visita.blocoHorarioId });
  const entrega = { metodo: 'POST', chave: randomUUID(), dados: { valorFinal: '80.00', pagamentoRecebido: '50.00' } };
  const primeira = await chamar(`/atendimentos/${visita.id}/finalizar`, entrega);
  const repetida = await chamar(`/atendimentos/${visita.id}/finalizar`, entrega);
  assert.deepEqual(repetida.valor, primeira.valor);
  assert.equal(primeira.repetida, null);
  assert.equal(repetida.repetida, 'true');
  assert.equal(await db.divida.count({ where: { atendimentoId: visita.id } }), 1);
  assert.equal(await db.movimentacao.count({ where: { clienteId: cliente.id } }), 1);

  let extrato = await get(`/clientes/${cliente.id}/financeiro`);
  assert.equal(extrato.saldo, '60.00');
  assert.deepEqual(extrato.dividas.map(d => d.saldo), ['0.00', '60.00']);
  await post(`/clientes/${cliente.id}/compensacoes`, { valor: '10.00' });
  extrato = await get(`/clientes/${cliente.id}/financeiro`);
  assert.equal(extrato.saldo, '50.00');
  assert.equal((await get(`/clientes/${cliente.id}/cobranca`)).valorTotal, '50.00');

  const depois = (await get(`/gestao/fechamentos/${hoje()}/previa`)).resumo;
  const variou = (a, b) => (Number(b) - Number(a)).toFixed(2);
  assert.equal(variou(antes.faturado, depois.faturado), '80.00');
  assert.equal(variou(antes.caixa.liquido, depois.caixa.liquido), '50.00');
  assert.equal((await db.atendimento.findUnique({ where: { id: outra.id } })).statusOperacional, 'AGUARDANDO');
});

test('AUD-01 fechamento e balanço contam os atendimentos previstos', async () => {
  const antes = (await get(`/gestao/fechamentos/${hoje()}/previa`)).resumo;
  const { animais: [pet] } = await tutor('Tutor Previsto', ['Previsto']);
  await agendar(pet.id, { intervalo: intervalo(hoje(), '04:10', '04:20') });
  const depois = (await get(`/gestao/fechamentos/${hoje()}/previa`)).resumo;
  assert.equal(depois.previstos, antes.previstos + 1);
  assert.equal(depois.aguardando, antes.aguardando + 1);
  assert.equal(Number(depois.previsao) - Number(antes.previsao), 80);
});

test('AUD-02 pet recebido antes do dia agendado aparece hoje no Operacional', async () => {
  const { animais: [pet] } = await tutor('Tutor Adiantado', ['Adiantado']);
  const visita = await agendar(pet.id, { intervalo: intervalo(dia(3), '08:00', '09:00') });
  assert.ok(!(await get('/operacional')).some(item => item.id === visita.id));
  await chamar(`/atendimentos/${visita.id}/status`, { metodo: 'PATCH', dados: { status: 'RECEBIDO' } });
  assert.ok((await get('/operacional')).some(item => item.id === visita.id));
  assert.equal((await get('/operacional')).filter(item => item.id === visita.id).length, 1);
});

test('AUD-03 lista de clientes concilia saldo e cobertura com o extrato em uma consulta por página', async () => {
  const { cliente, animais: [pet] } = await tutor('Tutor Saldo', ['Saldo']);
  const { cliente: vazio } = await tutor('Tutor Sem Visitas', ['Novo']);
  const visita = await agendar(pet.id, { intervalo: intervalo('2026-11-04', '08:00', '09:00') }, { statusInicial: 'RECEBIDO' });
  await post(`/atendimentos/${visita.id}/finalizar`, { valorFinal: '100.10', pagamentoRecebido: '0.10' }, 200);
  const cobranca = await post(`/clientes/${cliente.id}/cobranca/preparar`);
  await post(`/clientes/${cliente.id}/cobrancas`, { cobrancaId: cobranca.id }, 200);
  const extra = await agendar(pet.id, { intervalo: intervalo('2026-11-05', '08:00', '09:00') }, { statusInicial: 'RECEBIDO' });
  await post(`/atendimentos/${extra.id}/finalizar`, { valorFinal: '20.00' }, 200);
  const lista = await get('/clientes');
  const item = lista.find(c => c.id === cliente.id);
  assert.equal(item.saldo, '120.00');
  assert.equal(item.saldoNaoCobrado, '20.00');
  assert.equal(lista.find(c => c.id === vazio.id).saldo, '0.00');
  for (const c of lista) {
    const extrato = await get(`/clientes/${c.id}/financeiro`);
    assert.deepEqual([c.saldo, c.saldoNaoCobrado], [extrato.saldo, extrato.saldoNaoCobrado], c.nome);
  }
});

test('AUD-04 fechamento ignora só dívidas quitadas sem eventos no período', async () => {
  const { cliente, animais: [pet] } = await tutor('Tutor Antigo', ['Antigo']);
  const criar = async (data, valor, pago) => {
    const visita = await agendar(pet.id, { intervalo: intervalo(data, '10:00', '11:00') }, { statusInicial: 'RECEBIDO' });
    await post(`/atendimentos/${visita.id}/finalizar`, { valorFinal: valor, pagamentoRecebido: pago }, 200);
    const instante = new Date(`${data}T15:00:00Z`);
    await db.atendimento.update({ where: { id: visita.id }, data: { recebidoEm: instante, entregueEm: instante } });
    const divida = await db.divida.update({ where: { atendimentoId: visita.id }, data: { createdAt: instante } });
    await db.abatimento.updateMany({ where: { dividaId: divida.id }, data: { createdAt: instante } });
    const abatimento = await db.abatimento.findFirst({ where: { dividaId: divida.id } });
    if (abatimento) await db.movimentacao.update({ where: { id: abatimento.movimentacaoId }, data: { createdAt: instante } });
    return { divida, movimentacaoId: abatimento?.movimentacaoId };
  };
  const quitada = await criar('2019-03-04', '40.00', '40.00');
  await criar('2019-03-05', '70.00', '0.00');
  const contas = async (data, corte) => (await snapshot(tx => previaFechamento(tx, data, corte))).resumo.contas;
  const corte = new Date('2019-03-08T12:00:00Z');
  assert.equal((await contas('2019-03-07', corte)).saldoGeral, '70.00');
  // O estorno posterior reabre a dívida antiga sem mudar o retrato anterior ao evento.
  await db.movimentacao.update({ where: { id: quitada.movimentacaoId }, data: { estornadaEm: new Date('2019-03-10T15:00:00Z') } });
  assert.equal((await contas('2019-03-07', corte)).saldoGeral, '70.00');
  const reaberto = await contas('2019-03-10', new Date('2019-03-11T12:00:00Z'));
  assert.deepEqual([reaberto.saldoInicial, reaberto.pagamentosLiquidos, reaberto.saldoGeral], ['70.00', '-40.00', '110.00']);
  await db.movimentacao.update({ where: { id: quitada.movimentacaoId }, data: { estornadaEm: null } });
  assert.equal((await get(`/clientes/${cliente.id}`)).saldo, '70.00');
});

test('AUD-05 retirada só aceita bloco que cruza o dia de hoje', async () => {
  const { animais: [pet] } = await tutor('Tutor Amanhã', ['Amanhã']);
  const visita = await agendar(pet.id, { intervalo: intervalo(dia(4), '08:00', '09:00') });
  assert.deepEqual(await candidatos(db, 'retirada', visita.blocoHorarioId), []);
  const noDia = new Date(`${dia(4)}T11:30:00Z`);
  assert.equal((await candidatos(db, 'retirada', visita.blocoHorarioId, noDia)).length, 1);
});

test('ID 03 série que cruza a meia-noite gera uma ocorrência por data e aparece nos dois dias', async () => {
  const { animais: [pet] } = await tutor('Tutor Noturno', ['Coruja']);
  const inicio = dia(40);
  const regra = { animalId: pet.id, diasSemana: [diaLocal(inicio).weekday], horaInicio: '23:30', horaFim: '01:00', inicioLocal: inicio,
    fimLocal: inicio, servicoIds: servicos, valorPrevisto: '80.00', modalidadeRetirada: 'PETSHOP', modalidadeDevolucao: 'PETSHOP' };
  const { hash } = await post('/recorrencias/previa', { regra }, 200);
  const serie = await post('/recorrencias', { regra, hash, confirmar: true });
  for (const data of [dia(41), dia(41), inicio]) await post('/recorrencias/sincronizar', { data }, 200);
  const ocorrencias = await db.ocorrenciaRecorrencia.findMany({ where: { recorrenciaId: serie.id } });
  assert.deepEqual(ocorrencias.map(o => [o.dataOriginal, o.estado]), [[inicio, 'GERADA']]);
  assert.equal(await db.atendimento.count({ where: { animalId: pet.id } }), 1);
  for (const [data, vezes] of [[inicio, 1], [dia(41), 1], [dia(42), 0]]) {
    const visitas = (await get('/agenda?data=' + data)).flatMap(b => b.atendimentos).filter(a => a.animalId === pet.id);
    assert.equal(visitas.length, vezes, data);
  }
});

test('ID 09/10/12 rota A/B/C: um de dois pets, pulo, retomada, revisão vencida e encerramento', async () => {
  const geo = { lat: -24.5, lng: -51.6, placeId: 'casa', municipio: 'Fixture', uf: 'PR', pais: 'BR', cep: '85200000', numero: '12' };
  const googleMaps = {
    configurado: true, base: '', geocodificar: async () => geo, geocodificarCoordenadas: async ponto => ({ ...geo, ...ponto }),
    rota: async (_, __, paradas) => ({ ordem: paradas.map((_, i) => i), metros: 900, segundos: 600, linha: '??' }),
    mapa: async () => { throw new Erro(503, 'MAPAS_INDISPONIVEL', 'Mapa fora do ar'); }
  };
  const app = criarApp({ segredo: process.env.JWT_SECRET, log, googleMaps }).listen(0, '127.0.0.1');
  await once(app, 'listening');
  const urlOriginal = url;
  url = 'http://127.0.0.1:' + app.address().port;
  const patch = async (rota, dados, status = 200) => (await chamar(rota, { metodo: 'PATCH', dados, status })).valor;
  try {
    const atual = (await get('/configuracoes/petshop')).atual;
    await patch('/configuracoes/petshop', { placeId: 'casa', revisao: atual?.revisao ?? 0, endereco: {
      nome: 'Petshop', logradouro: 'Rua Fixture', numero: '12', municipio: 'Fixture', uf: 'PR', cep: '85200-000' } });
    const casas = [await tutor('Casa A', ['A1', 'A2']), await tutor('Casa B', ['B1']), await tutor('Casa C', ['C1'])];
    const visitas = [];
    for (const animal of casas.flatMap(c => c.animais)) {
      visitas.push(await agendar(animal.id, visitas.length ? { blocoHorarioId: visitas[0].blocoHorarioId }
        : { intervalo: intervalo(hoje(), '00:00', '00:01') }));
    }
    const [a, b, c] = casas.map(item => item.cliente.id);
    const estado = async i => (await db.atendimento.findUnique({ where: { id: visitas[i].id } })).statusOperacional;
    const previa = await post('/rotas/calcular', { tipo: 'retirada', blocoId: visitas[0].blocoHorarioId,
      clientes: [a, b, c].map(id => ({ id })) }, 200);
    assert.deepEqual(previa.paradas.map(p => p.id), [a, b, c]);
    assert.equal(previa.mapaErro, 'Mapa fora do ar');
    let rota = await post('/rotas', { planoToken: previa.planoToken });
    await post('/rotas', { planoToken: previa.planoToken }, 409);
    const progresso = (paradaId, acao, status) => patch(`/rotas/${rota.id}/progresso`, { revisao: rota.revisao, paradaId, acao }, status);

    rota = await patch(`/rotas/${rota.id}/paradas/${b}`, { revisao: rota.revisao, pulada: true });
    const reaberta = await get('/rotas/ativa');
    assert.equal(reaberta.revisao, rota.revisao);
    assert.deepEqual(reaberta.plano.paradas.map(p => Boolean(p.pulada)), [false, true, false]);
    await patch(`/rotas/${rota.id}/paradas/${c}`, { revisao: rota.revisao - 1, pulada: true }, 409);
    assert.equal((await get('/rotas/ativa')).revisao, rota.revisao);

    rota = await progresso(a, 'chegar');
    assert.deepEqual([await estado(0), await estado(1)], ['AGUARDANDO', 'AGUARDANDO']);
    await patch(`/atendimentos/${visitas[0].id}/status`, { status: 'RECEBIDO' });
    await progresso(c, 'chegar', 409);
    rota = await progresso(a, 'continuar');
    rota = await progresso(c, 'chegar');
    await patch(`/atendimentos/${visitas[3].id}/status`, { status: 'RECEBIDO' });
    rota = await progresso(null, 'chegar');
    assert.equal(rota.plano.progresso.base, true);
    await post(`/rotas/${rota.id}/finalizar`, undefined, 200);
    assert.equal(await get('/rotas/ativa') ?? null, null);
    assert.deepEqual([await estado(0), await estado(1), await estado(2), await estado(3)],
      ['RECEBIDO', 'AGUARDANDO', 'AGUARDANDO', 'RECEBIDO']);
    const dia = await get(`/gestao/transportes/${hoje()}`);
    const pets = lista => lista.flatMap(item => item.pets.map(pet => pet.id));
    assert.ok([0, 3].every(i => pets(dia.retirados).includes(visitas[i].id)));
    assert.ok([1, 2].every(i => pets(dia.retiradasPendentes).includes(visitas[i].id)));
  } finally {
    url = urlOriginal;
    await new Promise(resolve => app.close(resolve));
  }
});

test('AUD-06 limite de login separa clientes atrás de um proxy confiável', async () => {
  const app = criarApp({ segredo: process.env.JWT_SECRET, log, proxies: 1 }).listen(0, '127.0.0.1');
  await once(app, 'listening');
  const tentar = ip => fetch(`http://127.0.0.1:${app.address().port}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: JSON.stringify({ login: 'invasor', senha: 'errada' })
  }).then(r => r.status);
  try {
    const lote = await Promise.all(Array.from({ length: 21 }, () => tentar('203.0.113.7')));
    assert.equal(lote.filter(s => s === 429).length, 1);
    assert.equal(await tentar('198.51.100.9'), 401);
  } finally {
    await new Promise(resolve => app.close(resolve));
  }
});

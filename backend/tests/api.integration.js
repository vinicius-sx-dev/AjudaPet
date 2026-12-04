import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { criarApp } from '../src/app.js';
import { db, mutacao } from '../src/db.js';
import { finalizar } from '../src/financeiro.js';
import { hoje } from '../src/validacao.js';

if (!process.env.DATABASE_URL || new URL(process.env.DATABASE_URL).pathname.split('/')[1]?.endsWith('_test') !== true) {
  throw new Error('Execute os testes pelo script test:integration com um banco isolado.');
}
const logs = [];
const log = { info: item => logs.push(item), error: item => logs.push(item) };
const app = criarApp({ segredo: process.env.JWT_SECRET, log });
let servidor;
let base;
let token;
let banhoId;
let tosaId;

async function escutar() {
  servidor = app.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  base = 'http://127.0.0.1:' + servidor.address().port;
}

async function chamada(metodo, rota, dados, { status = 200, chave, auth = token } = {}) {
  const resposta = await fetch(base + rota, {
    method: metodo,
    headers: {
      ...(auth && { Authorization: 'Bearer ' + auth }),
      ...(chave && { 'Idempotency-Key': chave }),
      ...(dados !== undefined && { 'Content-Type': 'application/json' })
    },
    body: dados === undefined ? undefined : JSON.stringify(dados)
  });
  const json = resposta.status === 204 ? {} : await resposta.json();
  assert.ok(resposta.headers.get('X-Request-Id'));
  if (status !== null) assert.equal(resposta.status, status, JSON.stringify(json));
  return { status: resposta.status, dados: json.dados, erro: json.erro };
}
const get = async rota => (await chamada('GET', rota)).dados;
const post = async (rota, dados, status = 201, chave = randomUUID()) => (await chamada('POST', rota, dados, { status, chave })).dados;
const patch = async (rota, dados, status = 200, chave = randomUUID()) => (await chamada('PATCH', rota, dados, { status, chave })).dados;
const clienteRota = id => '/clientes/' + id;
const atendimentoRota = id => '/atendimentos/' + id;
const tempo = (dia, hora) => dia + 'T' + hora + ':00-03:00';
const janela = (dia, primeira, ultima, diaFim = dia) => ({ inicio: tempo(dia, primeira), fim: tempo(diaFim, ultima) });
const criarBloco = (dia, inicio, fim, diaFim) => post('/agenda/blocos', janela(dia, inicio, fim, diaFim));
const receber = (item) => patch(atendimentoRota(item.id) + '/status', { status: 'RECEBIDO' });
const entregar = (item, valorFinal, pagamentoRecebido = '0.00', status = 200) =>
  post(atendimentoRota(item.id) + '/finalizar', { valorFinal, pagamentoRecebido }, status);
const saldo = id => get(clienteRota(id) + '/financeiro');

async function criarCliente(nome) {
  return post('/clientes', { nome, telefone: '+55 (41) 90000-0000', endereco: 'Endereço fictício & #2' });
}
async function animal(cliente, nome) {
  return post(clienteRota(cliente.id) + '/animais', { nome, porte: 'Médio' });
}
function dadosAtendimento(animal, bloco, extras = {}) {
  return {
    animalId: animal.id, blocoHorarioId: bloco.id, servicoIds: [banhoId],
    valorPrevisto: '75.00', modalidadeRetirada: 'PETSHOP', modalidadeDevolucao: 'PROPRIETARIO',
    ...extras
  };
}
function agendar(animal, bloco, extras = {}) {
  return post('/atendimentos', dadosAtendimento(animal, bloco, extras));
}

before(async () => {
  await escutar();
  token = (await chamada('POST', '/auth/login', { login: process.env.ADMIN_LOGIN, senha: process.env.ADMIN_PASSWORD })).dados.token;
  const servicos = await get('/servicos');
  assert.deepEqual(servicos.map(servico => servico.nome), ['Banho', 'Tosa', 'Tosa higiênica']);
  banhoId = servicos[0].id;
  tosaId = servicos[1].id;
});
after(async () => {
  await new Promise(resolve => servidor?.close(resolve));
  await db.$disconnect();
});

test('AUTH-01 autenticação, erros sanitizados e sessão expirada', async () => {
  await chamada('POST', '/auth/login', { login: 'errado', senha: 'senha-ficticia' }, { status: 401 });
  await chamada('GET', '/clientes', undefined, { status: 401, auth: null });
  await chamada('GET', '/clientes', undefined, { status: 401, auth: 'invalido' });
  const expirado = jwt.sign({ sub: '1' }, process.env.JWT_SECRET, { expiresIn: -1, issuer: 'ajudapet' });
  await chamada('GET', '/clientes', undefined, { status: 401, auth: expirado });
  assert.equal((await get('/auth/me')).login, process.env.ADMIN_LOGIN);
  const registrado = JSON.stringify(logs);
  assert.ok(!registrado.includes(token) && !registrado.includes(process.env.ADMIN_PASSWORD) && !registrado.includes('senha-ficticia'));
  assert.ok(logs.some(item => item.rota === '/auth/login' && item.status === 401 && item.requestId));
});

test('CAD-01 cadastro, busca, edição, vínculo e snapshot do serviço', async () => {
  const cliente = await criarCliente('Cliente Cadastro');
  const thor = await animal(cliente, 'Thor Cadastro');
  await animal(cliente, 'Luna Cadastro');
  assert.equal((await get('/clientes?busca=Luna%20Cadastro'))[0]._count.animais, 2);
  assert.equal((await patch(clienteRota(cliente.id), { endereco: 'Outro endereço' })).endereco, 'Outro endereço');
  await patch('/animais/' + thor.id, { porte: 'Grande', raca: null });
  await patch('/animais/' + thor.id, { clienteId: cliente.id + 1 }, 422);
  await post('/clientes', { nome: 'a'.repeat(121), endereco: 'Rua', telefone: '1' }, 422);
  const servico = await post('/servicos', { nome: 'Serviço de teste' });
  const bloco = await criarBloco('2030-01-01', '08:00', '09:00');
  const item = await agendar(thor, bloco, { servicoIds: [servico.id] });
  await patch('/servicos/' + servico.id, { nome: 'Nome atualizado', ativo: false });
  const editado = await patch(atendimentoRota(item.id), { servicoIds: [servico.id], valorPrevisto: '20.00' });
  assert.equal(editado.servicos[0].nomeServicoSnapshot, 'Serviço de teste');
  await post('/atendimentos', dadosAtendimento((await get(clienteRota(cliente.id) + '/animais'))[0], bloco, { servicoIds: [servico.id] }), 409);
  const outro = await criarCliente('Outro Cadastro');
  await post('/atendimentos', dadosAtendimento(thor, bloco, { clienteId: outro.id }), 409);
});

test('AG-01 a AG-06 intervalos semiabertos, conflitos, agrupamento e concorrência', async () => {
  const dia = '2030-01-02';
  const bloco = await criarBloco(dia, '08:00', '09:20');
  await criarBloco(dia, '09:20', '10:00');
  for (const [inicio, fim] of [['09:00', '10:30'], ['08:00', '08:05'], ['08:10', '08:50'], ['07:30', '11:00']]) {
    const falha = await chamada('POST', '/agenda/blocos', janela(dia, inicio, fim), { status: 409 });
    assert.equal(falha.erro.codigo, 'CONFLITO');
    assert.ok(falha.erro.detalhes.id);
  }
  const respostas = await Promise.all([
    chamada('POST', '/agenda/blocos', janela(dia, '12:00', '13:00'), { status: null }),
    chamada('POST', '/agenda/blocos', janela(dia, '12:15', '13:15'), { status: null })
  ]);
  assert.deepEqual(respostas.map(item => item.status).sort(), [201, 409]);
  const a = await animal(await criarCliente('A Agrupamento'), 'Thor');
  const b = await animal(await criarCliente('B Agrupamento'), 'Rex');
  const c = await animal(await criarCliente('C Agrupamento'), 'Mel');
  await agendar(a, bloco);
  await agendar(b, bloco);
  await post('/atendimentos', dadosAtendimento(a, bloco), 409);
  const duplicatas = await Promise.all([randomUUID(), randomUUID()].map(chave =>
    chamada('POST', '/atendimentos', dadosAtendimento(c, bloco), { status: null, chave })));
  assert.deepEqual(duplicatas.map(item => item.status).sort(), [201, 409]);
  const diaSalvo = await get('/agenda?data=' + dia);
  assert.equal(diaSalvo.length, 3);
  assert.equal(diaSalvo[0].atendimentos.length, 3);
});

test('AG-07 a AG-12 remanejamento, fim de semana, meia-noite e histórico protegido', async () => {
  const dia = '2030-01-05';
  const proprietario = await criarCliente('Movimentações de agenda');
  const thor = await animal(proprietario, 'Thor');
  const origem = await criarBloco(dia, '20:00', '21:20');
  const destino = await criarBloco(dia, '21:20', '22:00');
  const item = await agendar(thor, origem, { observacoes: 'Preservar' });
  await patch('/agenda/blocos/' + origem.id, janela(dia, '20:00', '21:20'));
  const movido = await patch(atendimentoRota(item.id), { blocoHorarioId: destino.id });
  assert.equal(movido.blocoHorarioId, destino.id);
  assert.equal(movido.observacoes, 'Preservar');
  assert.equal(movido.servicos[0].nomeServicoSnapshot, 'Banho');
  await chamada('DELETE', '/agenda/blocos/' + origem.id, undefined, { status: 204 });
  const noite = await patch(atendimentoRota(item.id), { intervalo: janela(dia, '23:30', '00:30', '2030-01-06') });
  const movidoBloco = await patch('/agenda/blocos/' + noite.blocoHorarioId, { novoInicio: tempo(dia, '23:45') });
  assert.equal((+new Date(movidoBloco.fim) - +new Date(movidoBloco.inicio)) / 3600000, 1);
  await patch('/agenda/blocos/' + noite.blocoHorarioId, { novoInicio: tempo(dia, '21:20') }, 409);
  const sabado = await get('/agenda?data=' + dia);
  const domingo = await get('/agenda?data=2030-01-06');
  assert.equal(sabado.at(-1).id, domingo[0].id);
  assert.equal(domingo[0].atendimentos[0].id, item.id);
  const passado = await criarBloco('2021-08-08', '02:00', '02:01');
  const excedeu = await agendar(thor, passado);
  assert.equal((await get('/agenda?data=2021-08-08'))[0].atendimentos[0].statusOperacional, 'AGUARDANDO');
  await receber(excedeu);
  await chamada('DELETE', atendimentoRota(excedeu.id), undefined, { status: 409 });
  await entregar(excedeu, '0.00');
  await chamada('DELETE', atendimentoRota(excedeu.id), undefined, { status: 409 });
  await patch(atendimentoRota(excedeu.id), { blocoHorarioId: destino.id }, 409);
  await patch('/agenda/blocos/' + passado.id, { novoInicio: tempo(dia, '18:00') }, 409);
});

test('OP-01 a OP-05, FIN-01/02/03/07 e cenário Mariana/Carlos', async () => {
  const mariana = await criarCliente('Mariana Ávila');
  const carlos = await criarCliente('Carlos');
  const thor = await animal(mariana, 'Thor');
  const luna = await animal(mariana, 'Luna');
  const rex = await animal(carlos, 'Rex');
  const bloco = await criarBloco('2030-01-08', '08:00', '09:20');
  const primeiro = await agendar(thor, bloco, { modalidadeDevolucao: 'PETSHOP' });
  const rexItem = await agendar(rex, bloco, { modalidadeRetirada: 'PROPRIETARIO', modalidadeDevolucao: 'PETSHOP' });
  const quarto = await agendar(await animal(carlos, 'Bob'), bloco, { modalidadeRetirada: 'PROPRIETARIO' });
  assert.equal(quarto.modalidadeDevolucao, 'PROPRIETARIO');
  assert.equal(rexItem.modalidadeRetirada, 'PROPRIETARIO');
  await entregar(primeiro, '60.00', '0.00', 409);
  await patch(atendimentoRota(primeiro.id) + '/status', { status: 'ENTREGUE' }, 422);
  const recebido = await receber(primeiro);
  assert.equal((await receber(primeiro)).recebidoEm, recebido.recebidoEm);
  const chaveInclusao = randomUUID();
  const dados = dadosAtendimento(luna, bloco, { statusInicial: 'RECEBIDO', servicoIds: [banhoId, tosaId] });
  const [lunaItem, mesmaLuna] = await Promise.all([
    post('/atendimentos', dados, 201, chaveInclusao), post('/atendimentos', dados, 201, chaveInclusao)
  ]);
  assert.deepEqual(lunaItem, mesmaLuna);
  assert.equal(lunaItem.statusOperacional, 'RECEBIDO');
  assert.equal((await saldo(mariana.id)).dividas.length, 0);
  await db.atendimento.update({ where: { id: lunaItem.id }, data: { recebidoEm: new Date('2026-01-01T12:00:00Z') } });
  assert.ok((await get('/operacional?data=' + hoje())).some(item => item.id === lunaItem.id));
  await entregar(primeiro, '60.00');

  const chave = randomUUID();
  const rota = atendimentoRota(lunaItem.id) + '/finalizar';
  const payload = { valorFinal: '80.00', pagamentoRecebido: '80.00' };
  const repeticoes = await Promise.all([
    post(rota, payload, 200, chave), post(rota, payload, 200, chave)
  ]);
  assert.deepEqual(repeticoes[0], repeticoes[1]);
  assert.equal(repeticoes[0].saldoAnterior, '60.00');
  await post(rota, { ...payload, valorFinal: '81.00' }, 409, chave);
  await post(rota, payload, 409);
  const historico = await saldo(mariana.id);
  assert.deepEqual(historico.dividas.map(item => [item.valorAtual, item.saldo]), [['60.00', '0.00'], ['80.00', '60.00']]);
  assert.equal(historico.movimentacoes.length, 1);
  await post(clienteRota(mariana.id) + '/compensacoes', { valor: '10.00' });
  assert.equal((await saldo(mariana.id)).saldo, '50.00');
  await receber(rexItem);
  await entregar(rexItem, '22.00');
  assert.equal((await saldo(mariana.id)).saldo, '50.00');

  const previa = await get(clienteRota(mariana.id) + '/cobranca');
  assert.match(previa.mensagem, /Luna.*R\$ 50,00/);
  assert.doesNotMatch(previa.mensagem, /Thor/);
  assert.match(previa.mensagem, /Compensações abatidas: R\$ 10,00/);
  assert.equal((await get('/animais/' + luna.id + '/historico')).total, 1);
  assert.equal((await get('/animais/' + thor.id + '/historico')).total, 1);
  assert.equal((await get(clienteRota(mariana.id) + '/historico')).total, 2);
});

test('FIN-04/05/06/08–14 rollback, FIFO, precisão, idempotência e ajustes', async () => {
  const cliente = await criarCliente('Financeiro');
  const pet = await animal(cliente, 'Nina');
  const primeiro = await agendar(pet, await criarBloco('2030-01-09', '08:00', '09:00'), { statusInicial: 'RECEBIDO' });
  await assert.rejects(mutacao(async tx => {
    await finalizar(tx, primeiro.id, { valorFinal: '60.00', pagamentoRecebido: '15.00' });
    throw new Error('Falha injetada antes do commit');
  }), /Falha injetada/);
  await entregar(primeiro, '60.00', '60.01', 409);
  assert.equal((await saldo(cliente.id)).dividas.length, 0);
  assert.equal((await saldo(cliente.id)).movimentacoes.length, 0);
  assert.equal((await get('/agenda?data=2030-01-09'))[0].atendimentos[0].statusOperacional, 'RECEBIDO');
  await entregar(primeiro, '60.00');
  for (const [inicio, fim, valor] of [['09:00', '10:00', '40.00'], ['10:00', '11:00', '80.00'], ['11:00', '12:00', '0.00']]) {
    const item = await agendar(pet, await criarBloco('2030-01-09', inicio, fim), { statusInicial: 'RECEBIDO' });
    await entregar(item, valor);
  }
  const rota = clienteRota(cliente.id);
  const pagamento = rota + '/pagamentos';
  const chave = randomUUID();
  const primeiroPagamento = await post(pagamento, { valor: '90.00' }, 201, chave);
  assert.deepEqual(await post(pagamento, { valor: '90.00' }, 201, chave), primeiroPagamento);
  await post(pagamento, { valor: '89.00' }, 409, chave);
  for (const [valor, status] of [['-1.00', 422], ['1.111', 422], ['0.00', 422], ['90.01', 409]]) {
    await post(pagamento, { valor }, status);
  }
  let extrato = await saldo(cliente.id);
  assert.equal(extrato.saldo, '90.00');
  assert.deepEqual(extrato.dividas.map(item => item.saldo), ['0.00', '10.00', '80.00', '0.00']);
  assert.equal(extrato.dividas[3].statusPagamento, 'QUITADO');
  const divida = extrato.dividas[0];
  await patch('/dividas/' + divida.id, { valor: '59.99', motivo: 'Auditoria' }, 409);
  const estorno = await patch('/movimentacoes/' + primeiroPagamento.id, { valor: '20.00', motivo: 'Valor lançado incorretamente' });
  assert.equal(estorno.substituta.referenciaOriginalId, primeiroPagamento.id);
  await patch('/dividas/' + divida.id, { valor: '20.30', motivo: 'Preço revisto' });
  const concorrentes = await Promise.all([randomUUID(), randomUUID()].map(chave =>
    chamada('POST', pagamento, { valor: '100.00' }, { status: null, chave })));
  assert.deepEqual(concorrentes.map(item => item.status).sort(), [201, 409]);
  await post(rota + '/compensacoes', { valor: '20.00' });
  extrato = await saldo(cliente.id);
  assert.equal(extrato.saldo, '0.30');
  assert.equal(extrato.dividas[0].ajustes[0].valorPosterior, '20.30');
  assert.equal(extrato.dividas[0].atendimento.valorFinal, '20.30');
  assert.equal(extrato.movimentacoes[0].tipo, 'COMPENSACAO');
  assert.ok(extrato.movimentacoes.find(item => item.id === primeiroPagamento.id).estornadaEm);
  await post(pagamento, { valor: '0.30' });
  assert.equal((await saldo(cliente.id)).saldo, '0.00');

  const miudos = await criarCliente('Centavos');
  const gata = await animal(miudos, 'Nana');
  for (const [inicio, fim, valor] of [['12:00', '13:00', '0.10'], ['13:00', '14:00', '0.20']]) {
    await entregar(await agendar(gata, await criarBloco('2030-01-09', inicio, fim), { statusInicial: 'RECEBIDO' }), valor);
  }
  assert.equal((await saldo(miudos.id)).saldo, '0.30');
});

test('WA-01/03–07 snapshot, confirmação, cancelamento, cobertura e saldo zero', async () => {
  const cliente = await criarCliente('João & Família #1');
  const pet = await animal(cliente, 'Fênix');
  const rota = clienteRota(cliente.id);
  await post(rota + '/cobranca/preparar', undefined, 409);
  const item = await agendar(pet, await criarBloco('2030-01-10', '10:00', '11:00'), { statusInicial: 'RECEBIDO' });
  const entregue = await entregar(item, '50.00');
  await get(rota + '/cobranca');
  assert.equal(await db.cobranca.count({ where: { clienteId: cliente.id } }), 0);
  const rascunhoIgnorado = await post(rota + '/cobranca/preparar');
  assert.equal(rascunhoIgnorado.confirmadaEm, null);
  assert.deepEqual(await get(rota + '/cobrancas'), []);
  const rascunho = await post(rota + '/cobranca/preparar');
  assert.match(rascunho.mensagem, /João & Família #1/);
  assert.equal(rascunho.telefone, '5541900000000');

  await entregar(await agendar(pet, await criarBloco('2030-01-10', '11:00', '12:00'), { statusInicial: 'RECEBIDO' }), '30.00');
  await patch('/dividas/' + entregue.divida.id, { motivo: 'Ajuste de preço', valor: '60.00' });

  const payload = { cobrancaId: rascunho.id };
  const primeiro = await post(rota + '/cobrancas', payload, 200);
  assert.deepEqual(await post(rota + '/cobrancas', payload, 200), primeiro);
  assert.equal(primeiro.valorTotal, '50.00');
  assert.equal((await saldo(cliente.id)).saldoNaoCobrado, '40.00');
  assert.equal((await get(rota + '/cobrancas')).length, 1);

  const pagamento = await post(rota + '/pagamentos', { valor: '25.00' });
  assert.equal((await saldo(cliente.id)).dividas[0].saldoNaoCobrado, '0.00');
  await patch('/movimentacoes/' + pagamento.id, { motivo: 'Estorno solicitado', valor: '0.00' });
  const reaberta = (await saldo(cliente.id)).dividas[0];
  assert.equal(reaberta.saldo, '60.00');
  assert.equal(reaberta.saldoNaoCobrado, '25.00');
});

test('HIS-01 a HIS-03 frequência conta entrega e respeita virada de mês e ano local', async () => {
  const cliente = await criarCliente('Histórico anual');
  const pet = await animal(cliente, 'Dália');
  const primeiro = await agendar(pet, await criarBloco('2030-01-11', '12:00', '13:00'), { servicoIds: [banhoId, tosaId], statusInicial: 'RECEBIDO' });
  const segundo = await agendar(pet, await criarBloco('2030-01-11', '13:00', '14:00'), { statusInicial: 'RECEBIDO' });
  await entregar(primeiro, '0.00');
  await entregar(segundo, '20.00');
  await db.atendimento.update({ where: { id: primeiro.id }, data: { entregueEm: new Date('2027-01-01T02:59:00Z') } });
  await db.atendimento.update({ where: { id: segundo.id }, data: { entregueEm: new Date('2027-01-01T03:01:00Z') } });
  await agendar(pet, await criarBloco('2030-01-11', '14:00', '15:00'), { statusInicial: 'RECEBIDO' });
  const removido = await agendar(pet, await criarBloco('2030-01-11', '15:00', '16:00'));
  await chamada('DELETE', atendimentoRota(removido.id), undefined, { status: 204 });
  const historico = await get('/animais/' + pet.id + '/historico?fim=2026-12-31');
  assert.equal(historico.total, 2);
  assert.deepEqual(historico.porAno, { 2026: 1, 2027: 1 });
  assert.deepEqual(historico.porMes, { '2026-12': 1, '2027-01': 1 });
  assert.equal(historico.visitas.length, 1);
  assert.equal(historico.visitas[0].valorFinal, '0.00');
});

test('APP-01 parcialmente e APP-02 API real após reinício e respostas HTTP controladas', async () => {
  const cliente = await criarCliente('Cliente persistido');
  await new Promise(resolve => servidor.close(resolve));
  await db.$disconnect();
  await escutar();
  assert.equal((await get(clienteRota(cliente.id))).nome, 'Cliente persistido');
  const falha = await chamada('GET', '/clientes/9abc', undefined, { status: 422 });
  assert.equal(falha.erro.codigo, 'ENTRADA_INVALIDA');
  assert.equal((await get('/health')).status, 'ok');
});

test('API valida payloads malformados, limites, chave obrigatória e campos protegidos', async () => {
  for (const [corpo, status, codigo] of [
    ['{"nome":', 400, 'JSON_INVALIDO'],
    [JSON.stringify({ nome: 'x'.repeat(40000) }), 413, 'CORPO_GRANDE']
  ]) {
    const resposta = await fetch(base + '/clientes', { method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: corpo });
    assert.equal(resposta.status, status);
    assert.equal((await resposta.json()).erro.codigo, codigo);
  }
  const dados = { nome: 'Teste', telefone: '5541900000000', endereco: 'Endereço fictício' };
  await chamada('POST', '/clientes', dados, { status: 422 });
  await chamada('POST', '/clientes', { ...dados, saldo: '100.00' }, { status: 422, chave: randomUUID() });
  for (const id of ['0', '-1', '1.1', '2147483648']) {
    await chamada('GET', '/clientes/' + id, undefined, { status: 422 });
  }
  await chamada('GET', '/rota-inexistente', undefined, { status: 404 });
  await chamada('GET', '/clientes/2147483647', undefined, { status: 404 });
  await chamada('GET', '/agenda?data=2026-02-30', undefined, { status: 422 });
  await chamada('GET', '/operacional?data=2026-12-03&data=2026-12-04', undefined, { status: 422 });
});

test('API protege todas as áreas contra ausência de autenticação', async () => {
  for (const [metodo, rota, corpo] of [
    ['GET', '/agenda'], ['GET', '/operacional'], ['GET', '/clientes'], ['GET', '/servicos'],
    ['GET', '/animais/1/historico'], ['GET', '/clientes/1/financeiro'],
    ['POST', '/clientes/1/pagamentos', { valor: '10.00' }],
    ['POST', '/atendimentos/1/finalizar', { valorFinal: '10.00' }],
    ['PATCH', '/dividas/1', { valor: '0.00', motivo: 'Teste' }],
    ['POST', '/clientes/1/cobrancas', { cobrancaId: 1 }],
    ['DELETE', '/agenda/blocos/1']
  ]) {
    await chamada(metodo, rota, corpo, { auth: null, status: 401 });
  }
  const assinar = (dados, opcoes = {}) => jwt.sign(dados, process.env.JWT_SECRET, opcoes);
  for (const auth of [
    assinar({ sub: '2' }, { expiresIn: '1h', issuer: 'ajudapet' }),
    assinar({ sub: '1' }, { issuer: 'ajudapet' }),
    assinar({ sub: '1' }, { expiresIn: '1h', issuer: 'outro' }),
    jwt.sign({ sub: '1' }, 'segredo-diferente', { expiresIn: '1h', issuer: 'ajudapet' })
  ]) await chamada('GET', '/auth/me', undefined, { auth, status: 401 });
});

test('API confirma snapshot somente do respectivo cliente e mantém isolamento financeiro', async () => {
  const primeiro = await criarCliente('Isolamento um');
  const segundo = await criarCliente('Isolamento dois');
  const pet = await animal(primeiro, 'Aurora');
  const item = await agendar(pet, await criarBloco('2030-02-01', '08:00', '09:00'), { statusInicial: 'RECEBIDO' });
  await entregar(item, '100.00');
  const snapshot = await post(clienteRota(primeiro.id) + '/cobranca/preparar');
  await post(clienteRota(segundo.id) + '/cobrancas', { cobrancaId: snapshot.id }, 404);
  await post(clienteRota(segundo.id) + '/pagamentos', { valor: '10.00' }, 409);
  assert.equal((await saldo(primeiro.id)).saldo, '100.00');
  assert.equal((await get(clienteRota(primeiro.id) + '/cobrancas')).length, 0);
});

test('API suporta rajadas de leituras e pagamentos concorrentes preservando invariantes', async () => {
  const cliente = await criarCliente('Concorrência ampliada');
  const pet = await animal(cliente, 'Sol');
  const item = await agendar(pet, await criarBloco('2030-02-02', '08:00', '09:00'), { statusInicial: 'RECEBIDO' });
  await entregar(item, '100.00');
  const rota = clienteRota(cliente.id);
  const resultados = await Promise.all(Array.from({ length: 12 }, () =>
    chamada('POST', rota + '/pagamentos', { valor: '10.00' }, { status: null, chave: randomUUID() })));
  assert.equal(resultados.filter(item => item.status === 201).length, 10);
  assert.equal(resultados.filter(item => item.status === 409).length, 2);
  const leituras = await Promise.all(Array.from({ length: 30 }, () => get(rota + '/financeiro')));
  assert.ok(leituras.every(item => item.saldo === '0.00' && item.movimentacoes.length === 10));
  const extrato = leituras[0];
  const { Prisma } = await import('@prisma/client');
  for (const movimento of extrato.movimentacoes) {
    const total = movimento.abatimentos.reduce((soma, item) => soma.plus(item.valor), new Prisma.Decimal(0));
    assert.equal(total.toFixed(2), movimento.valor);
  }
  assert.ok(extrato.dividas.every(item => new Prisma.Decimal(item.saldo).gte(0)));
});

test('API limita tentativas inválidas de login e inclui identificador e cabeçalhos', async () => {
  let limite;
  for (let tentativa = 0; tentativa < 25; tentativa++) {
    const resposta = await chamada('POST', '/auth/login', { login: 'inexistente', senha: 'fixture-incorreta' }, { status: null });
    assert.ok([401, 429].includes(resposta.status));
    if (resposta.status === 429) { limite = resposta; break; }
  }
  assert.equal(limite?.erro.codigo, 'LIMITE_LOGIN');
  const resposta = await fetch(base + '/servicos', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal(resposta.headers.get('Cache-Control'), 'no-store');
  assert.equal(resposta.headers.get('X-Powered-By'), null);
});

const rotaTroca = '/agenda/blocos/troca';
const posicaoBloco = ({ id, inicio, fim, atendimentos = [] }) => ({
  id, inicio, fim, atendimentos: atendimentos.map(({ id, statusOperacional }) => ({ id, statusOperacional }))
});
const trocar = (dia, a, b, adjacentes, status = 200) =>
  chamada('POST', rotaTroca, { dia, adjacentes, blocos: [posicaoBloco(a), posicaoBloco(b)] }, { status });
const agendaDoDia = dia => get('/agenda?data=' + dia);

test('UX AG-01: troca adjacentes de mesma duração e mantém conteúdo e ordem ao consultar', async () => {
  const dia = '2031-01-01';
  const a = await criarBloco(dia, '08:00', '09:00');
  const b = await criarBloco(dia, '09:00', '10:00');
  const cliente = await criarCliente('Cliente Troca');
  const pet = await animal(cliente, 'Sol');
  await agendar(pet, a, { observacoes: 'Preservar dados' });
  const antes = await agendaDoDia(dia);
  const { dados } = await trocar(dia, antes[1], antes[0], true);
  const depois = await agendaDoDia(dia);
  assert.deepEqual(dados.map(bloco => bloco.id), [b.id, a.id]);
  assert.deepEqual(depois.map(({ id, inicio, fim }) => [id, inicio, fim]),
    [[b.id, a.inicio, a.fim], [a.id, b.inicio, b.fim]]);
  assert.deepEqual(depois[1].atendimentos, antes[0].atendimentos);
});

test('UX AG-02: mantém durações diferentes, folga e limites da janela', async () => {
  const dia = '2031-01-02';
  const a = await criarBloco(dia, '08:00', '09:00');
  const b = await criarBloco(dia, '09:20', '10:50');
  const { dados } = await trocar(dia, a, b, true);
  assert.deepEqual(dados.map(({ id, inicio, fim }) => [id, inicio, fim]), [
    [b.id, a.inicio, new Date(tempo(dia, '09:30')).toISOString()],
    [a.id, new Date(tempo(dia, '09:50')).toISOString(), b.fim]
  ]);
});

test('UX AG-03: troca não adjacentes e mantém o bloco intermediário', async () => {
  const dia = '2031-01-03';
  const a = await criarBloco(dia, '08:00', '09:00');
  const meio = await criarBloco(dia, '09:00', '10:00');
  const b = await criarBloco(dia, '10:00', '11:00');
  await trocar(dia, a, b, false);
  const depois = await agendaDoDia(dia);
  assert.deepEqual(depois.map(bloco => bloco.id), [b.id, meio.id, a.id]);
  assert.deepEqual(posicaoBloco(depois[1]), posicaoBloco(meio));
});

test('UX AG-04: rejeita conflito de terceiro bloco e mantém os horários', async () => {
  const dia = '2031-01-04';
  const a = await criarBloco(dia, '08:00', '09:30');
  await criarBloco(dia, '09:30', '10:00');
  const b = await criarBloco(dia, '10:00', '10:30');
  await criarBloco(dia, '10:30', '11:30');
  const antes = await agendaDoDia(dia);
  const { erro } = await trocar(dia, a, b, false, 409);
  assert.equal(erro.codigo, 'TROCA_SEM_ESPACO');
  assert.deepEqual(await agendaDoDia(dia), antes);
});

test('UX AG-08: protege atendimento entregue e exige o status visto no app', async () => {
  const dia = '2031-01-05';
  const a = await criarBloco(dia, '08:00', '09:00');
  const b = await criarBloco(dia, '09:00', '10:00');
  const cliente = await criarCliente('Cliente Protegido');
  const pet = await animal(cliente, 'Nina');
  const atendimento = await agendar(pet, a);
  const antes = await agendaDoDia(dia);
  await receber(atendimento);
  const recebidos = await agendaDoDia(dia);
  assert.equal((await trocar(dia, antes[0], b, true, 409)).erro.codigo, 'AGENDA_ATUALIZADA');
  assert.deepEqual(await agendaDoDia(dia), recebidos);
  await entregar(atendimento, '75.00');
  const entregues = await agendaDoDia(dia);
  assert.equal((await trocar(dia, antes[0], b, true, 409)).erro.codigo, 'BLOCO_PROTEGIDO');
  assert.deepEqual(await agendaDoDia(dia), entregues);
});

test('UX AG-09: duas trocas simultâneas com a mesma prévia só aplicam uma vez', async () => {
  const dia = '2031-01-06';
  const a = await criarBloco(dia, '08:00', '09:00');
  const b = await criarBloco(dia, '09:00', '10:00');
  const resultados = await Promise.all([trocar(dia, a, b, true, null), trocar(dia, a, b, true, null)]);
  assert.deepEqual(resultados.map(retorno => retorno.status).sort(), [200, 409]);
  assert.equal(resultados.find(retorno => retorno.erro).erro.codigo, 'AGENDA_ATUALIZADA');
  assert.deepEqual((await agendaDoDia(dia)).map(bloco => bloco.id), [b.id, a.id]);
});

test('UX AG-09: mudança de adjacência invalida a prévia', async () => {
  const dia = '2031-01-07';
  const a = await criarBloco(dia, '08:00', '09:00');
  const b = await criarBloco(dia, '10:00', '11:00');
  await criarBloco(dia, '09:00', '10:00');
  const antes = await agendaDoDia(dia);
  assert.equal((await trocar(dia, a, b, true, 409)).erro.codigo, 'AGENDA_ATUALIZADA');
  assert.deepEqual(await agendaDoDia(dia), antes);
});

test('UX AG-10: falha na segunda atualização reverte a primeira no MySQL', async t => {
  const dia = '2031-01-08';
  const a = await criarBloco(dia, '08:00', '09:00');
  const b = await criarBloco(dia, '09:00', '10:00');
  const antes = await agendaDoDia(dia);
  const transacao = db.$transaction;
  t.after(() => { db.$transaction = transacao; });
  let primeiraAtualizacao;
  db.$transaction = (executar, opcoes) => transacao.call(db, async tx => {
    const consultas = Object.create(tx.blocoHorario);
    Object.defineProperty(consultas, 'update', {
      value: async consulta => {
        if (consulta.where.id === a.id) throw new Error('Falha injetada na segunda atualização');
        primeiraAtualizacao = await tx.blocoHorario.update(consulta);
        return primeiraAtualizacao;
      }
    });
    const transacional = Object.create(tx);
    Object.defineProperty(transacional, 'blocoHorario', { value: consultas });
    return executar(transacional);
  }, opcoes);
  assert.equal((await trocar(dia, a, b, true, 500)).erro.codigo, 'ERRO_INTERNO');
  assert.equal(primeiraAtualizacao?.id, b.id);
  assert.equal(primeiraAtualizacao?.inicio.toISOString(), a.inicio);
  assert.deepEqual(await agendaDoDia(dia), antes);
});

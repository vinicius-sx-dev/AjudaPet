import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { criarApp } from '../src/app.js';
import { db } from '../src/db.js';
import { diaLocal, hoje } from '../src/validacao.js';

if (!/^\/[a-z][a-z0-9_]*_test$/.test(new URL(process.env.DATABASE_URL).pathname)) {
  throw new Error('Use exclusivamente um banco de teste.');
}
const logs = { info() {}, error(item) { console.error(item); } };
let servidor;
let url;
let token;
let servicos;

async function chamar(rota, { metodo = 'GET', dados, status = 200, chave = randomUUID(), auth = token } = {}) {
  const resposta = await fetch(url + rota, {
    method: metodo,
    headers: { ...(auth && { Authorization: 'Bearer ' + auth }), 'Content-Type': 'application/json', 'Idempotency-Key': chave },
    body: dados === undefined ? undefined : JSON.stringify(dados)
  });
  const corpo = resposta.status === 204 ? {} : await resposta.json();
  assert.equal(resposta.status, status, JSON.stringify(corpo));
  return corpo.dados ?? corpo.erro;
}
const post = (rota, dados, status = 201) => chamar(rota, { metodo: 'POST', dados, status });
const patch = (rota, dados) => chamar(rota, { metodo: 'PATCH', dados });
const dadosVisita = animalId => ({
  animalId, servicoIds: servicos, valorPrevisto: '100.00', modalidadeRetirada: 'PETSHOP', modalidadeDevolucao: 'PROPRIETARIO'
});
const dataFutura = dias => diaLocal(hoje()).plus({ days: dias }).toISODate();
const janela = (data, inicio, fim) => ({ inicio: data + 'T' + inicio + ':00-03:00', fim: data + 'T' + fim + ':00-03:00' });

async function pet(nome) {
  const cliente = await post('/clientes', { nome: 'Tutor ' + nome, telefone: '+5541900000000', endereco: 'Fixture' });
  const animal = await post('/clientes/' + cliente.id + '/animais', { nome, porte: 'Médio' });
  return { cliente, animal };
}

before(async () => {
  servidor = criarApp({ segredo: process.env.JWT_SECRET, log: logs }).listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  url = 'http://127.0.0.1:' + servidor.address().port;
  token = (await post('/auth/login', { login: process.env.ADMIN_LOGIN, senha: process.env.ADMIN_PASSWORD }, 200)).token;
  servicos = (await chamar('/servicos')).filter(s => s.ativo).slice(0, 2).map(s => s.id).sort((a, b) => a - b);
});
after(async () => {
  await new Promise(resolve => servidor.close(resolve));
  await db.$disconnect();
});

test('SEC-01 rotas de gestão e séries exigem sessão e validam entradas', async () => {
  for (const rota of ['/clientes/ranking', '/clientes/1/score', '/gestao/balanco-semanal', '/gestao/fechamentos',
    '/gestao/fechamentos/2024-01-03/previa', '/recorrencias', '/recorrencias/1', '/recorrencias/conflitos']) {
    await chamar(rota, { auth: null, status: 401 });
  }
  await chamar('/clientes/ranking?limite=101', { status: 422 });
  await chamar('/gestao/fechamentos/2024-02-30/previa', { status: 422 });
  await post('/recorrencias/sincronizar', { data: dataFutura(366) }, 422);
  await post('/gestao/fechamentos/' + hoje(), { hash: 'a'.repeat(64), confirmar: false }, 422);
});

test('FEC-02/03/04 hash, retry e revisão persistem sob lock sem mudar agenda', async () => {
  const data = '2024-02-10';
  const rota = '/gestao/fechamentos/' + data;
  const previa = await chamar(rota + '/previa');
  assert.equal(previa.ultimo, null);
  assert.equal(previa.retroativo, true);
  assert.equal((await chamar(rota)).total, 0);
  const dados = { hash: previa.hash, confirmar: true };
  const chave = randomUUID();
  const confirmacoes = await Promise.all(Array.from({ length: 8 }, (_, i) =>
    chamar(rota, { metodo: 'POST', dados, chave: i === 0 ? chave : randomUUID() })));
  assert.equal(new Set(confirmacoes.map(c => c.id)).size, 1);
  assert.equal((await chamar(rota, { metodo: 'POST', dados, chave })).id, confirmacoes[0].id);
  await chamar(rota, { metodo: 'POST', chave, dados: { ...dados, hash: 'e'.repeat(64) }, status: 409 });
  const { animal } = await pet('Fechamento histórico');
  const criado = new Date(data + 'T09:00:00-03:00');
  await db.atendimento.create({ data: {
    animal: { connect: { id: animal.id } }, bloco: { create: { ...Object.fromEntries(Object.entries(janela(data, '09:00', '10:00')).map(([k, v]) => [k, new Date(v)])), createdAt: criado } },
    valorPrevisto: 60, modalidadeRetirada: 'PETSHOP', modalidadeDevolucao: 'PETSHOP',
    recebidoEm: criado, statusOperacional: 'RECEBIDO', createdAt: criado
  } });
  const atual = await chamar(rota + '/previa');
  assert.equal(atual.desatualizado, true);
  assert.equal(atual.resumo.pendentes.length, 1);
  await post(rota, dados, 409);
  const segundo = await post(rota, { hash: atual.hash, confirmar: true }, 200);
  assert.equal(segundo.revisao, 2);
  assert.equal((await chamar(rota)).itens[1].resumo.pendentes.length, 0);
  assert.equal((await chamar('/operacional?data=' + data))[0].statusOperacional, 'RECEBIDO');
  await chamar('/gestao/fechamentos/' + dataFutura(1) + '/previa', { status: 422 });
});

test('REP-01/02/03/05/06/07 saldo as-of, entregas atravessando dias e caixa com FIFO e correção', async () => {
  const { animal, cliente } = await pet('Relatório histórico');
  const em = data => new Date(data + 'T12:00:00-03:00');
  const dataA = '2024-03-04';
  const dataB = '2024-03-11';
  const anterior = '2024-03-03';
  async function entrega(dia, diaBloco, valor) {
    const visita = await db.atendimento.create({ data: {
      animal: { connect: { id: animal.id } }, bloco: { create: { inicio: em(diaBloco), fim: new Date(+em(diaBloco) + 3600000), createdAt: em(diaBloco) } },
      valorPrevisto: 150, valorFinal: valor, recebidoEm: em(diaBloco), entregueEm: em(dia), createdAt: em(diaBloco),
      modalidadeRetirada: 'PETSHOP', modalidadeDevolucao: 'PROPRIETARIO', statusOperacional: 'ENTREGUE',
      servicos: { create: servicos.map(servicoId => ({ servicoId, nomeServicoSnapshot: 'Serviço original' })) },
      divida: { create: { valorOriginal: valor, valorAtual: valor, createdAt: em(dia) } }
    }, include: { divida: true } });
    return visita.divida.id;
  }
  const antiga = await entrega(anterior, '2024-03-02', 80);
  const nova = await entrega(dataA, anterior, 100);
  const inicial = await db.movimentacao.create({ data: {
    clienteId: cliente.id, tipo: 'PAGAMENTO', valor: 120, createdAt: em(dataA), estornadaEm: em(dataB),
    abatimentos: { create: [{ dividaId: antiga, valor: 80 }, { dividaId: nova, valor: 40 }]
      .map(a => ({ ...a, createdAt: em(dataA) })) }
  } });
  await db.movimentacao.create({ data: {
    clienteId: cliente.id, tipo: 'PAGAMENTO', valor: 100, createdAt: em(dataB), referenciaOriginalId: inicial.id,
    abatimentos: { create: [{ dividaId: antiga, valor: 80 }, { dividaId: nova, valor: 20 }]
      .map(a => ({ ...a, createdAt: em(dataB) })) }
  } });
  const a = await chamar('/gestao/balanco-semanal?data=2024-03-06');
  const b = await chamar('/gestao/balanco-semanal?data=' + dataB);
  assert.equal(a.inicio, dataA);
  assert.equal(a.resumo.faturado, '100.00');
  assert.equal(a.resumo.entregas, 1);
  assert.equal(a.resumo.pets, 1);
  assert.equal(a.resumo.clientes, 1);
  assert.equal(a.resumo.servicos.length, 2);
  assert.equal(a.resumo.caixa.liquido, '120.00');
  assert.equal(a.resumo.pagamentosNovosAntigos, '80.00');
  assert.deepEqual(a.resumo.coorte, { pagamentos: '40.00', compensacoes: '0.00', saldo: '60.00' });
  assert.equal(b.resumo.caixa.bruto, '0.00');
  assert.equal(b.resumo.caixa.liquido, '-20.00');
  assert.equal(b.resumo.contas.saldoGeral, '80.00');
  assert.equal((await chamar('/clientes/' + cliente.id + '/financeiro')).saldo, '80.00');
});

test('REC-02 a REC-07 recorrências reais, concorrência, conflitos, edição, pausa e entrega com dívida', async () => {
  const { animal, cliente } = await pet('Mel recorrente');
  const data = dataFutura(1);
  const data2 = dataFutura(2);
  const data3 = dataFutura(3);
  const bloco = await post('/agenda/blocos', janela(data, '13:15', '14:15'));
  const existente = await post('/atendimentos', { ...dadosVisita(animal.id), blocoHorarioId: bloco.id });
  await post('/agenda/blocos', janela(data2, '13:30', '14:30'));
  const regra = { ...dadosVisita(animal.id), diasSemana: [1, 2, 3, 4, 5, 6, 7],
    horaInicio: '13:15', horaFim: '14:15', inicioLocal: data, fimLocal: data3 };
  const previa = await post('/recorrencias/previa', { regra }, 200);
  assert.deepEqual(previa.ocorrencias.filter(o => o.conflito).map(o => o.data), [data, data2]);
  const p = { regra, confirmar: true, hash: previa.hash };
  const chave = randomUUID();
  const criar = () => chamar('/recorrencias', { metodo: 'POST', dados: p, status: 201, chave });
  const [a, b] = await Promise.all([criar(), criar()]);
  assert.equal(a.id, b.id);
  const rota = '/recorrencias/' + a.id;
  const item = data => db.ocorrenciaRecorrencia.findUnique({
    where: { recorrenciaId_dataOriginal: { recorrenciaId: a.id, dataOriginal: data } }
  });
  await post(rota + '/ocorrencias/resolver', { dataOriginal: data, acao: 'associar', atendimentoId: existente.id }, 200);
  await post(rota + '/ocorrencias/resolver', { dataOriginal: data2, acao: 'pular' }, 200);
  const visita = (await item(data3)).atendimentoId;
  await chamar('/atendimentos/' + visita, { metodo: 'DELETE', status: 204 });
  await Promise.all(Array.from({ length: 6 }, () => post('/recorrencias/sincronizar', { data: data3 }, 200)));
  assert.equal((await item(data3)).estado, 'IGNORADA');
  assert.equal((await item(data2)).estado, 'IGNORADA');
  const agendada = (await chamar('/agenda?data=' + data)).find(b => b.id === bloco.id).atendimentos[0];
  assert.equal(agendada.ocorrencia.recorrenciaId, a.id);
  await patch('/atendimentos/' + existente.id + '/status', { status: 'RECEBIDO' });
  await post('/atendimentos/' + existente.id + '/finalizar', { valorFinal: '100.00', pagamentoRecebido: '100.00' }, 200);
  assert.equal((await chamar('/clientes/' + cliente.id + '/financeiro')).dividas.length, 1);
  const score = await chamar('/clientes/' + cliente.id + '/score');
  assert.equal(score.score, 22);
  const lista = await chamar('/clientes/ranking?busca=Mel%20recorrente&limite=1');
  assert.equal(lista.itens[0].posicao, score.posicao);
  const editar = { ...regra, horaInicio: '15:05', horaFim: '16:05', fimLocal: dataFutura(4) };
  const preview = await post('/recorrencias/previa', { regra: editar, serieId: a.id }, 200);
  const revisao = await patch(rota, { regra: editar, hash: preview.hash, confirmar: true, versao: a.versao });
  assert.equal(revisao.ocorrencias.find(o => o.dataOriginal === data).atendimentoId, existente.id);
  assert.equal(revisao.ocorrencias.find(o => o.dataOriginal === data2).estado, 'IGNORADA');
  assert.equal((await item(dataFutura(4))).estado, 'GERADA');
  const pausar = await post(rota + '/pausar', { versao: revisao.versao, removerFuturos: true, confirmar: true }, 200);
  assert.equal((await item(dataFutura(4))).atendimentoId, null);
  const retomar = await post(rota + '/retomar', { versao: pausar.versao, removerFuturos: false, confirmar: true }, 200);
  assert.equal((await item(dataFutura(4))).estado, 'GERADA');
  await post(rota + '/encerrar', { versao: retomar.versao, removerFuturos: true, confirmar: true }, 200);
  assert.equal((await item(data)).atendimentoId, existente.id);
});

test('FIN/NT V2 detecta dívida vencida, persiste alerta único e encerra o caso após pagamento', async () => {
  const { processarInadimplencia } = await import('../src/inadimplencia.js');
  const { cliente, animal } = await pet('V2 ' + randomUUID());
  const visita = await post('/atendimentos', { ...dadosVisita(animal.id), statusInicial: 'RECEBIDO',
    intervalo: janela(dataFutura(130), '09:00', '10:00') });
  const final = await post('/atendimentos/' + visita.id + '/finalizar', { valorFinal: '100.00' }, 200);
  assert.ok(final.divida.vencimento);
  await db.divida.update({ where: { id: final.divida.id }, data: { vencimento: new Date('2024-01-31T00:00:00Z') } });
  const agora = new Date(Date.now() + 2000);
  await Promise.all([processarInadimplencia(agora), processarInadimplencia(agora)]);
  const where = { dividaId: final.divida.id };
  const alertas = await db.alertaInadimplencia.findMany({ where });
  assert.equal(alertas.length, 1);
  await chamar('/notificacoes', { auth: null, status: 401 });
  const relat = await chamar('/gestao/inadimplencia/clientes/' + cliente.id);
  assert.equal(relat.itens[0].dividas[0].situacao, 'INADIMPLENTE');
  assert.equal(relat.resumo.inadimplente.saldo, '100.00');
  await chamar('/notificacoes/' + alertas[0].id + '/lida', { metodo: 'PATCH' });
  const lida = await db.alertaInadimplencia.findUnique({ where: { id: alertas[0].id } });
  assert.ok(lida.lidaEm);
  assert.equal(lida.resolvidaEm, null);
  await post('/clientes/' + cliente.id + '/pagamentos', { valor: '40.00' });
  assert.equal((await chamar('/gestao/inadimplencia/clientes/' + cliente.id)).itens[0].saldo, '60.00');
  await post('/clientes/' + cliente.id + '/pagamentos', { valor: '60.00' });
  await processarInadimplencia(new Date(Date.now() + 3000));
  assert.equal(await db.alertaInadimplencia.count({ where: { ...where, resolvidaEm: null } }), 0);
});

test('NT V2 outbox deduplica digest, registra ticket e desativa token inválido com provedor simulado', async () => {
  const { mutacao } = await import('../src/db.js');
  const { registrarDispositivo, agendarDigest, entregarDigest } = await import('../src/push.js');
  const { dataCivil, inicioCivil } = await import('../src/vencimento.js');
  const base = inicioCivil(dataCivil(new Date())).plus({ hours: 10 }).toJSDate();
  const { cliente, animal } = await pet('Push ' + randomUUID());
  const visita = await post('/atendimentos', { ...dadosVisita(animal.id), statusInicial: 'RECEBIDO',
    intervalo: janela(dataFutura(131), '09:00', '10:00') });
  const final = await post('/atendimentos/' + visita.id + '/finalizar', { valorFinal: '100.00' }, 200);
  await db.alertaInadimplencia.create({ data: { dividaId: final.divida.id, episodio: 0, marco: 7, createdAt: base } });
  const dispositivo = await mutacao(tx => registrarDispositivo(tx, null, {
    instalacao: randomUUID(), token: 'ExponentPushToken[fixture]', plataforma: 'android'
  }));
  await Promise.all([mutacao(tx => agendarDigest(tx, base)), mutacao(tx => agendarDigest(tx, base))]);
  assert.equal(await db.envioInadimplencia.count({ where: { dispositivoId: dispositivo.id } }), 1);
  const chamadas = [];
  await entregarDigest(base, async (url, opcoes) => {
    chamadas.push(url);
    const dados = JSON.parse(opcoes.body);
    assert.equal(dados.body, 'Há pagamentos em atraso para revisar.');
    assert.equal(dados.body.includes(cliente.nome), false);
    return Response.json({ data: { status: 'ok', id: 'ticket-fixture' } });
  });
  await entregarDigest(new Date(+base + 20 * 60000), async (url, opcoes) => {
    chamadas.push(url);
    assert.deepEqual(JSON.parse(opcoes.body), { ids: ['ticket-fixture'] });
    return Response.json({ data: { 'ticket-fixture': { status: 'error', details: { error: 'DeviceNotRegistered' } } } });
  });
  assert.equal(chamadas.length, 2);
  assert.equal((await db.dispositivoPush.findUnique({ where: { id: dispositivo.id } })).ativo, false);
});

test('FN-02 RepeatableRead conserva o saldo quando um pagamento é confirmado entre lotes', async () => {
  const { relatorio } = await import('../src/inadimplencia.js');
  const { snapshot } = await import('../src/db.js');
  const { cliente, animal } = await pet('Snapshot ' + randomUUID());
  const outrosPets = Array.from({ length: 75 }, (_, i) => ({ clienteId: cliente.id, nome: 'Pet ' + i, porte: 'Médio' }));
  await db.animal.createMany({ data: outrosPets });
  const bloco = await db.blocoHorario.create({ data: { inicio: new Date('2020-01-01'), fim: new Date('2020-01-02') } });
  const animais = await db.animal.findMany({ where: { clienteId: cliente.id, id: { not: animal.id } }, select: { id: true } });
  const fatos = { blocoHorarioId: bloco.id, statusOperacional: 'ENTREGUE',
    modalidadeRetirada: 'PETSHOP', modalidadeDevolucao: 'PROPRIETARIO', entregueEm: new Date('2020-01-01T16:00:00Z') };
  await db.atendimento.createMany({ data: animais.map(item => ({ ...fatos, animalId: item.id, valorFinal: '1.00', valorPrevisto: '1.00' })) });
  const visitas = await db.atendimento.findMany({ where: { blocoHorarioId: bloco.id }, select: { id: true } });
  await db.divida.createMany({ data: visitas.map(item => ({ atendimentoId: item.id, valorOriginal: '1.00', valorAtual: '1.00',
    createdAt: new Date('2020-01-02') })) });
  const alvo = await db.atendimento.create({ data: { ...fatos, animalId: animal.id, valorFinal: '100.00', valorPrevisto: '100.00' } });
  const divida = await db.divida.create({ data: { atendimentoId: alvo.id, valorOriginal: '100.00', valorAtual: '100.00',
    createdAt: new Date('2020-01-01T18:00:00Z') } });
  const corte = new Date(Date.now() + 60000);
  let lotes = 0;
  const antes = await snapshot(tx => relatorio({
    divida: { findMany: async opcoes => {
      const lote = await tx.divida.findMany(opcoes);
      if (++lotes === 1) {
        assert.equal(lote.length, 75);
        const pagamento = await post('/clientes/' + cliente.id + '/pagamentos', { valor: '40.01' });
        assert.equal(pagamento.abatimentos[0].dividaId, divida.id);
      }
      return lote;
    } }
  }, { clienteId: cliente.id }, corte));
  assert.equal(lotes, 3);
  assert.equal(antes.resumo.receber.saldo.toFixed(2), '175.00');
  assert.equal(antes.itens[0].dividas.at(-1).saldo.toFixed(2), '100.00');
  const depois = await snapshot(tx => relatorio(tx, { clienteId: cliente.id }, corte));
  assert.equal(depois.resumo.receber.saldo.toFixed(2), '134.99');
  assert.equal(depois.itens[0].dividas.at(-1).saldo.toFixed(2), '59.99');
});

test('FN-01 histórico cursor inclui empate de data e ignora inserção à frente da página', async () => {
  const versaoPolitica = 'fixture-paginacao';
  const dados = Array.from({ length: 41 }, (_, i) => ({
    dataLocal: new Date(Date.UTC(2020, 0, i + 1)), versaoPolitica, corte: new Date(Date.UTC(2020, 0, i + 1, 12)),
    resumo: {}
  }));
  dados.push({ ...dados.at(-1), versaoPolitica: 'outra-versao' });
  await db.relatorioInadimplencia.createMany({ data: dados });
  try {
    const url = '/gestao/inadimplencia/relatorios?formato=cursor&limite=20';
    await chamar(url, { status: 401, auth: null });
    await chamar(url + '&antes=errado&versao=v1', { status: 422 });
    let pagina = await chamar(url);
    const recebidos = [];
    const primeiro = pagina.itens[0];
    const novaData = new Date(+new Date(primeiro.dataLocal) + 86400000);
    await db.relatorioInadimplencia.create({ data: { ...dados[0], dataLocal: novaData } });
    while (true) {
      recebidos.push(...pagina.itens.map(item => item.dataLocal + item.versaoPolitica));
      if (!pagina.proximo) break;
      pagina = await chamar(url + '&antes=' + pagina.proximo.data + '&versao=' + pagina.proximo.versao);
    }
    assert.equal(new Set(recebidos).size, recebidos.length);
    assert.equal(recebidos.filter(item => item.endsWith(versaoPolitica)).length, 41);
    assert.ok(recebidos.some(item => item.endsWith('outra-versao')));
  } finally {
    await db.relatorioInadimplencia.deleteMany({ where: { versaoPolitica: { in: [versaoPolitica, 'outra-versao'] } } });
  }
});

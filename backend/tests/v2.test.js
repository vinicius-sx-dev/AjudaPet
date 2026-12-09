import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Decimal } from '../src/indicadoresFinanceiros.js';
import { classificarDivida, vencimentoDe } from '../src/vencimento.js';
import { metricasDivida } from '../src/score.js';
import { calcularRota } from '../src/rotas.js';
import { naArea } from '../src/petshop.js';

test('FIN01/02 mês civil, fevereiro bissexto, virada do ano e corte inclusivo no fuso do petshop', () => {
  for (const [entrega, vencimento] of [['2026-12-05', '2027-01-05'], ['2027-01-31', '2027-02-28'],
    ['2028-01-31', '2028-02-29'], ['2026-11-30', '2026-12-30']]) {
    assert.equal(vencimentoDe(new Date(entrega + 'T21:00:00Z')), vencimento);
  }
  const saldo = new Decimal('99.01');
  for (const [corte, dias, situacao] of [
    ['2027-01-06T02:59:59Z', 0, 'A_VENCER'], ['2027-01-06T03:00:00Z', 1, 'VENCIDO'],
    ['2027-01-11T23:55:00Z', 6, 'VENCIDO'], ['2027-01-12T03:00:00Z', 7, 'INADIMPLENTE']
  ]) assert.deepEqual(classificarDivida('2027-01-05', saldo, new Date(corte)), { dias, situacao });
  assert.equal(classificarDivida('2027-01-05', new Decimal(0), new Date('2027-01-12T03:00:00Z')).situacao, 'QUITADO');
});

test('FIN05 v2 espera vencer e mantém a fórmula histórica reproduzível', () => {
  const divida = { valorOriginal: new Decimal(100), atendimento: { entregueEm: new Date('2026-12-05T20:00:00Z') },
    ajustes: [], abatimentos: [] };
  const prazo = new Date('2027-01-05T21:00:00Z');
  assert.equal(metricasDivida(divida, prazo, 'v2').penalidade.toNumber(), 0);
  assert.equal(metricasDivida(divida, prazo, 'v1').atraso, true);
  assert.equal(metricasDivida(divida, new Date('2027-01-06T12:00:00Z'), 'v2').penalidade.toNumber(), 1);
});

test('GEO02/05 município distante e latitude forçada são barrados antes de calcular', async () => {
  const local = { pais: 'BR', uf: 'PR', municipio: 'Cidade Fictícia', lat: -24.5, lng: -51.6, placeId: 'base' };
  const endereco = { municipio: 'Cidade Ficticia', uf: 'PR', municipiosVizinhos: [], raioKm: 30 };
  const longe = { ...local, lat: 10, lng: -21 };
  assert.equal(naArea(longe, local, endereco), false);
  const vizinho = { ...local, municipio: 'Vizinha', lat: -24.49 };
  assert.equal(naArea(vizinho, local, endereco), false);
  assert.equal(naArea(vizinho, local, { ...endereco, municipiosVizinhos: ['Vizinha'] }), true);
  const provider = { configurado: true, base: 'base',
    geocodificar: async texto => texto === 'base' ? local : { ...vizinho, placeId: 'outra-cidade' },
    geocodificarCoordenadas: async () => longe, rota: () => assert.fail('Não deveria chamar Compute Routes') };
  const buscar = async () => [{ id: 1, nome: 'Fixture', endereco: 'casa', itens: [{ id: 5 }] }];
  const retorno = await calcularRota({ tipo: 'entrega', origem: { lat: 10, lng: -21 }, clientes: [{ id: 1 }] },
    provider, buscar, { endereco, placeId: 'base' }, true);
  assert.equal(retorno.indisponiveis.length, 1);
  assert.ok(retorno.origemErro);
});

test('RT01 plano integrado evita Static Maps e preserva uma chamada de otimização', async () => {
  const base = { pais: 'BR', uf: 'PR', municipio: 'Fixture', lat: -24.5, lng: -51.6, placeId: 'base' };
  let chamadas = 0;
  const google = { configurado: true, base: 'base', geocodificar: async texto => ({ ...base, placeId: texto }),
    rota: async (_, __, paradas) => {
      chamadas++;
      assert.deepEqual(paradas.map(item => item.placeId), ['casa1', 'casa2']);
      return { ordem: [1, 0], metros: 100, segundos: 50, linha: 'fixture' };
    },
    mapa: () => assert.fail('Não deveria chamar Static Maps') };
  const resultado = await calcularRota({ tipo: 'entrega', clientes: [{ id: 1 }, { id: 2 }] }, google,
    async () => [1, 2].map(id => ({ id, endereco: 'casa' + id, itens: [{ id }] })),
    { placeId: 'base', endereco: { municipio: 'Fixture', uf: 'PR', raioKm: 30, municipiosVizinhos: [] } }, true);
  assert.equal(chamadas, 1);
  assert.deepEqual(resultado.paradas.map(item => item.id), [2, 1]);
  assert.equal(resultado.destino.placeId, 'base');
  assert.equal(resultado.mapa, undefined);
});

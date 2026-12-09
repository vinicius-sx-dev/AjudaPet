const { test } = require('node:test');
const assert = require('node:assert/strict');
const { assinatura, chegadaCorreta, segmentosGoogle, filaSerial, marcadoresRota } = require('../src/destinos.cjs');

const casas = Array.from({ length: 12 }, (_, i) => ({
  id: i + 1, ordem: i + 1, nome: 'Tutor ' + i,
  ponto: { placeId: 'place-' + i }, endereco: 'Rua A, ' + (i + 1), itens: [{ especie: 'GATO' }]
}));
const base = { id: null, nome: 'Petshop', ponto: { placeId: 'base' }, endereco: 'Rua B, 1' };

test('R08 segmentos preservam as 12 casas e o retorno, com Place ID sem coordenadas', () => {
  for (const limite of [0, 3, 9]) {
    const partes = segmentosGoogle([...casas, base], limite);
    assert.deepEqual(partes.flatMap(item => item.destinos), [...casas, base]);
    for (const parte of partes) {
      assert.ok(parte.destinos.length <= limite + 1);
      assert.ok(!parte.url.includes('undefined'));
      assert.ok(new URL(parte.url).searchParams.has('destination_place_id'));
    }
  }
  const grandes = casas.map(casa => ({ ...casa, endereco: 'Endereço '.repeat(35) }));
  assert.ok(segmentosGoogle(grandes, 9).every(parte => parte.url.length <= 2048));
  assert.throws(() => segmentosGoogle([{ ...base, endereco: undefined }]));
});

test('R01/R02 identidade da fila independe de renderização e chegada exige waypoint e fase', () => {
  assert.equal(assinatura(casas), assinatura(casas.map(casa => ({ ...casa, nome: 'Atualizado' }))));
  assert.notEqual(assinatura(casas), assinatura(casas.slice(1)));
  assert.equal(chegadaCorreta(casas[0], { waypoint: casas[1].ponto }), false);
  assert.equal(chegadaCorreta(casas[0], { waypoint: casas[0].ponto }), true);
  assert.equal(chegadaCorreta(base, { isFinalDestination: true, waypoint: casas[0].ponto }), false);
  assert.equal(chegadaCorreta(base, { isFinalDestination: true, waypoint: base.ponto }), true);
});

test('R02 fila serial não sobrepõe operação nativa e continua após erro', async () => {
  const fila = filaSerial();
  const passos = [];
  let destravar;
  const trava = new Promise(resolve => { destravar = resolve; });
  const primeiro = fila(async () => {
    passos.push(1);
    await trava;
    passos.push(2);
    throw Error('erro simulado');
  });
  const segundo = fila(() => passos.push(3));
  await Promise.resolve();
  assert.deepEqual(passos, [1]);
  destravar();
  await assert.rejects(primeiro);
  await segundo;
  assert.deepEqual(passos, [1, 2, 3]);
});

test('R11 marcadores têm identidade estável e usam apenas posições conhecidas', () => {
  const posicoes = { 1: { lat: -24, lng: -51 }, base: { lat: -24.1, lng: -51.2 } };
  const markers = marcadoresRota(7, [...casas, base], posicoes);
  assert.deepEqual(markers.map(item => [item.id, item.imgPath]), [
    ['7:1', 'ajudapet_gato1.png'], ['7:base', 'ajudapet_base.png']
  ]);
  assert.deepEqual(marcadoresRota(7, [...casas.slice(1), base], posicoes), markers.slice(1));
});

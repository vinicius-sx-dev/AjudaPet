import test from 'node:test';
import assert from 'node:assert/strict';
import { criarGoogleMaps } from '../src/googleMaps.ts';
import { calcularRota, calcularSchema, enquadrar } from '../src/rotas.ts';

const linha = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';
const ponto = { lat: -24.5, lng: -51.65 };
function casa(id, endereco, especie) {
  return { id, nome: 'Tutor ' + id, endereco, itens: [{ id: id + 10, nome: 'Pet ' + id, especie }] };
}

test('geocodificação identifica resultado parcial e ambíguo como endereço indisponível', async () => {
  const preciso = {
    address_components: [{ types: ['street_number'] }], place_id: 'lugar',
    geometry: { location_type: 'ROOFTOP', location: ponto }, formatted_address: 'Travessa X, 10'
  };
  let results = [{ ...preciso, partial_match: true }];
  const reservas = [];
  const maps = criarGoogleMaps({
    env: { GOOGLE_MAPS_API_KEY: 'fixture' }, reservar: async (...args) => reservas.push(args),
    requisitar: async url => {
      assert.equal(url.hostname, 'maps.googleapis.com');
      assert.equal(url.searchParams.get('components'), 'country:BR');
      return Response.json({ status: 'OK', results });
    }
  });
  assert.equal(await maps.geocodificar('Travessa X, 10'), null);
  results = [preciso, { ...preciso, place_id: 'outro' }];
  assert.equal(await maps.geocodificar('Travessa X, 10'), null);
  results = [preciso];
  assert.deepEqual(await maps.geocodificar('Travessa X, 10'), { ...ponto, placeId: 'lugar', endereco: 'Travessa X, 10' });
  assert.deepEqual(reservas, Array(3).fill(['geocoding', 8000]));
});

test('calcular não ignora casa inválida e correção manual reaproveita o roteiro otimizado', async () => {
  const registros = [casa(1, 'Incompleto', 'GATO'), casa(2, 'Válido', 'CAO')];
  let chamadas = 0;
  const google = {
    configurado: true, base: '',
    geocodificar: async endereco => endereco === 'Válido' ? { lat: 38.5, lng: -120.2, placeId: 'válido' } : null,
    rota: async (origem, destino, paradas) => {
      chamadas += 1;
      assert.deepEqual(origem, destino);
      assert.equal(paradas.length, 2);
      return { linha, ordem: [1, 0], metros: 1000, segundos: 123 };
    },
    mapa: async () => 'imagem'
  };
  const pedido = { tipo: 'retirada', blocoId: 1, origem: { lat: 38.5, lng: -120.2 }, clientes: [{ id: 1 }, { id: 2 }] };
  const ruim = await calcularRota(pedido, google, async () => registros);
  assert.equal(ruim.indisponiveis[0].id, 1);
  assert.equal(chamadas, 0);
  const alternativa = { lat: 40.7, lng: -120.95 };
  const sucesso = await calcularRota({ ...pedido, clientes: [{ id: 1, endereco: alternativa }, { id: 2 }] }, google, async () => registros);
  assert.deepEqual(sucesso.paradas.map(p => [p.id, p.itens[0].especie]), [[2, 'CAO'], [1, 'GATO']]);
  assert.deepEqual(sucesso.paradas[1].ponto, alternativa);
  assert.equal(sucesso.mapa, 'imagem');
  assert.equal(chamadas, 1);
});

test('roteamento envia preferência de tráfego e aplica limite interno antes de chamar o Google', async () => {
  const maps = criarGoogleMaps({
    env: { GOOGLE_MAPS_API_KEY: 'fixture', GOOGLE_MAPS_LIMITE_ROUTES: '10000' },
    reservar: async (nome, limite) => assert.deepEqual([nome, limite], ['routes', 4000]),
    requisitar: async (url, opcoes) => {
      assert.equal(new URL(url).hostname, 'routes.googleapis.com');
      const corpo = JSON.parse(opcoes.body);
      assert.equal(corpo.routingPreference, 'TRAFFIC_AWARE');
      assert.equal(corpo.optimizeWaypointOrder, true);
      assert.deepEqual(corpo.intermediates, [{ placeId: 'pet' }]);
      assert.equal(opcoes.headers['X-Goog-Api-Key'], 'fixture');
      return Response.json({ routes: [{ duration: '210s', distanceMeters: 5000, polyline: { encodedPolyline: linha },
        optimizedIntermediateWaypointIndex: [0] }] });
    }
  });
  assert.deepEqual(await maps.rota(ponto, ponto, [{ placeId: 'pet' }]), { linha, ordem: [0], segundos: 210, metros: 5000 });
});

test('recusa IDs duplicados, retirada sem bloco e local fora da faixa do mapa', () => {
  assert.equal(calcularSchema.safeParse({ tipo: 'retirada', clientes: [{ id: 2 }] }).success, false);
  assert.equal(calcularSchema.safeParse({ tipo: 'entrega', clientes: [{ id: 2 }, { id: 2 }] }).success, false);
  assert.equal(calcularSchema.safeParse({ tipo: 'entrega', clientes: [{ id: 2, endereco: { lat: 87, lng: 0 } }] }).success, false);
  const quadro = enquadrar(linha, [{ lat: 38.5, lng: -120.2 }, { lat: 43.252, lng: -126.453 }]);
  assert.ok(quadro.pinos.every(({ x, y }) => x > 0 && x < 1 && y > 0 && y < 1));
});

test('recusa do Google registra o motivo no servidor sem expor a chave', async t => {
  const linhas = [];
  t.mock.method(console, 'error', (...args) => linhas.push(args.join(' ')));
  const respostas = [
    Response.json({ status: 'REQUEST_DENIED', error_message: 'This API is not activated for chave-secreta' }),
    Response.json({ error: { message: 'API key not valid', details: [{ reason: 'API_KEY_INVALID' }] } }, { status: 400 })
  ];
  const maps = criarGoogleMaps({ env: { GOOGLE_MAPS_API_KEY: 'chave-secreta' }, reservar: async () => {}, requisitar: async () => respostas.shift() });
  await assert.rejects(maps.geocodificar('Rua Fictícia, 1'), { codigo: 'MAPAS_NEGADO' });
  await assert.rejects(maps.rota({ placeId: 'a' }, { placeId: 'b' }, []), { codigo: 'MAPAS_NEGADO' });
  assert.match(linhas[0], /geocoding.*not activated/);
  assert.match(linhas[1], /routes.*API_KEY_INVALID/);
  assert.ok(!linhas.join().includes('chave-secreta'));
});

import { Erro } from './db.js';

const tetos = { geocoding: 8000, routes: 4000, static: 8000 };
export const erroMapas = (status, codigo, message) => new Erro(status, codigo, message);
const indisponivel = () => erroMapas(503, 'MAPAS_INDISPONIVEL', 'O Google Maps está indisponível. Tente novamente em instantes.');

export function criarGoogleMaps({ env = process.env, requisitar = fetch, reservar }) {
  const chave = env.GOOGLE_MAPS_API_KEY?.trim();
  async function chamar(servico, url, opcoes = {}) {
    if (!chave) throw erroMapas(503, 'MAPAS_SEM_CONFIGURACAO', 'O Google Maps ainda não foi configurado neste servidor.');
    const informado = env['GOOGLE_MAPS_LIMITE_' + servico.toUpperCase()];
    const valor = informado === undefined ? tetos[servico] : Number(informado);
    const limite = Number.isInteger(valor) && valor >= 0 ? Math.min(valor, tetos[servico]) : 0;
    await reservar(servico, limite);
    let resposta;
    const prazo = servico === 'routes' ? 10000 : 4500;
    try {
      resposta = await requisitar(url, { ...opcoes, signal: AbortSignal.timeout(prazo), redirect: 'error' });
    } catch (erro) {
      if (erro.name === 'TimeoutError') throw erroMapas(503, 'MAPAS_TIMEOUT', 'O Google demorou para responder. Tente novamente.');
      throw indisponivel();
    }
    if (resposta.status === 429) throw erroMapas(429, 'MAPAS_LIMITE', 'Limite do Google Maps atingido. Tente novamente mais tarde.');
    if ([401, 403].includes(resposta.status)) throw erroMapas(503, 'MAPAS_NEGADO', 'O Google recusou a solicitação. Confira faturamento e restrições da API.');
    if (!resposta.ok) throw indisponivel();
    return resposta;
  }
  const json = resposta => resposta.json().catch(() => { throw indisponivel(); });
  async function geocodificar(consulta, coordenadas) {
    const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    url.search = new URLSearchParams({ ...consulta, ...(!coordenadas && { components: 'country:BR', region: 'br' }), language: 'pt-BR', key: chave });
    const dados = await json(await chamar('geocoding', url));
    if (dados.status === 'ZERO_RESULTS') return null;
    if (['OVER_QUERY_LIMIT', 'OVER_DAILY_LIMIT'].includes(dados.status)) {
      throw erroMapas(429, 'MAPAS_LIMITE', 'Limite do Google Maps atingido. Tente novamente mais tarde.');
    }
    if (dados.status === 'REQUEST_DENIED') throw erroMapas(503, 'MAPAS_NEGADO', 'O Google recusou a solicitação. Confira faturamento e restrições da API.');
    if (dados.status !== 'OK' || !Array.isArray(dados.results)) throw indisponivel();
    const precisos = dados.results.filter(item => !item.partial_match &&
      ['ROOFTOP', 'RANGE_INTERPOLATED'].includes(item.geometry?.location_type) &&
      item.address_components?.some(c => c.types.includes('street_number')) &&
      item.place_id && Number.isFinite(item.geometry?.location?.lat) && Number.isFinite(item.geometry?.location?.lng));
    if (!coordenadas && precisos.length !== 1) return null;
    const item = coordenadas ? dados.results.find(item => item.address_components?.some(c =>
      c.types.includes('administrative_area_level_2') || c.types.includes('locality'))) : precisos[0];
    if (!item) return null;
    const componente = tipo => item.address_components?.find(c => c.types.includes(tipo))?.short_name;
    const detalhes = { pais: componente('country'), uf: componente('administrative_area_level_1'),
      municipio: componente('administrative_area_level_2') ?? componente('locality'),
      cep: componente('postal_code'), numero: componente('street_number') };
    return { ...(coordenadas ?? item.geometry.location), ...(!coordenadas && { placeId: item.place_id }),
      endereco: item.formatted_address, ...Object.fromEntries(Object.entries(detalhes).filter(([, valor]) => valor !== undefined)) };
  }
  return {
    configurado: Boolean(chave),
    base: env.GOOGLE_MAPS_BASE_ADDRESS?.trim() || '',
    async geocodificar(endereco) {
      return geocodificar({ address: endereco });
    },
    async geocodificarCoordenadas(ponto) {
      return geocodificar({ latlng: ponto.lat + ',' + ponto.lng }, ponto);
    },
    async rota(origem, destino, paradas, { validarTrechos = false } = {}) {
      const ponto = p => p.placeId ? { placeId: p.placeId } : { location: { latLng: { latitude: p.lat, longitude: p.lng } } };
      const resposta = await chamar('routes', 'https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST', headers: {
          'Content-Type': 'application/json', 'X-Goog-Api-Key': chave,
          'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.optimizedIntermediateWaypointIndex' +
            (validarTrechos ? ',routes.legs.distanceMeters,routes.legs.duration' : '')
        },
        body: JSON.stringify({ origin: ponto(origem), destination: ponto(destino), intermediates: paradas.map(ponto),
          travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE', optimizeWaypointOrder: true, polylineQuality: 'OVERVIEW' })
      });
      const rota = (await json(resposta)).routes?.[0];
      if (!rota?.polyline?.encodedPolyline) throw erroMapas(422, 'MAPAS_SEM_ROTA', 'O Google Maps não encontrou um trajeto de carro por essas paradas. Revise ou desmarque uma parada e recalcule.');
      if (validarTrechos && (rota.legs?.length !== paradas.length + 1 ||
          rota.legs.some(trecho => !Number.isFinite(trecho.distanceMeters) || !/^\d+(\.\d+)?s$/.test(trecho.duration)))) {
        throw erroMapas(422, 'MAPAS_TRECHOS_INVALIDOS', 'O Google retornou um trajeto incompleto. Revise as paradas.');
      }
      const ordem = rota.optimizedIntermediateWaypointIndex ?? (paradas.length === 1 ? [0] : []);
      if (ordem.length !== paradas.length || new Set(ordem).size !== paradas.length ||
          ordem.some(i => !Number.isInteger(i) || i < 0 || i >= paradas.length)) throw indisponivel();
      return { ordem, metros: rota.distanceMeters ?? 0, segundos: Math.ceil(Number.parseFloat(rota.duration) || 0),
        linha: rota.polyline.encodedPolyline, ...(validarTrechos && { trechos: rota.legs }) };
    },
    async mapa(linha, centro, zoom) {
      const url = new URL('https://maps.googleapis.com/maps/api/staticmap');
      url.search = new URLSearchParams({ size: '560x360', center: centro.lat + ',' + centro.lng,
        zoom: String(zoom), scale: '1', format: 'png', language: 'pt-BR', key: chave });
      url.searchParams.set('path', 'color:0xb81f60ff|weight:5|enc:' + linha);
      if (env.GOOGLE_MAPS_STATIC_SECRET) {
        const { createHmac } = await import('node:crypto');
        const assinatura = createHmac('sha1', Buffer.from(env.GOOGLE_MAPS_STATIC_SECRET, 'base64url'))
          .update(url.pathname + url.search).digest('base64url');
        url.searchParams.set('signature', assinatura);
      }
      if (url.href.length > 16000) throw indisponivel();
      const resposta = await chamar('static', url);
      if (!resposta.headers.get('content-type')?.startsWith('image/png') ||
          resposta.headers.has('x-staticmap-api-warning')) throw indisponivel();
      return Buffer.from(await resposta.arrayBuffer()).toString('base64');
    }
  };
}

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
    try {
      resposta = await requisitar(url, { ...opcoes, signal: AbortSignal.timeout(4500), redirect: 'error' });
    } catch {
      throw indisponivel();
    }
    if (resposta.status === 429) throw erroMapas(429, 'MAPAS_LIMITE', 'Limite do Google Maps atingido. Tente novamente mais tarde.');
    if (!resposta.ok) throw indisponivel();
    return resposta;
  }
  const json = resposta => resposta.json().catch(() => { throw indisponivel(); });
  return {
    configurado: Boolean(chave),
    base: env.GOOGLE_MAPS_BASE_ADDRESS?.trim() || '',
    async geocodificar(endereco) {
      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.search = new URLSearchParams({ address: endereco, components: 'country:BR', language: 'pt-BR', key: chave });
      const dados = await json(await chamar('geocoding', url));
      if (dados.status === 'ZERO_RESULTS') return null;
      if (['OVER_QUERY_LIMIT', 'OVER_DAILY_LIMIT'].includes(dados.status)) {
        throw erroMapas(429, 'MAPAS_LIMITE', 'Limite do Google Maps atingido. Tente novamente mais tarde.');
      }
      if (dados.status !== 'OK' || !Array.isArray(dados.results)) throw indisponivel();
      const precisos = dados.results.filter(item => !item.partial_match &&
        ['ROOFTOP', 'RANGE_INTERPOLATED'].includes(item.geometry?.location_type) &&
        item.address_components?.some(c => c.types.includes('street_number')) &&
        item.place_id && Number.isFinite(item.geometry?.location?.lat) && Number.isFinite(item.geometry?.location?.lng));
      if (precisos.length !== 1) return null;
      const item = precisos[0];
      return { ...item.geometry.location, placeId: item.place_id, endereco: item.formatted_address };
    },
    async rota(origem, destino, paradas) {
      const ponto = p => p.placeId ? { placeId: p.placeId } : { location: { latLng: { latitude: p.lat, longitude: p.lng } } };
      const resposta = await chamar('routes', 'https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST', headers: {
          'Content-Type': 'application/json', 'X-Goog-Api-Key': chave,
          'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.optimizedIntermediateWaypointIndex'
        },
        body: JSON.stringify({ origin: ponto(origem), destination: ponto(destino), intermediates: paradas.map(ponto),
          travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE', optimizeWaypointOrder: true, polylineQuality: 'OVERVIEW' })
      });
      const rota = (await json(resposta)).routes?.[0];
      if (!rota?.polyline?.encodedPolyline) throw erroMapas(422, 'MAPAS_SEM_ROTA', 'O Google Maps não encontrou um trajeto de carro por essas paradas. Revise ou desmarque uma parada e recalcule.');
      const ordem = rota.optimizedIntermediateWaypointIndex ?? (paradas.length === 1 ? [0] : []);
      if (ordem.length !== paradas.length || new Set(ordem).size !== paradas.length ||
          ordem.some(i => !Number.isInteger(i) || i < 0 || i >= paradas.length)) throw indisponivel();
      return { ordem, metros: rota.distanceMeters ?? 0, segundos: Math.ceil(Number.parseFloat(rota.duration) || 0),
        linha: rota.polyline.encodedPolyline };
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

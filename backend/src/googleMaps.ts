import { Erro } from './db.ts';

export interface Ponto { lat: number; lng: number }
export interface PontoGeo extends Ponto {
  placeId?: string; endereco?: string; pais?: string; uf?: string; municipio?: string; cep?: string; numero?: string;
}
// O plano persistido guarda só o Place ID, sem coordenadas do provedor.
export type PontoRota = Partial<Ponto> & { placeId?: string };
export interface Trecho {
  distanceMeters: number; duration: string;
  endLocation?: { latLng?: { latitude: number; longitude: number } };
}
export interface Trajeto {
  ordem: number[]; metros: number; segundos: number; linha: string; trechos?: Trecho[]; routeToken?: string;
}
export interface OpcoesTrajeto { validarTrechos?: boolean; otimizar?: boolean; signal?: AbortSignal }
export interface GoogleMaps {
  configurado: boolean;
  base: string;
  geocodificar(endereco: string, signal?: AbortSignal): Promise<PontoGeo | null>;
  geocodificarCoordenadas(ponto: Ponto, signal?: AbortSignal): Promise<PontoGeo | null>;
  rota(origem: PontoRota, destino: PontoRota, paradas: PontoRota[], opcoes?: OpcoesTrajeto): Promise<Trajeto>;
  mapa(linha: string, centro: Ponto, zoom: number, signal?: AbortSignal): Promise<string>;
}

type Servico = 'geocoding' | 'routes' | 'static';
interface ResultadoGeocoding {
  partial_match?: boolean; place_id?: string; formatted_address?: string;
  geometry?: { location_type?: string; location?: Ponto };
  address_components?: { types: string[]; short_name?: string }[];
}
interface RespostaGeocoding { status?: string; error_message?: string; results?: ResultadoGeocoding[] }
interface RespostaRoutes {
  routes?: { distanceMeters?: number; duration?: string; polyline?: { encodedPolyline?: string };
    legs?: Trecho[]; routeToken?: unknown; optimizedIntermediateWaypointIndex?: number[] }[];
}

const tetos: Record<Servico, number> = { geocoding: 8000, routes: 4000, static: 8000 };
export const erroMapas = (status: number, codigo: string, message: string): Erro => new Erro(status, codigo, message);
const indisponivel = () => erroMapas(503, 'MAPAS_INDISPONIVEL', 'O Google Maps está indisponível. Tente novamente em instantes.');

// O usuário vê uma frase curta. O motivo exato, sem a chave, fica no log do servidor.
function negado(servico: Servico, motivo: string, chave: string): Erro {
  console.error('google_maps_negado', JSON.stringify({ servico, motivo: motivo.replaceAll(chave, '***').slice(0, 300) }));
  return erroMapas(503, 'MAPAS_NEGADO', 'O Google recusou a solicitação. Confira faturamento e restrições da API.');
}

export function criarGoogleMaps({ env = process.env, requisitar = fetch, reservar }: {
  env?: NodeJS.ProcessEnv;
  requisitar?: (url: URL | string, opcoes: RequestInit) => Promise<Response>;
  reservar: (servico: string, limite: number) => Promise<void>;
}): GoogleMaps {
  const chave = env.GOOGLE_MAPS_API_KEY?.trim() ?? '';
  async function chamar(servico: Servico, url: URL | string, opcoes: RequestInit = {}, signal?: AbortSignal): Promise<Response> {
    if (!chave) throw erroMapas(503, 'MAPAS_SEM_CONFIGURACAO', 'O Google Maps ainda não foi configurado neste servidor.');
    const informado = env['GOOGLE_MAPS_LIMITE_' + servico.toUpperCase()];
    const valor = informado === undefined ? tetos[servico] : Number(informado);
    const limite = Number.isInteger(valor) && valor >= 0 ? Math.min(valor, tetos[servico]) : 0;
    signal?.throwIfAborted();
    await reservar(servico, limite);
    signal?.throwIfAborted();
    let resposta: Response;
    const prazo = servico === 'routes' ? 10000 : 4500;
    const timeout = AbortSignal.timeout(prazo);
    const combinado = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      resposta = await requisitar(url, { ...opcoes, signal: combinado, redirect: 'error' });
    } catch (erro) {
      signal?.throwIfAborted();
      if (erro instanceof Error && erro.name === 'TimeoutError') throw erroMapas(503, 'MAPAS_TIMEOUT', 'O Google demorou para responder. Tente novamente.');
      throw indisponivel();
    }
    if (resposta.status === 429) throw erroMapas(429, 'MAPAS_LIMITE', 'Limite do Google Maps atingido. Tente novamente mais tarde.');
    if (!resposta.ok) {
      const texto = await resposta.text().catch(() => '');
      // Chave inválida chega como 400 na Routes API.
      if ([401, 403].includes(resposta.status) || texto.includes('API_KEY_INVALID')) throw negado(servico, texto.replace(/\s+/g, ' '), chave);
    }
    if (!resposta.ok) throw indisponivel();
    return resposta;
  }
  const json = async <T>(resposta: Response): Promise<T> => {
    try { return await resposta.json() as T; } catch { throw indisponivel(); }
  };
  async function geocodificar(consulta: Record<string, string>, coordenadas?: Ponto, signal?: AbortSignal): Promise<PontoGeo | null> {
    const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    url.search = String(new URLSearchParams({ ...consulta, ...(!coordenadas && { components: 'country:BR', region: 'br' }), language: 'pt-BR', key: chave }));
    const dados = await json<RespostaGeocoding>(await chamar('geocoding', url, {}, signal));
    if (dados.status === 'ZERO_RESULTS') return null;
    if (['OVER_QUERY_LIMIT', 'OVER_DAILY_LIMIT'].includes(dados.status ?? '')) {
      throw erroMapas(429, 'MAPAS_LIMITE', 'Limite do Google Maps atingido. Tente novamente mais tarde.');
    }
    if (dados.status === 'REQUEST_DENIED') throw negado('geocoding', dados.error_message ?? '', chave);
    if (dados.status !== 'OK' || !Array.isArray(dados.results)) throw indisponivel();
    const precisos = dados.results.filter(item => !item.partial_match &&
      ['ROOFTOP', 'RANGE_INTERPOLATED'].includes(item.geometry?.location_type ?? '') &&
      item.address_components?.some(c => c.types.includes('street_number')) &&
      item.place_id && Number.isFinite(item.geometry?.location?.lat) && Number.isFinite(item.geometry?.location?.lng));
    if (!coordenadas && precisos.length !== 1) return null;
    const item = coordenadas ? dados.results.find(item => item.address_components?.some(c =>
      c.types.includes('administrative_area_level_2') || c.types.includes('locality'))) : precisos[0];
    if (!item) return null;
    const componente = (tipo: string) => item.address_components?.find(c => c.types.includes(tipo))?.short_name;
    const detalhes = { pais: componente('country'), uf: componente('administrative_area_level_1'),
      municipio: componente('administrative_area_level_2') ?? componente('locality'),
      cep: componente('postal_code'), numero: componente('street_number') };
    const localizado = coordenadas ?? item.geometry?.location;
    if (!localizado) return null;
    return { ...localizado, ...(!coordenadas && { placeId: item.place_id }),
      endereco: item.formatted_address, ...Object.fromEntries(Object.entries(detalhes).filter(([, valor]) => valor !== undefined)) };
  }
  return {
    configurado: Boolean(chave),
    base: env.GOOGLE_MAPS_BASE_ADDRESS?.trim() || '',
    async geocodificar(endereco, signal) {
      return geocodificar({ address: endereco }, undefined, signal);
    },
    async geocodificarCoordenadas(ponto, signal) {
      return geocodificar({ latlng: ponto.lat + ',' + ponto.lng }, ponto, signal);
    },
    async rota(origem, destino, paradas, { validarTrechos = false, otimizar = paradas.length > 0, signal } = {}) {
      const ponto = (p: PontoRota) => p.placeId ? { placeId: p.placeId } : { location: { latLng: { latitude: p.lat, longitude: p.lng } } };
      const resposta = await chamar('routes', 'https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST', headers: {
          'Content-Type': 'application/json', 'X-Goog-Api-Key': chave,
          'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline' +
            (otimizar ? ',routes.optimizedIntermediateWaypointIndex' : '') +
            (validarTrechos ? ',routes.legs.distanceMeters,routes.legs.duration,routes.legs.endLocation,routes.routeToken' : '')
        },
        body: JSON.stringify({ origin: ponto(origem), destination: ponto(destino), intermediates: paradas.map(ponto),
          travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE', ...(otimizar && { optimizeWaypointOrder: true }), polylineQuality: 'OVERVIEW' })
      }, signal);
      const rota = (await json<RespostaRoutes>(resposta)).routes?.[0];
      if (!rota?.polyline?.encodedPolyline) throw erroMapas(422, 'MAPAS_SEM_ROTA', 'O Google Maps não encontrou um trajeto de carro por essas paradas. Revise ou desmarque uma parada e recalcule.');
      if (validarTrechos && (rota.legs?.length !== paradas.length + 1 ||
          rota.legs.some(trecho => !Number.isFinite(trecho.distanceMeters) || !/^\d+(\.\d+)?s$/.test(trecho.duration)))) {
        throw erroMapas(422, 'MAPAS_TRECHOS_INVALIDOS', 'O Google retornou um trajeto incompleto. Revise as paradas.');
      }
      if (validarTrechos && (!Number.isFinite(rota.distanceMeters) || !/^\d+(\.\d+)?s$/.test(rota.duration ?? ''))) throw indisponivel();
      const indices = rota.optimizedIntermediateWaypointIndex;
      const ordem = !otimizar ? paradas.map((_, i) => i)
        : paradas.length === 1 && !indices?.length ? [0] : indices ?? [];
      if (ordem.length !== paradas.length || new Set(ordem).size !== paradas.length ||
          ordem.some(i => !Number.isInteger(i) || i < 0 || i >= paradas.length)) throw indisponivel();
      return { ordem, metros: rota.distanceMeters ?? 0, segundos: Math.ceil(Number.parseFloat(rota.duration ?? '') || 0),
        linha: rota.polyline.encodedPolyline, ...(validarTrechos && { trechos: rota.legs, routeToken: typeof rota.routeToken === 'string' ? rota.routeToken : undefined }) };
    },
    async mapa(linha, centro, zoom, signal) {
      const url = new URL('https://maps.googleapis.com/maps/api/staticmap');
      url.search = String(new URLSearchParams({ size: '560x360', center: centro.lat + ',' + centro.lng,
        zoom: String(zoom), scale: '1', format: 'png', language: 'pt-BR', key: chave }));
      url.searchParams.set('path', 'color:0xb81f60ff|weight:5|enc:' + linha);
      if (env.GOOGLE_MAPS_STATIC_SECRET) {
        const { createHmac } = await import('node:crypto');
        const assinatura = createHmac('sha1', Buffer.from(env.GOOGLE_MAPS_STATIC_SECRET, 'base64url'))
          .update(url.pathname + url.search).digest('base64url');
        url.searchParams.set('signature', assinatura);
      }
      if (url.href.length > 16000) throw indisponivel();
      const resposta = await chamar('static', url, {}, signal);
      if (!resposta.headers.get('content-type')?.startsWith('image/png') ||
          resposta.headers.has('x-staticmap-api-warning')) throw indisponivel();
      return Buffer.from(await resposta.arrayBuffer()).toString('base64');
    }
  };
}

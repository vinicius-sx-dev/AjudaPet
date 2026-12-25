import type { Coordenadas, Destino, Ponto } from './tipos';

export interface Waypoint { placeId?: string; position?: Partial<Coordenadas> }
const temCoordenadas = (ponto: Partial<Coordenadas> | null | undefined): ponto is Coordenadas =>
  Number.isFinite(ponto?.lat) && Number.isFinite(ponto?.lng);

function assinatura(destinos: Pick<Destino, 'id' | 'ponto'>[]): string {
  return JSON.stringify(destinos.map(({ id, ponto }) => [id, ponto.placeId ?? [ponto.lat, ponto.lng]]));
}

function mesmoWaypoint(ponto: Ponto, waypoint?: Waypoint | null): boolean {
  if (ponto.placeId && waypoint?.placeId) return ponto.placeId === waypoint.placeId;
  const posicao = waypoint?.position;
  return temCoordenadas(ponto) && temCoordenadas(posicao) &&
    Math.abs(ponto.lat - posicao.lat) < 0.00005 && Math.abs(ponto.lng - posicao.lng) < 0.00005;
}

function chegadaCorreta(destino: Destino | null | undefined, evento: { waypoint?: Waypoint | null; isFinalDestination?: boolean }): boolean {
  return Boolean(destino && Boolean(evento.isFinalDestination) === (destino.id === null) &&
    mesmoWaypoint(destino.ponto, evento.waypoint));
}

function valorEndereco({ ponto, endereco }: Destino): string {
  if (temCoordenadas(ponto)) return ponto.lat + ',' + ponto.lng;
  if (endereco) return endereco;
  throw new Error('Este destino precisa de um endereço válido.');
}

function urlGoogle(destinos: Destino[]): string {
  const destino = destinos.at(-1);
  if (!destino) throw new Error('Informe ao menos um destino.');
  const intermediarios = destinos.slice(0, -1);
  const parametros = new URLSearchParams({
    api: '1', destination: valorEndereco(destino), travelmode: 'driving', dir_action: 'navigate'
  });
  if (destino.ponto?.placeId) parametros.set('destination_place_id', destino.ponto.placeId);
  if (intermediarios.length) {
    parametros.set('waypoints', intermediarios.map(valorEndereco).join('|'));
    if (intermediarios.every(item => item.ponto?.placeId)) {
      parametros.set('waypoint_place_ids', intermediarios.map(item => item.ponto.placeId ?? '').join('|'));
    }
  }
  return 'https://www.google.com/maps/dir/?' + parametros;
}

function segmentosGoogle(destinos: Destino[], limite = 3): { url: string; destinos: Destino[] }[] {
  if (![0, 3, 9].includes(limite)) throw new Error('Limite de destinos inválido.');
  const segmentos: { url: string; destinos: Destino[] }[] = [];
  for (let i = 0; i < destinos.length;) {
    let fim = Math.min(i + limite + 1, destinos.length);
    let url = '';
    do {
      const intermediarios = destinos.slice(i, fim - 1);
      const lugares = intermediarios.filter(item => item.ponto?.placeId).length;
      if (lugares === 0 || lugares === intermediarios.length) {
        url = urlGoogle(destinos.slice(i, fim));
        if (url.length <= 2048) break;
      }
      fim--;
    } while (fim > i);
    if (fim === i) throw new Error('O endereço excede o limite do Google Maps.');
    segmentos.push({ url, destinos: destinos.slice(i, fim) });
    i = fim;
  }
  return segmentos;
}

function filaSerial() {
  let ultima: Promise<unknown> = Promise.resolve();
  return <T>(executar: () => Promise<T>): Promise<T> => {
    const atual = ultima.then(executar);
    ultima = atual.catch(() => {});
    return atual;
  };
}

function marcadoresRota(rotaId: number | string, destinos: Destino[], posicoes?: Record<string, Ponto> | null) {
  return destinos.flatMap(destino => {
    const posicao = posicoes?.[destino.id ?? 'base'] ?? destino.ponto;
    if (!temCoordenadas(posicao)) return [];
    const itens = destino.itens ?? [];
    const tipos = new Set(itens.map(pet => pet.especie ?? 'OUTRO'));
    const tipo = destino.id === null ? 'base' : tipos.size > 1 ? 'misto'
      : tipos.has('GATO') ? itens.length > 1 ? 'gatos' : 'gato'
      : tipos.has('CAO') ? itens.length > 1 ? 'caes' : 'cao' : 'pet';
    const numero = destino.id === null ? '' : destino.ordem ?? '';
    return [{ id: rotaId + ':' + (destino.id ?? 'base'), position: { lat: posicao.lat, lng: posicao.lng },
      title: numero ? numero + '. ' + destino.nome : destino.nome, imgPath: 'ajudapet_' + tipo + numero + '.png',
      anchor: { u: 0.5, v: 1 } }];
  });
}

export { assinatura, mesmoWaypoint, chegadaCorreta, segmentosGoogle, filaSerial, marcadoresRota };

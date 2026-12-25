import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { EstadoRota, Prisma, RotaTransporte } from '@prisma/client';
import { ausente, conflito, db, serializar, type Tx } from './db.ts';
import type { PontoRota } from './googleMaps.ts';
import { candidatos, situacaoRota, type PedidoRota, type RotaCalculada, type TipoRota } from './rotas.ts';

export interface Progresso { paradaId: number | null; base: boolean; continuadas: number[] }
export interface ParadaPlano {
  id: number; nome: string; endereco: string; enderecoAlternativo?: string; pulada?: boolean; ponto: PontoRota;
  itens: { id: number; nome: string; especie: string | null; valorPrevisto: string }[];
}
// Planos V2 não trazem progresso nem versaoPlano.
export interface PlanoRota {
  versaoPlano?: number; tipo: TipoRota; blocoId: number | null; revisaoBase: number; paradas: ParadaPlano[];
  destino: PontoRota; enderecoBase?: string; retorno: string; progresso?: Progresso;
}
export type Rota = Omit<RotaTransporte, 'plano' | 'tipo'> & { plano: PlanoRota; tipo: TipoRota };

interface PlanoAssinado {
  tipo: TipoRota; blocoId: number | null; revisaoBase: number; destino: PontoRota; enderecoBase?: string; retorno: string;
  paradas: { id: number; enderecoHash: string; ids: number[]; enderecoAlternativo?: string; ponto: PontoRota }[];
}

// Único ponto que interpreta o JSON persistido. A escrita passa por planoJson.
const lerRota = (registro: RotaTransporte): Rota => registro as unknown as Rota;
const planoJson = (plano: PlanoRota): Prisma.InputJsonValue => serializar(plano) as Prisma.InputJsonValue;

const pontoProprio = (ponto: PontoRota): PontoRota => ponto.placeId ? { placeId: ponto.placeId } : { lat: ponto.lat, lng: ponto.lng };

const hashEndereco = (endereco: string): string => createHash('sha256').update(endereco).digest('base64url');

export function assinarPlano(segredo: string, dados: Pick<PedidoRota, 'tipo' | 'blocoId'>,
  resultado: Pick<RotaCalculada, 'paradas' | 'destino' | 'retorno'>, revisaoBase: number, enderecoBase?: string): string {
  const plano = serializar({
    versaoPlano: 2, tipo: dados.tipo, blocoId: dados.blocoId ?? null, revisaoBase,
    paradas: resultado.paradas.map(({ id, endereco, enderecoAlternativo, itens, ponto }) =>
      ({ id, enderecoHash: hashEndereco(endereco), ids: itens.map(item => item.id), ...(enderecoAlternativo && { enderecoAlternativo }), ponto: pontoProprio(ponto) })),
    destino: pontoProprio(resultado.destino), ...(enderecoBase && { enderecoBase }), retorno: resultado.retorno
  });
  return jwt.sign({ plano }, segredo, { algorithm: 'HS256', audience: 'plano-rota', issuer: 'ajudapet', expiresIn: '15m' });
}

export async function rotaAtiva(tx: Tx = db): Promise<Rota | null> {
  const registro = await tx.rotaTransporte.findFirst({ where: { status: 'ATIVA' }, orderBy: { id: 'desc' } });
  return registro && lerRota(registro);
}

export async function rotaPorId(tx: Tx, id: number): Promise<Rota> {
  const rota = await tx.rotaTransporte.findUnique({ where: { id } });
  if (!rota) throw ausente('Rota não encontrada.');
  return lerRota(rota);
}

export function iniciarRota(segredo: string) {
  return async (tx: Tx, _: unknown, { planoToken }: { planoToken: string }): Promise<Rota> => {
    let plano: PlanoAssinado;
    try {
      const conteudo = jwt.verify(planoToken, segredo, { algorithms: ['HS256'], audience: 'plano-rota', issuer: 'ajudapet' });
      if (typeof conteudo === 'string' || !conteudo.plano) throw new Error();
      plano = conteudo.plano as PlanoAssinado;
    } catch {
      throw conflito('A prévia expirou. Calcule a rota novamente.');
    }
    if (await rotaAtiva(tx)) throw conflito('Já há uma rota ativa.');
    const base = await tx.configuracaoPetshop.findUnique({ where: { id: 1 } });
    if (base?.revisao !== plano.revisaoBase) throw conflito('O endereço da base mudou. Calcule a rota novamente.');
    const ids = plano.paradas.map(item => item.id);
    const atuais = await candidatos(tx, plano.tipo, plano.blocoId, new Date(), ids);
    const porId = new Map(atuais.map(item => [item.id, item]));
    const paradas = plano.paradas.map(parada => {
      const atual = porId.get(parada.id);
      if (!atual || hashEndereco(atual.endereco) !== parada.enderecoHash || atual.itens.length !== parada.ids.length ||
          atual.itens.some((item, i) => item.id !== parada.ids[i])) {
        throw conflito('Há paradas que mudaram desde a prévia.');
      }
      return { ...atual, ponto: parada.ponto, ...(parada.enderecoAlternativo && { enderecoAlternativo: parada.enderecoAlternativo }) };
    });
    const inicial = serializar({ ...plano, paradas, progresso: { paradaId: null, base: false, continuadas: [] } }) as PlanoRota;
    return lerRota(await tx.rotaTransporte.create({
      data: { tipo: plano.tipo, blocoId: plano.blocoId, plano: planoJson(inicial), status: 'ATIVA' }
    }));
  };
}

export function encerrarRota(status: Exclude<EstadoRota, 'ATIVA'>) {
  return async (tx: Tx, id: number): Promise<Rota> => {
    const rota = await rotaPorId(tx, id);
    if (rota.status === status) return rota;
    if (rota.status !== 'ATIVA') throw conflito('Esta rota já foi encerrada.');
    return lerRota(await tx.rotaTransporte.update({
      where: { id }, data: { status, encerradaEm: new Date(), revisao: { increment: 1 } }
    }));
  };
}

export async function mudarParada(tx: Tx, ids: { rota: number; parada: number },
  { revisao, pulada }: { revisao: number; pulada: boolean }): Promise<Rota> {
  const rota = await rotaPorId(tx, ids.rota);
  if (rota.status !== 'ATIVA') throw conflito('Esta rota já foi encerrada.');
  const parada = rota.plano.paradas.find(item => item.id === ids.parada);
  if (!parada) throw ausente('Parada não encontrada.');
  if (rota.revisao === revisao + 1 && Boolean(parada.pulada) === pulada) return rota;
  if (rota.revisao !== revisao) throw conflito('A rota mudou. Atualize as paradas.');
  if (Boolean(parada.pulada) === pulada) return rota;
  const progresso = progressoRota(rota);
  const plano = { ...rota.plano, versaoPlano: 2, progresso: { ...progresso, base: false,
    paradaId: progresso.paradaId === ids.parada ? null : progresso.paradaId,
    continuadas: progresso.continuadas.filter(id => id !== ids.parada) },
    paradas: rota.plano.paradas.map(item => item.id === ids.parada ? { ...item, pulada } : item) };
  return salvarPlano(tx, rota.id, plano);
}

const progressoRota = (rota: Rota): Progresso => rota.plano.progresso ?? { paradaId: null, base: false, continuadas: [] };
export async function salvarPlano(tx: Tx, id: number, plano: PlanoRota): Promise<Rota> {
  return lerRota(await tx.rotaTransporte.update({
    where: { id }, data: { plano: planoJson(plano), revisao: { increment: 1 } }
  }));
}

export async function pendenciasRota(tx: Tx, rota: Rota): Promise<ParadaPlano[]> {
  const paradas = rota.plano.paradas.filter(parada => !parada.pulada && !progressoRota(rota).continuadas.includes(parada.id));
  const ids = paradas.flatMap(parada => parada.itens.map(item => item.id));
  if (!ids.length) return [];
  const retirada = rota.tipo === 'retirada';
  const situacao = await situacaoRota(tx, ids);
  const pendentes = new Set(situacao.filter(item => retirada
    ? item.statusOperacional === 'AGUARDANDO' && item.modalidadeRetirada === 'PETSHOP'
    : item.statusOperacional === 'RECEBIDO' && item.modalidadeDevolucao === 'PETSHOP').map(item => item.id));
  return paradas.filter(parada => parada.itens.some(item => pendentes.has(item.id)));
}

export async function enderecosAlterados(tx: Tx, paradas: ParadaPlano[]): Promise<number[]> {
  if (!paradas.length) return [];
  const clientes = await tx.cliente.findMany({
    where: { id: { in: paradas.map(parada => parada.id) } }, select: { id: true, endereco: true }
  });
  const atuais = new Map(clientes.map(cliente => [cliente.id, cliente.endereco]));
  return paradas.filter(parada => atuais.get(parada.id) !== parada.endereco).map(parada => parada.id);
}

export async function mudarProgresso(tx: Tx, id: number,
  { revisao, paradaId, acao }: { revisao: number; paradaId: number | null; acao: 'chegar' | 'continuar' }): Promise<Rota> {
  const rota = await rotaPorId(tx, id);
  if (rota.status !== 'ATIVA') throw conflito('A rota mudou. Atualize as paradas.');
  const progresso = progressoRota(rota);
  const aplicado = acao === 'continuar' ? paradaId !== null && progresso.continuadas.includes(paradaId)
    : paradaId === null ? progresso.base : progresso.paradaId === paradaId;
  if (aplicado && (rota.revisao === revisao || rota.revisao === revisao + 1)) return rota;
  if (rota.revisao !== revisao) throw conflito('A rota mudou. Atualize as paradas.');
  const paradas = await pendenciasRota(tx, rota);
  if (acao === 'continuar') {
    if (paradaId === null || progresso.paradaId !== paradaId) throw conflito('Esta parada não aguarda continuação.');
    return salvarPlano(tx, id, { ...rota.plano, progresso: {
      ...progresso, paradaId: null, continuadas: [...progresso.continuadas, paradaId]
    } });
  }
  if ((paradas[0]?.id ?? null) !== paradaId) throw conflito('A próxima parada mudou. Atualize a rota.');
  return salvarPlano(tx, id, { ...rota.plano, progresso: { ...progresso, paradaId, base: paradaId === null } });
}

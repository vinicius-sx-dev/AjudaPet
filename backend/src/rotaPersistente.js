import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ausente, conflito, db, serializar } from './db.js';
import { candidatos } from './rotas.js';

const pontoProprio = ponto => ponto.placeId ? { placeId: ponto.placeId } : { lat: ponto.lat, lng: ponto.lng };

const hashEndereco = endereco => createHash('sha256').update(endereco).digest('base64url');

export function assinarPlano(segredo, dados, resultado, revisaoBase) {
  const plano = serializar({
    tipo: dados.tipo, blocoId: dados.blocoId ?? null, revisaoBase,
    paradas: resultado.paradas.map(({ id, endereco, itens, ponto }) =>
      ({ id, enderecoHash: hashEndereco(endereco), ids: itens.map(item => item.id), ponto: pontoProprio(ponto) })),
    destino: pontoProprio(resultado.destino), retorno: resultado.retorno
  });
  return jwt.sign({ plano }, segredo, { algorithm: 'HS256', audience: 'plano-rota', issuer: 'ajudapet', expiresIn: '15m' });
}

export function rotaAtiva(tx = db) {
  return tx.rotaTransporte.findFirst({ where: { status: 'ATIVA' }, orderBy: { id: 'desc' } });
}

export async function rotaPorId(tx, id) {
  const rota = await tx.rotaTransporte.findUnique({ where: { id } });
  if (!rota) throw ausente('Rota não encontrada.');
  return rota;
}

export function iniciarRota(segredo) {
  return async (tx, _, { planoToken }) => {
    let plano;
    try {
      ({ plano } = jwt.verify(planoToken, segredo, { algorithms: ['HS256'], audience: 'plano-rota', issuer: 'ajudapet' }));
      if (!plano) throw new Error();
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
      return { ...atual, ponto: parada.ponto };
    });
    return tx.rotaTransporte.create({
      data: { tipo: plano.tipo, blocoId: plano.blocoId, plano: serializar({ ...plano, paradas }), status: 'ATIVA' }
    });
  };
}

export function encerrarRota(status) {
  return async (tx, id) => {
    const rota = await rotaPorId(tx, id);
    if (rota.status === status) return rota;
    if (rota.status !== 'ATIVA') throw conflito('Esta rota já foi encerrada.');
    return tx.rotaTransporte.update({
      where: { id }, data: { status, encerradaEm: new Date(), revisao: { increment: 1 } }
    });
  };
}

export async function mudarParada(tx, ids, { revisao, pulada }) {
  const rota = await rotaPorId(tx, ids.rota);
  if (rota.status !== 'ATIVA' || rota.revisao !== revisao) throw conflito('A rota mudou. Atualize as paradas.');
  if (!rota.plano.paradas.some(item => item.id === ids.parada)) throw ausente('Parada não encontrada.');
  const plano = { ...rota.plano, paradas: rota.plano.paradas.map(item =>
    item.id === ids.parada ? { ...item, pulada } : item) };
  return tx.rotaTransporte.update({ where: { id: ids.rota }, data: { plano, revisao: { increment: 1 } } });
}

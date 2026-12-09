import { z } from 'zod';
import { db, conflito, mutacao } from './db.js';
import { objeto, texto } from './validacao.js';
import { erroMapas } from './googleMaps.js';

export const enderecoPetshop = objeto({
  nome: texto(), logradouro: texto(), numero: texto(15), complemento: texto().optional(),
  bairro: texto().optional(), municipio: texto(), uf: z.string().regex(/^[A-Z]{2}$/),
  cep: z.string().regex(/^\d{5}-?\d{3}$/),
  raioKm: z.number().int().min(1).max(100).default(30),
  municipiosVizinhos: z.array(texto()).max(12).default([])
});

export const normalizar = texto => (texto ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();
export function distanciaKm(a, b) {
  const rad = Math.PI / 180;
  const seno = n => Math.sin(n * rad / 2) ** 2;
  const valor = seno(b.lat - a.lat) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * seno(b.lng - a.lng);
  return 12742 * Math.asin(Math.sqrt(Math.min(1, valor)));
}

export function naArea(ponto, base, endereco) {
  const municipios = [endereco.municipio, ...endereco.municipiosVizinhos].map(normalizar);
  return ponto?.pais === 'BR' && ponto.uf === endereco.uf &&
    municipios.includes(normalizar(ponto.municipio)) && distanciaKm(base, ponto) <= endereco.raioKm;
}

export const textoEndereco = e => [e.logradouro + ', ' + e.numero, e.bairro, e.municipio + ' - ' + e.uf, e.cep, 'Brasil']
  .filter(Boolean).join(', ');

export async function validarPetshop(google, endereco) {
  const ponto = await google.geocodificar(textoEndereco(endereco));
  if (!ponto || !naArea(ponto, ponto, { ...endereco, municipiosVizinhos: [] }) ||
      ponto.cep?.replace(/\D/g, '') !== endereco.cep.replace(/\D/g, '') || ponto.numero !== endereco.numero) {
    throw erroMapas(422, 'ENDERECO_NAO_CONFIRMADO', 'Confira o número, o CEP e o município do endereço do petshop.');
  }
  return ponto;
}

export async function salvarPetshop(google, { endereco, placeId, revisao }) {
  const ponto = await validarPetshop(google, endereco);
  if (ponto.placeId !== placeId) throw conflito('O resultado mudou. Valide o endereço novamente.');
  return mutacao(async tx => {
    const anterior = await tx.configuracaoPetshop.findUnique({ where: { id: 1 } });
    if ((anterior?.revisao ?? 0) !== revisao) throw conflito('O endereço mudou em outro aparelho.');
    const dados = { endereco, placeId, revisao: revisao + 1 };
    return tx.configuracaoPetshop.upsert({ where: { id: 1 }, create: { id: 1, ...dados }, update: dados });
  });
}

export function obterPetshop() {
  return db.configuracaoPetshop.findUnique({ where: { id: 1 } });
}

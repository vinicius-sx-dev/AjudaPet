import { naArea } from './petshop.js';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { db, conflito, mutacao } from './db.js';
import { atendimentoDetalhes } from './agenda.js';
import { diaLocal, fuso, id, objeto, texto } from './validacao.js';
import { erroMapas } from './googleMaps.js';

const maxParadas = 12;
export const ponto = objeto({ lat: z.number().min(-85).max(85), lng: z.number().min(-180).max(180) });
const local = z.union([ponto, texto(500)]);
export const tipoRota = z.enum(['retirada', 'entrega']);
export const calcularSchema = objeto({
  tipo: tipoRota, blocoId: id.optional(), origem: local.optional(),
  clientes: z.array(objeto({ id, endereco: local.optional() })).min(1).max(maxParadas)
    .refine(itens => new Set(itens.map(item => item.id)).size === itens.length)
}).refine(dados => dados.tipo === 'entrega' || dados.blocoId !== undefined, 'Selecione o bloco de retirada.');

export async function reservarUsoGoogle(servico, limite) {
  const mes = new Date().toISOString().slice(0, 7);
  await mutacao(async tx => {
    const where = { mes_servico: { mes, servico } };
    const atual = await tx.usoGoogleMaps.findUnique({ where });
    if ((atual?.total ?? 0) >= limite) {
      throw erroMapas(429, 'MAPAS_LIMITE', 'A cota mensal do Google Maps para o AjudaPet foi atingida.');
    }
    await tx.usoGoogleMaps.upsert({ where, create: { mes, servico, total: 1 }, update: { total: { increment: 1 } } });
  });
}

function agrupar(itens) {
  const grupos = new Map();
  for (const item of itens) {
    const { cliente } = item.animal;
    const grupo = grupos.get(cliente.id) ?? { id: cliente.id, nome: cliente.nome, endereco: cliente.endereco, itens: [] };
    grupo.itens.push(item);
    grupos.set(cliente.id, grupo);
  }
  return [...grupos.values()];
}

export async function candidatos(tx, tipo, blocoId, agora = new Date(), ids) {
  if (tipo === 'retirada' && !blocoId) return [];
  const filtro = tipo === 'retirada' ? {
    blocoHorarioId: blocoId, statusOperacional: 'AGUARDANDO', modalidadeRetirada: 'PETSHOP'
  } : { statusOperacional: 'RECEBIDO', modalidadeDevolucao: 'PETSHOP', recebidoEm: { lte: agora } };
  const itens = await tx.atendimento.findMany({
    where: { ...filtro, ...(ids && { animal: { clienteId: { in: ids } } }) },
    include: atendimentoDetalhes, orderBy: { id: 'asc' }
  });
  return agrupar(itens).map(grupo => ({
    ...grupo, itens: grupo.itens.map(item => ({ id: item.id, nome: item.animal.nome, especie: item.animal.especie, valorPrevisto: item.valorPrevisto }))
  }));
}

export async function prepararRota(tx, { tipo, blocoId }, google, agora = new Date()) {
  let blocos = [];
  let atualId;
  if (tipo === 'retirada') {
    const hoje = diaLocal(DateTime.fromJSDate(agora, { zone: fuso }).toISODate());
    blocos = await tx.blocoHorario.findMany({
      where: { inicio: { lt: hoje.plus({ days: 1 }).toJSDate() }, fim: { gt: hoje.toJSDate() },
        atendimentos: { some: { statusOperacional: 'AGUARDANDO', modalidadeRetirada: 'PETSHOP' } } },
      select: { id: true, inicio: true, fim: true }, orderBy: { inicio: 'asc' }
    });
    atualId = blocos.find(b => b.inicio <= agora && b.fim > agora)?.id;
  }
  const selecionado = blocoId ?? atualId;
  return { blocos, blocoId: selecionado ?? null, clientes: await candidatos(tx, tipo, selecionado, agora),
    configurado: google.configurado, temBase: Boolean(google.base), maxParadas };
}

function lerLinha(linha) {
  let lat = 0;
  let lng = 0;
  let i = 0;
  const pontos = [];
  function delta() {
    let valor = 0;
    let deslocamento = 0;
    while (i < linha.length && deslocamento < 30) {
      const parte = linha.charCodeAt(i++) - 63;
      if (parte < 0 || parte > 63) break;
      valor |= (parte & 31) << deslocamento;
      if (parte < 32) return valor & 1 ? ~(valor >> 1) : valor >> 1;
      deslocamento += 5;
    }
    throw new Error('Polilinha inválida');
  }
  while (i < linha.length) {
    lat += delta();
    lng += delta();
    pontos.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return pontos;
}

function projetar({ lat, lng }) {
  const seno = Math.sin(Math.max(-85, Math.min(lat, 85)) * Math.PI / 180);
  return { x: (lng + 180) / 360, y: 0.5 - Math.log((1 + seno) / (1 - seno)) / (4 * Math.PI) };
}

export function enquadrar(linha, pontos) {
  const todos = [...pontos, ...lerLinha(linha)].map(projetar);
  const xs = todos.map(p => p.x);
  const ys = todos.map(p => p.y);
  const extremos = valores => [Math.min(...valores), Math.max(...valores)];
  const [x1, x2] = extremos(xs);
  const [y1, y2] = extremos(ys);
  const x = (x1 + x2) / 2;
  const y = (y1 + y2) / 2;
  const tamanho = Math.max((x2 - x1) * 256 / 440, (y2 - y1) * 256 / 260, 2 ** -18);
  const zoom = Math.max(0, Math.floor(-Math.log2(tamanho)));
  const escala = 256 * 2 ** zoom;
  const centro = { lng: x * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI };
  const pinos = pontos.map(p => {
    const posicao = projetar(p);
    return { x: 0.5 + (posicao.x - x) * escala / 560, y: 0.5 + (posicao.y - y) * escala / 360 };
  });
  return { centro, zoom, pinos };
}

export async function calcularRota({ tipo, blocoId, origem, clientes }, google, buscar = candidatos, configuracao = null, integrada = false, signal) {
  if (!google.configurado) throw erroMapas(503, 'MAPAS_SEM_CONFIGURACAO', 'O Google Maps ainda não foi configurado neste servidor.');
  signal?.throwIfAborted();
  const ids = clientes.map(item => item.id);
  const registros = await buscar(db, tipo, blocoId, new Date(), ids);
  if (registros.reduce((total, item) => total + item.itens.length, 0) > 250) {
    throw erroMapas(422, 'MAPAS_MUITOS_PETS', 'Divida estes atendimentos em rotas menores, com até 250 pets.');
  }
  const porId = new Map(registros.map(item => [item.id, item]));
  if (clientes.some(c => !porId.has(c.id))) throw conflito('Há paradas que mudaram desde a seleção. Atualize a lista de clientes.');
  const consultas = new Map();
  const enderecoBase = google.base;
  const base = enderecoBase ? await google.geocodificar(enderecoBase, signal) : null;
  if (configuracao && base?.placeId !== configuracao.placeId) {
    throw erroMapas(422, 'ENDERECO_BASE_ALTERADO', 'O ponto da base mudou. Valide e confirme o endereço novamente.');
  }
  const permitido = ponto => !configuracao || Boolean(base && naArea(ponto, base, configuracao.endereco));
  const resolver = async local => {
    signal?.throwIfAborted();
    if (!local) return null;
    if (typeof local !== 'string') {
      if (!configuracao) return local;
      const ponto = await google.geocodificarCoordenadas(local, signal);
      return permitido(ponto) ? ponto : null;
    }
    const numero = local.match(/^[^,]+,\s*(\d+[a-z]?)\s*$/i)?.[1];
    const consulta = numero && configuracao
      ? local + ', ' + configuracao.endereco.municipio + ' - ' + configuracao.endereco.uf + ', Brasil'
      : local;
    if (!consultas.has(consulta)) consultas.set(consulta, google.geocodificar(consulta, signal));
    const ponto = await consultas.get(consulta);
    const cep = local.match(/\b\d{5}-?\d{3}\b/)?.[0];
    return permitido(ponto) &&
      (!configuracao || !numero || numero.toLowerCase() === ponto?.numero?.toLowerCase()) &&
      (!configuracao || !cep || cep.replace(/\D/g, '') === ponto?.cep?.replace(/\D/g, '')) ? ponto : null;
  };
  if (enderecoBase) consultas.set(enderecoBase, Promise.resolve(base));
  const partida = resolver(origem ?? enderecoBase);
  // O primeiro lote compartilha o limite de quatro consultas com a origem.
  const resolvidos = [];
  const [comeco, primeiroLote] = await Promise.all([partida, Promise.all(clientes.slice(0, 3).map(resolverCliente))]);
  resolvidos.push(...primeiroLote);
  async function resolverCliente({ id, endereco }) {
    const cliente = porId.get(id);
    const ponto = await resolver(endereco ?? cliente.endereco);
    return { ...cliente, ponto, ...(typeof endereco === 'string' && { enderecoAlternativo: endereco }) };
  }
  for (let i = 3; i < clientes.length; i += 4) {
    resolvidos.push(...await Promise.all(clientes.slice(i, i + 4).map(resolverCliente)));
  }
  const indisponiveis = resolvidos.filter(item => !item.ponto).map(({ id, nome, endereco }) => ({
    id, nome, endereco, motivo: 'Endereço sem resultado preciso no Google Maps. Informe o endereço completo ou cole as coordenadas do local.'
  }));
  const erros = {
    ...(!comeco && { origemErro: 'Informe um ponto de partida válido ou use a localização do aparelho.' }),
    ...(google.base && !base && { baseErro: 'O endereço do petshop configurado no servidor não foi localizado. Revise o endereço da base.' })
  };
  if (indisponiveis.length || !comeco || (google.base && !base)) return { indisponiveis, ...erros };
  const fim = base ?? comeco;
  const rota = await google.rota(comeco, fim, resolvidos.map(item => item.ponto), { validarTrechos: integrada, ...(signal && { signal }) });
  const paradas = rota.ordem.map(i => resolvidos[i]);
  if (integrada) {
    let mapaGeral;
    try {
      const { centro, zoom } = enquadrar(rota.linha, [...paradas.map(item => item.ponto), comeco, fim]);
      mapaGeral = { centro, zoom, pontos: lerLinha(rota.linha) };
    } catch {
      // Uma prévia sem desenho ainda mantém a lista operacional.
    }
    return { tipo, origem: comeco, paradas, destino: fim, retorno: 'Petshop', metros: rota.metros,
      segundos: rota.segundos, linha: rota.linha, trechos: rota.trechos, routeToken: rota.routeToken,
      mapaGeral, calculadaEm: Date.now() };
  }
  const quadro = enquadrar(rota.linha, [...paradas.map(item => item.ponto), comeco, fim]);
  let mapa;
  let mapaErro;
  try {
    mapa = await google.mapa(rota.linha, quadro.centro, quadro.zoom, signal);
  } catch (erro) {
    if (!['MAPAS_LIMITE', 'MAPAS_INDISPONIVEL', 'MAPAS_TIMEOUT', 'MAPAS_NEGADO'].includes(erro.codigo)) throw erro;
    mapaErro = erro.message;
  }
  return { tipo, paradas: paradas.map((p, i) => ({ ...p, pino: quadro.pinos[i] })), destino: fim,
    retorno: base ? 'Petshop' : 'Ponto de partida', metros: rota.metros, segundos: rota.segundos, mapa, mapaErro, calculadaEm: Date.now() };
}

export const idsSituacao = z.string().regex(/^[1-9]\d*(,[1-9]\d*)*$/).max(3000)
  .transform(entrada => entrada.split(',').map(Number)).pipe(z.array(id).max(250));

export function situacaoRota(tx, ids) {
  return tx.atendimento.findMany({
    where: { id: { in: ids } },
    select: { id: true, statusOperacional: true, valorPrevisto: true, modalidadeRetirada: true, modalidadeDevolucao: true }
  });
}

export async function transportesDoDia(tx, data, agora = new Date()) {
  const dia = diaLocal(data);
  const inicio = dia.toJSDate();
  const fim = new Date(Math.min(+dia.plus({ days: 1 }), +agora));
  if (fim <= inicio) return { retirados: [], entregues: [], retiradasPendentes: [], entregasPendentes: [] };
  const dentro = { gte: inicio, lt: fim };
  const antes = { lt: fim };
  const naoEntregues = [{ entregueEm: null }, { entregueEm: { gte: fim } }];
  const aguardando = [{ recebidoEm: null }, { recebidoEm: { gte: fim } }];
  const consultas = {
    retirados: { modalidadeRetirada: 'PETSHOP', recebidoEm: dentro },
    entregues: { modalidadeDevolucao: 'PETSHOP', entregueEm: dentro },
    retiradasPendentes: { modalidadeRetirada: 'PETSHOP', createdAt: antes,
      bloco: { inicio: antes, fim: { gt: inicio } }, OR: aguardando },
    entregasPendentes: { modalidadeDevolucao: 'PETSHOP', recebidoEm: antes, OR: naoEntregues }
  };
  const ler = async ([chave, where]) => {
    const dados = await tx.atendimento.findMany({
      where, select: { id: true, recebidoEm: true, entregueEm: true,
        animal: { select: { nome: true, cliente: { select: { id: true, nome: true, endereco: true } } } } },
      orderBy: { id: 'asc' }
    });
    const tratar = grupo => ({ id: grupo.id, nome: grupo.nome, pets: grupo.itens.map(item => ({
      id: item.id, nome: item.animal.nome,
      ...(chave === 'retirados' && { horario: item.recebidoEm }),
      ...(chave === 'entregues' && { horario: item.entregueEm })
    })) });
    return [chave, agrupar(dados).map(tratar)];
  };
  return Object.fromEntries(await Promise.all(Object.entries(consultas).map(ler)));
}

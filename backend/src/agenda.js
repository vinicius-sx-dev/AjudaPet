import { db, ausente, conflito } from './db.js';
import { diaLocal, hoje } from './validacao.js';

export const atendimentoDetalhes = {
  animal: { include: { cliente: true } },
  servicos: { orderBy: { servicoId: 'asc' } }
};

function sobreposicao(inicio, fim) {
  return { inicio: { lt: fim }, fim: { gt: inicio } };
}

async function intervaloLivre(tx, intervalo, id) {
  const { inicio, fim } = intervalo;
  const conflitoAtual = await tx.blocoHorario.findFirst({
    where: { ...sobreposicao(inicio, fim), ...(id && { id: { not: id } }) },
    select: { id: true, inicio: true, fim: true },
    orderBy: { inicio: 'asc' }
  });
  if (conflitoAtual) throw conflito('O intervalo se sobrepõe a um bloco da agenda.', conflitoAtual);
  return intervalo;
}

export async function criarBloco(tx, intervalo) {
  return tx.blocoHorario.create({ data: await intervaloLivre(tx, intervalo) });
}

export async function editarBloco(tx, id, dados) {
  const bloco = await tx.blocoHorario.findUnique({ where: { id } });
  if (!bloco) throw ausente('Bloco não encontrado.');
  if (await tx.atendimento.findFirst({ where: { blocoHorarioId: id, statusOperacional: 'ENTREGUE' } })) {
    throw conflito('O bloco contém atendimento entregue.');
  }
  const intervalo = dados.novoInicio
    ? { inicio: dados.novoInicio, fim: new Date(+dados.novoInicio + (+bloco.fim - +bloco.inicio)) }
    : dados;
  return tx.blocoHorario.update({ where: { id }, data: await intervaloLivre(tx, intervalo, id) });
}

export async function removerBloco(tx, id) {
  if (await tx.atendimento.findFirst({ where: { blocoHorarioId: id } })) {
    throw conflito('Remova ou mova os atendimentos antes de excluir o bloco.');
  }
  return tx.blocoHorario.delete({ where: { id } });
}

async function blocoDestino(tx, { intervalo, blocoHorarioId }) {
  if (intervalo) return criarBloco(tx, intervalo);
  const bloco = await tx.blocoHorario.findUnique({ where: { id: blocoHorarioId } });
  if (!bloco) throw ausente('Bloco não encontrado.');
  return bloco;
}

async function snapshots(tx, ids, antigos = []) {
  const catalogo = await tx.servico.findMany({ where: { id: { in: ids }, ativo: true } });
  return ids.map(servicoId => {
    const atual = antigos.find(servico => servico.servicoId === servicoId);
    const nomeServicoSnapshot = atual?.nomeServicoSnapshot ?? catalogo.find(servico => servico.id === servicoId)?.nome;
    if (!nomeServicoSnapshot) throw conflito('Selecione serviços ativos no catálogo.');
    return { servicoId, nomeServicoSnapshot };
  });
}

async function verificarAnimal(tx, blocoHorarioId, animalId, id) {
  if (await tx.atendimento.findFirst({
    where: { blocoHorarioId, animalId, ...(id && { id: { not: id } }) }
  })) throw conflito('Este animal já está no bloco selecionado.');
}

export async function criarAtendimento(tx, dados) {
  const { clienteId, animalId, intervalo, blocoHorarioId, servicoIds, statusInicial, ...campos } = dados;
  const animal = await tx.animal.findUnique({ where: { id: animalId } });
  if (!animal) throw ausente('Animal não encontrado.');
  if (clienteId && clienteId !== animal.clienteId) throw conflito('O animal pertence a outro cliente.');
  const bloco = await blocoDestino(tx, { intervalo, blocoHorarioId });
  await verificarAnimal(tx, bloco.id, animalId);
  const servicos = await snapshots(tx, servicoIds);
  return tx.atendimento.create({
    data: {
      ...campos, animalId, blocoHorarioId: bloco.id, statusOperacional: statusInicial,
      recebidoEm: statusInicial === 'RECEBIDO' ? new Date() : null,
      servicos: { create: servicos }
    },
    include: atendimentoDetalhes
  });
}

export async function buscarAtendimento(tx, id) {
  const item = await tx.atendimento.findUnique({ where: { id }, include: atendimentoDetalhes });
  if (!item) throw ausente('Atendimento não encontrado.');
  return item;
}

export async function editarAtendimento(tx, id, dados) {
  const { intervalo, blocoHorarioId, servicoIds, ...campos } = dados;
  const atual = await buscarAtendimento(tx, id);
  if (atual.statusOperacional === 'ENTREGUE') throw conflito('Atendimento entregue só admite correção financeira.');
  if (intervalo || blocoHorarioId) {
    const bloco = await blocoDestino(tx, { intervalo, blocoHorarioId });
    await verificarAnimal(tx, bloco.id, atual.animalId, id);
    campos.blocoHorarioId = bloco.id;
  }
  if (servicoIds) {
    const novos = await snapshots(tx, servicoIds, atual.servicos);
    await tx.atendimentoServico.deleteMany({ where: { atendimentoId: id } });
    campos.servicos = { create: novos };
  }
  return tx.atendimento.update({ where: { id }, data: campos, include: atendimentoDetalhes });
}

export async function removerAtendimento(tx, id) {
  const atual = await buscarAtendimento(tx, id);
  if (atual.statusOperacional !== 'AGUARDANDO') throw conflito('Só é possível remover um animal que ainda está aguardando.');
  return tx.atendimento.delete({ where: { id } });
}

export async function receber(tx, id) {
  const atual = await buscarAtendimento(tx, id);
  if (atual.statusOperacional === 'RECEBIDO') return atual;
  if (atual.statusOperacional !== 'AGUARDANDO') throw conflito('O atendimento já foi entregue.');
  return tx.atendimento.update({
    where: { id }, data: { statusOperacional: 'RECEBIDO', recebidoEm: new Date() },
    include: atendimentoDetalhes
  });
}

export function agenda(data) {
  const dia = diaLocal(data);
  return db.blocoHorario.findMany({
    where: sobreposicao(dia.toJSDate(), dia.plus({ days: 1 }).startOf('day').toJSDate()),
    include: { atendimentos: { include: atendimentoDetalhes, orderBy: { id: 'asc' } } },
    orderBy: { inicio: 'asc' }
  });
}

export function operacional(data) {
  const dia = diaLocal(data);
  const filtro = [
    { bloco: sobreposicao(dia.toJSDate(), dia.plus({ days: 1 }).startOf('day').toJSDate()) }
  ];
  if (dia.toISODate() === hoje()) {
    filtro.push({ statusOperacional: 'RECEBIDO', recebidoEm: { lt: dia.toJSDate() } });
  }
  return db.atendimento.findMany({
    where: { OR: filtro },
    include: { ...atendimentoDetalhes, bloco: true },
    orderBy: [{ bloco: { inicio: 'asc' } }, { id: 'asc' }]
  });
}

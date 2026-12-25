import { DateTime } from 'luxon';
import { ausente, invalido, type Tx } from './db.ts';
import { atendimentoDetalhes } from './agenda.ts';
import { clienteExistente, dividasCliente, resumo, saldosClientes } from './financeiro.ts';
import { diaLocal, fuso } from './validacao.ts';

export async function clientes(tx: Tx, busca?: string) {
  const lista = await tx.cliente.findMany({
    where: busca ? {
      OR: [{ nome: { contains: busca } }, { animais: { some: { nome: { contains: busca } } } }]
    } : {},
    include: { _count: { select: { animais: true } } },
    orderBy: [{ nome: 'asc' }, { id: 'asc' }]
  });
  const saldos = await saldosClientes(tx, lista.map(cliente => cliente.id));
  return lista.map(cliente => ({ ...cliente, ...(saldos.get(cliente.id) ?? resumo([])) }));
}

export async function perfil(tx: Tx, id: number) {
  const cliente = await tx.cliente.findUnique({ where: { id }, include: { animais: { orderBy: { nome: 'asc' } } } });
  if (!cliente) throw ausente('Cliente não encontrado.');
  return { ...cliente, ...resumo(await dividasCliente(tx, id)) };
}

export async function historico(tx: Tx, tipo: 'animal' | 'cliente', id: number, { inicio, fim }: { inicio?: unknown; fim?: unknown }) {
  const animal = tipo === 'animal' ? await tx.animal.findUnique({ where: { id } }) : null;
  if (tipo === 'animal' && !animal) throw ausente('Animal não encontrado.');
  if (tipo === 'cliente') await clienteExistente(tx, id);
  const entregues = await tx.atendimento.findMany({
    where: { statusOperacional: 'ENTREGUE', ...(animal ? { animalId: id } : { animal: { clienteId: id } }) },
    include: atendimentoDetalhes,
    orderBy: [{ entregueEm: 'desc' }, { id: 'desc' }]
  });
  const visitas = entregues.flatMap(({ entregueEm, ...visita }) => entregueEm ? [{ ...visita, entregueEm }] : []);
  const agora = DateTime.now().setZone(fuso);
  const mes = agora.startOf('month').toJSDate();
  const ano = agora.startOf('year').toJSDate();
  const de = inicio ? diaLocal(inicio).toJSDate() : null;
  const ate = fim ? diaLocal(fim).plus({ days: 1 }).startOf('day').toJSDate() : null;
  if (de && ate && de >= ate) throw invalido('O fim do período deve ser igual ou posterior ao início.');
  const porAno: Record<string, number> = {};
  const porMes: Record<string, number> = {};
  for (const visita of visitas) {
    const data = DateTime.fromJSDate(visita.entregueEm, { zone: fuso });
    const chaveAno = data.toFormat('yyyy');
    const chaveMes = data.toFormat('yyyy-MM');
    porAno[chaveAno] = (porAno[chaveAno] ?? 0) + 1;
    porMes[chaveMes] = (porMes[chaveMes] ?? 0) + 1;
  }
  return {
    mes: visitas.filter(visita => visita.entregueEm >= mes).length,
    ano: visitas.filter(visita => visita.entregueEm >= ano).length,
    total: visitas.length, porAno, porMes,
    visitas: visitas.filter(visita => (!de || visita.entregueEm >= de) && (!ate || visita.entregueEm < ate))
  };
}

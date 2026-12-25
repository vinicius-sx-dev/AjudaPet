import { db, mutacao, conflito, type Tx } from './db.ts';
import { estadoDivida, fatosDivida } from './indicadoresFinanceiros.ts';
import { dataBanco, dataCivil, inicioCivil } from './vencimento.ts';

interface Ticket { status?: string; id?: string; details?: { error?: string } }

export async function registrarDispositivo(tx: Tx, _: unknown,
  { instalacao, token, plataforma }: { instalacao: string; token: string; plataforma: 'android' | 'ios' }) {
  const conhecido = await tx.dispositivoPush.findUnique({ where: { token } });
  if (conhecido && conhecido.instalacao !== instalacao) throw conflito('O token pertence a outra instalação.');
  const { id, ativo } = await tx.dispositivoPush.upsert({
    where: { instalacao }, update: { token, plataforma, ativo: true }, create: { token, plataforma, instalacao }
  });
  return { id, ativo };
}

export async function agendarDigest(tx: Tx, agora: Date) {
  const data = dataCivil(agora);
  const inicio = inicioCivil(data);
  if (agora < inicio.plus({ hours: 9 }).toJSDate() || agora >= inicio.plus({ hours: 18 }).toJSDate()) return;
  if (!await tx.alertaInadimplencia.findFirst({ where: { resolvidaEm: null, createdAt: { gte: inicio.toJSDate() } }, select: { id: true } })) return;
  const dispositivos = await tx.dispositivoPush.findMany({ where: { ativo: true }, select: { id: true } });
  if (dispositivos.length) await tx.envioInadimplencia.createMany({ skipDuplicates: true,
    data: dispositivos.map(({ id }) => ({ dispositivoId: id, dataLocal: dataBanco(data), estado: 'PENDENTE', proxima: agora })) });
}

async function temSaldo(agora: Date) {
  const inicio = inicioCivil(dataCivil(agora)).toJSDate();
  let cursor = 0;
  while (true) {
    const alertas = await db.alertaInadimplencia.findMany({
      where: { id: { gt: cursor }, resolvidaEm: null, createdAt: { gte: inicio } },
      include: { divida: { include: fatosDivida } }, orderBy: { id: 'asc' }, take: 50
    });
    const ultimo = alertas.at(-1);
    if (!ultimo) return false;
    if (alertas.some(({ divida }) => estadoDivida(divida, agora).saldo.gt(0))) return true;
    cursor = ultimo.id;
  }
}

export async function entregarDigest(agora: Date, requisitar: (url: string, opcoes: RequestInit) => Promise<Response> = fetch,
  accessToken = process.env.EXPO_PUSH_ACCESS_TOKEN) {
  const inicio = inicioCivil(dataCivil(agora));
  const janela = agora >= inicio.plus({ hours: 9 }).toJSDate() && agora < inicio.plus({ hours: 18 }).toJSDate();
  const planos = await mutacao(async tx => {
    await tx.envioInadimplencia.updateMany({
      where: { estado: 'PENDENTE', dataLocal: { lt: dataBanco(dataCivil(agora)) } }, data: { estado: 'EXPIRADO' }
    });
    const pendentes = await tx.envioInadimplencia.findMany({
      where: { estado: { in: janela ? ['PENDENTE', 'RECIBO'] : ['RECIBO'] }, proxima: { lte: agora } },
      orderBy: { proxima: 'asc' }, take: 20, include: { dispositivo: true }
    });
    for (const envio of pendentes) await tx.envioInadimplencia.update({
      where: { id: envio.id }, data: { proxima: new Date(+agora + 5 * 60_000) }
    });
    return pendentes;
  });
  const cabecalhos = { 'Content-Type': 'application/json', ...(accessToken && { Authorization: 'Bearer ' + accessToken }) };
  for (const envio of planos) {
    const where = { id: envio.id };
    const recibo = envio.estado === 'RECIBO';
    const tentar = envio.tentativas + 1;
    const proxima = new Date(+agora + Math.min(360, 5 * 2 ** Math.min(tentar, 6)) * 60_000);
    let dados: Ticket | undefined;
    let estado = envio.estado;
    let ticket = envio.ticket;
    try {
      const dispositivo = await db.dispositivoPush.findUnique({ where: { id: envio.dispositivoId } });
      if (!dispositivo?.ativo || dispositivo.token !== envio.dispositivo.token ||
          (!recibo && !await temSaldo(new Date()))) {
        estado = 'SUPRIMIDO';
      } else {
        const resposta = await requisitar('https://exp.host/--/api/v2/push/' + (recibo ? 'getReceipts' : 'send'), {
          method: 'POST', headers: cabecalhos, signal: AbortSignal.timeout(7000),
          body: JSON.stringify(recibo ? { ids: [ticket] } : {
            to: dispositivo.token, title: 'AjudaPet', body: 'Há pagamentos em atraso para revisar.',
            channelId: 'pagamentos-atrasados', data: { tela: 'inadimplencia' }
          })
        });
        if (!resposta.ok) throw new Error('Push HTTP');
        const { data: retorno } = await resposta.json() as { data?: Ticket & Record<string, Ticket | undefined> };
        dados = recibo ? retorno?.[ticket ?? ''] : retorno;
        if (dados?.status === 'ok') {
          if (!recibo && !dados.id) throw new Error('Ticket ausente');
          estado = recibo ? 'ENTREGUE' : 'RECIBO';
          ticket = recibo ? ticket : dados.id ?? null;
        } else if (dados?.details?.error === 'DeviceNotRegistered') estado = 'INVALIDO';
        else if (tentar >= 5) estado = 'FALHOU';
      }
    } catch {
      if (tentar >= 5) estado = 'FALHOU';
    }
    await mutacao(async tx => {
      if (estado === 'INVALIDO') await tx.dispositivoPush.updateMany({
        where: { id: envio.dispositivoId, token: envio.dispositivo.token }, data: { ativo: false }
      });
      await tx.envioInadimplencia.update({ where,
        data: { estado, ticket, proxima, tentativas: envio.estado !== estado && estado === 'RECIBO' ? 0 : tentar } });
    });
  }
}

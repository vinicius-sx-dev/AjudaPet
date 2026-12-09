import { db, mutacao } from '../src/db.js';
import { dataBanco, politicaVencimento, vencimentoDe } from '../src/vencimento.js';

const aplicar = process.argv.includes('--aplicar');
let cursor = 0;
const resultado = { modo: aplicar ? 'aplicar' : 'dry-run', revisadas: 0, elegiveis: 0, gravadas: 0, inconsistentes: [] };
try {
  if (aplicar) {
    const banco = new URL(process.env.DATABASE_URL);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(banco.hostname) || !banco.pathname.endsWith('_test')) {
      throw new Error('A gravação do backfill nesta versão exige banco de teste no loopback.');
    }
  }
  while (true) {
    const lote = await db.divida.findMany({ where: { vencimento: null, id: { gt: cursor } },
      include: { atendimento: { select: { entregueEm: true, statusOperacional: true } } }, take: 75, orderBy: { id: 'asc' } });
    if (!lote.length) break;
    cursor = lote.at(-1).id;
    const validas = lote.filter(item => {
      if (item.atendimento.statusOperacional === 'ENTREGUE' && item.atendimento.entregueEm) return true;
      resultado.inconsistentes.push(item.id);
      return false;
    });
    resultado.revisadas += lote.length;
    resultado.elegiveis += validas.length;
    if (aplicar) await mutacao(async tx => {
      for (const item of validas) {
        const { count } = await tx.divida.updateMany({ where: { id: item.id, vencimento: null },
          data: { vencimento: dataBanco(vencimentoDe(item.atendimento.entregueEm)), politicaVencimento } });
        resultado.gravadas += count;
      }
    });
  }
  console.log(JSON.stringify(resultado));
} catch (erro) {
  console.error({ codigo: erro.code ?? erro.name, ...(erro.constructor === Error && { mensagem: erro.message }) });
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}

import { codigoDaFalha, db } from '../src/db.ts';
import { processarInadimplencia } from '../src/inadimplencia.ts';

try {
  const aplicar = process.argv.includes('--aplicar');
  const banco = new URL(process.env.DATABASE_URL ?? '');
  if (aplicar && (!['127.0.0.1', 'localhost', '[::1]'].includes(banco.hostname) || !banco.pathname.endsWith('_test'))) {
    throw new Error('A execução manual com gravação exige banco de teste no loopback.');
  }
  process.env.INADIMPLENCIA_PUSH = '0';
  console.log(await processarInadimplencia(new Date(), { dryRun: !aplicar }));
} catch (erro) {
  console.error({ codigo: codigoDaFalha(erro) });
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}

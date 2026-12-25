import { iniciarInadimplencia } from './inadimplencia.ts';
import { criarApp } from './app.ts';
import { iniciarRecorrencias } from './recorrencias.ts';
import { codigoDaFalha, db } from './db.ts';

try {
  if (!process.env.DATABASE_URL?.startsWith('mysql://')) throw new Error('DATABASE_URL deve indicar um banco MySQL.');
  const porta = Number(process.env.PORT || 4000);
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) throw new Error('PORT inválida.');
  const proxies = Number(process.env.TRUST_PROXY || 0);
  if (!Number.isInteger(proxies) || proxies < 0 || proxies > 5) throw new Error('TRUST_PROXY deve ser o número de proxies, de 0 a 5.');
  const app = criarApp({ segredo: process.env.JWT_SECRET ?? '', proxies });
  await db.$connect();
  const pararRecorrencias = process.env.RECORRENCIAS_WORKER === '0' ? async () => {} : iniciarRecorrencias();
  const pararInadimplencia = process.env.INADIMPLENCIA_WORKER === '1' ? iniciarInadimplencia() : async () => {};
  const pararWorkers = () => Promise.all([pararRecorrencias(), pararInadimplencia()]);
  const servidor = app.listen(porta, '0.0.0.0', () => console.log(`AjudaPet na porta ${porta}.`));
  servidor.on('error', (erro: NodeJS.ErrnoException) => {
    console.error({ evento: 'listen', codigo: erro.code });
    process.exitCode = 1;
    void pararWorkers().then(() => db.$disconnect());
  });
  for (const sinal of ['SIGINT', 'SIGTERM']) {
    process.once(sinal, () => servidor.close(async () => { await pararWorkers(); await db.$disconnect(); }));
  }
} catch (erro) {
  console.error({ evento: 'inicializacao', diagnostico: codigoDaFalha(erro),
    ...(erro instanceof Error && erro.constructor === Error && { mensagem: erro.message }) });
  process.exitCode = 1;
  await db.$disconnect();
}

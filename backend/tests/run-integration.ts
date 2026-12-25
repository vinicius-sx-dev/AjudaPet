import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

function bancoTeste(dados) {
  if (!dados) throw new Error('Defina TEST_DATABASE_URL para um banco MySQL local exclusivo.');
  const url = new URL(dados);
  if (url.protocol !== 'mysql:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || !/^\/[a-z][a-z0-9_]*_test$/.test(url.pathname) || url.search || url.hash) {
    throw new Error('O banco de testes deve estar no loopback e o nome deve terminar em _test.');
  }
  if (process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname.toLowerCase() === url.pathname) {
    throw new Error('Use nomes diferentes no banco da aplicação e no banco de testes.');
  }
  return url.href;
}

try {
  const env = {
    ...process.env,
    DATABASE_URL: bancoTeste(process.env.TEST_DATABASE_URL),
    INADIMPLENCIA_PUSH: '0',
    GOOGLE_MAPS_API_KEY: '',
    ADMIN_LOGIN: 'administrador-teste',
    ADMIN_PASSWORD: 'fixture-ajudapet-sem-dados-reais',
    JWT_SECRET: randomBytes(32).toString('hex')
  };
  const executar = (...args) => execFileSync(process.execPath, args, { stdio: 'inherit', env });
  const prisma = fileURLToPath(new URL('../node_modules/prisma/build/index.js', import.meta.url));
  executar(prisma, 'migrate', 'deploy');
  executar('prisma/seed.ts');
  executar('prisma/seed.ts');
  executar('--test', '--test-concurrency=1', 'tests/api.integration.ts', 'tests/gestao.integration.ts', 'tests/rotas.integration.ts',
    'tests/verificacao.integration.ts');
} catch (erro) {
  if (!erro.status) console.error(erro.message);
  process.exitCode = erro.status || 1;
}

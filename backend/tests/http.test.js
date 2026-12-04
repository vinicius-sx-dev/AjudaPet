import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';
import { criarApp } from '../src/app.js';
import { db } from '../src/db.js';

const segredo = 'fixture-segredo-apenas-testes-unitarios';
const logs = [];
const app = criarApp({ segredo, log: { info: item => logs.push(item), error: item => logs.push(item) } });
const token = jwt.sign({ sub: '1' }, segredo, { issuer: 'ajudapet', expiresIn: '1h' });
let servidor;
let base;
before(async () => {
  servidor = app.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  base = 'http://127.0.0.1:' + servidor.address().port;
});
after(async () => {
  await new Promise(resolve => servidor.close(resolve));
  await db.$disconnect();
});
function substituir(t, objeto, campo, executar) {
  const original = objeto[campo];
  objeto[campo] = executar;
  t.after(() => { objeto[campo] = original; });
}
async function consultar(rota, opcoes = {}) {
  const resposta = await fetch(base + rota, { ...opcoes, headers: { Authorization: 'Bearer ' + token, ...opcoes.headers } });
  return { status: resposta.status, corpo: await resposta.json() };
}
test('aplicação rejeita segredo ausente ou curto', () => {
  assert.throws(() => criarApp(), /JWT_SECRET/);
  assert.throws(() => criarApp({ segredo: 'curto' }), /JWT_SECRET/);
});
test('falha inesperada retorna erro sanitizado e registra código técnico', async t => {
  substituir(t, db.servico, 'findMany', async () => { throw Object.assign(new Error('senha=segredo'), { code: 'DB_FIXTURE' }); });
  const resultado = await consultar('/servicos');
  assert.equal(resultado.status, 500);
  assert.equal(resultado.corpo.erro.codigo, 'ERRO_INTERNO');
  assert.equal(logs.at(-2)?.codigo ?? logs.find(item => item.codigo === 'DB_FIXTURE')?.codigo, 'DB_FIXTURE');
  assert.ok(!JSON.stringify([...logs, resultado]).includes('senha=segredo'));
});
for (const [codigo, status] of [['P2025', 404], ['P2002', 409], ['P2003', 409]]) {
  test('erro Prisma ' + codigo + ' mapeia status ' + status, async t => {
    substituir(t, db.servico, 'findMany', async () => { throw { code: codigo }; });
    assert.equal((await consultar('/servicos')).status, status);
  });
}
test('login sem seed retorna diagnóstico acionável', async t => {
  substituir(t, db.administrador, 'findUnique', async () => null);
  const resultado = await consultar('/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: 'fixture', senha: 'fixture' })
  });
  assert.equal(resultado.status, 503);
  assert.equal(resultado.corpo.erro.codigo, 'INICIALIZACAO');
  assert.ok(logs.some(item => item.codigo === 'ADMIN_SEM_SEED'));
});

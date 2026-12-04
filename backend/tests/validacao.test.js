import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diaLocal, dinheiro, intervalo, telefone } from '../src/validacao.js';

test('data local de São Paulo convertida em UTC, incluindo mudança histórica de horário', () => {
  assert.equal(diaLocal('2026-12-03').toUTC().toISO(), '2026-12-03T03:00:00.000Z');
  const dia = diaLocal('2018-11-04');
  assert.equal(dia.toUTC().toISO(), '2018-11-04T03:00:00.000Z');
  assert.equal(dia.plus({ days: 1 }).startOf('day').toUTC().toISO(), '2018-11-05T02:00:00.000Z');
  assert.throws(() => diaLocal('2026-02-30'));
});

test('intervalo exige offset explícito e aceita cruzar meia-noite', () => {
  const inicio = '2026-12-05T23:59:00-03:00';
  const fim = '2026-12-06T00:05:00-03:00';
  assert.equal(intervalo.parse({ inicio, fim }).fim.toISOString(), '2026-12-06T03:05:00.000Z');
  assert.equal(intervalo.safeParse({ inicio: fim, fim: inicio }).success, false);
  assert.equal(intervalo.safeParse({ inicio: inicio.slice(0, -6), fim }).success, false);
});

test('valida decimal de duas casas, formato internacional e limites', () => {
  assert.equal(telefone.parse('+55 (41) 90000-0000'), '5541900000000');
  assert.equal(telefone.safeParse('0000').success, false);
  assert.equal(dinheiro.parse('9999999999.99'), '9999999999.99');
  for (const valor of [-1, '1', '1.001', '-0.01', '10000000000.00']) {
    assert.equal(dinheiro.safeParse(valor).success, false);
  }
});

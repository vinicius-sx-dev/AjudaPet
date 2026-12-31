import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calcularPreco, configuracaoPreco, estimarVidaUtil, pedidoPreco } from '../src/precificacao.ts';

const config = configuracaoPreco.parse({
  horas: 100, margem: 20, minimo: 0, arredondamento: 0,
  custos: [{ nome: 'Salário', categoria: 'Salário', mensal: 180000 }],
  equipamentos: [{ nome: 'Secador', preco: 120000, meses: 12 }],
  produtos: { P: 300, M: 500, G: 800 },
  minutosLavagem: { P: 10, M: 15, G: 20 },
  servicos: { 1: { P: 20, M: 30, G: 40 } }
});
const pedido = pedidoPreco.parse({
  animalId: 1, servicoIds: [1],
  dados: { porte: 'M', lavagens: 2, minutos: null, comportamento: 'Inquieto', adicional: 500, desconto: 100 }
});

test('atualiza a mesma cotação quando os custos cadastrados sobem', () => {
  assert.deepEqual(calcularPreco(config, pedido), { minutos: 60, custoHora: '19.00', sugerido: '40.25' });
  const aumentos = {
    ...config, custos: [{ ...config.custos[0], mensal: 230000 }],
    produtos: { ...config.produtos, M: 700 }
  };
  assert.deepEqual(calcularPreco(aumentos, pedido), { minutos: 60, custoHora: '24.00', sugerido: '51.50' });
});

test('aceita tempo total informado e aplica piso e arredondamento', () => {
  const cotacao = calcularPreco({ ...config, servicos: {}, minimo: 4200, arredondamento: 500 },
    { ...pedido, dados: { ...pedido.dados, minutos: 45 } });
  assert.deepEqual(cotacao, { minutos: 45, custoHora: '19.00', sugerido: '45.00' });
  assert.throws(() => calcularPreco({ ...config, servicos: {} }, pedido), /Configure o tempo/);
});

test('Gemini sugere vida útil sem enviar pesquisa ou dados de clientes', async t => {
  const chave = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'chave-de-teste';
  t.after(() => {
    if (chave === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = chave;
  });
  const fetch = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const corpo = JSON.parse(String(init.body));
    assert.equal(corpo.tools, undefined);
    assert.deepEqual(corpo.contents, [{ parts: [{ text: 'Secador profissional' }] }]);
    return Response.json({
      candidates: [{ content: { parts: [{ text: '{"meses":36,"justificativa":"Depende da manutenção."}' }] } }]
    });
  });
  assert.deepEqual(await estimarVidaUtil('Secador profissional'), { meses: 36, justificativa: 'Depende da manutenção.' });
  assert.equal(fetch.mock.callCount(), 1);
});

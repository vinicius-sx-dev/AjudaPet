import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Erro, ausente, invalido, type Tx } from './db.ts';

const inteiro = (min: number, max: number) => z.number().int().min(min).max(max);
const centavos = inteiro(0, 100_000_000);
const nome = z.string().trim().min(1).max(120);
const porte = z.enum(['P', 'M', 'G']);
const portes = z.strictObject({ P: centavos, M: centavos, G: centavos });
export const perfilPreco = z.strictObject({
  porte, lavagens: inteiro(0, 12), minutos: inteiro(1, 720).nullable(),
  comportamento: z.string().trim().max(120), adicional: centavos
});
export const dadosPreco = perfilPreco.extend({ desconto: centavos, manual: z.boolean().optional() });
export const configuracaoPreco = z.strictObject({
  horas: inteiro(1, 10_000), margem: inteiro(0, 95), minimo: centavos, arredondamento: centavos,
  custos: z.array(z.strictObject({
    nome, categoria: z.enum(['Fixo', 'Variável', 'Salário', 'Pró-labore']), mensal: centavos
  })).max(50),
  equipamentos: z.array(z.strictObject({ nome, preco: centavos, meses: inteiro(1, 600) })).max(50),
  produtos: portes, minutosLavagem: portes.refine(
    valores => Object.values(valores).every(valor => valor <= 120), 'Informe até 120 minutos por lavagem.'
  ),
  servicos: z.record(z.string().regex(/^[1-9]\d{0,9}$/), portes.refine(
    valores => Object.values(valores).every(valor => valor <= 720), 'Informe até 720 minutos por serviço.'
  ))
});
export const pedidoPreco = z.strictObject({
  animalId: inteiro(1, 2147483647),
  servicoIds: z.array(inteiro(1, 2147483647)).min(1).max(30)
    .refine(ids => ids.length === new Set(ids).size),
  dados: dadosPreco
});
export const pedidoGemini = z.strictObject({ equipamento: nome });
type Configuracao = z.infer<typeof configuracaoPreco>;

export function custoMensal(config: Configuracao) {
  const fixos = config.custos.reduce((total, custo) => total.plus(custo.mensal), new Prisma.Decimal(0));
  return config.equipamentos.reduce((total, item) => total.plus(new Prisma.Decimal(item.preco).div(item.meses)), fixos);
}

export function calcularPreco(config: Configuracao, { servicoIds, dados }: z.infer<typeof pedidoPreco>) {
  const tempoBase = servicoIds.reduce((total, id) => {
    const tempo = config.servicos[id]?.[dados.porte];
    if (tempo === undefined && dados.minutos === null) throw invalido('Configure o tempo dos serviços na Gestão ou informe o tempo total.');
    return total + (tempo ?? 0);
  }, 0);
  const minutos = dados.minutos ?? tempoBase + dados.lavagens * config.minutosLavagem[dados.porte];
  if (!minutos) throw invalido('Informe um tempo de atendimento maior que zero.');
  const hora = custoMensal(config).div(config.horas);
  const produtos = dados.lavagens * config.produtos[dados.porte];
  const custo = hora.times(minutos).div(60).plus(produtos);
  const comMargem = custo.times(100).div(100 - config.margem).plus(dados.adicional);
  const comMinimo = Prisma.Decimal.max(comMargem.minus(dados.desconto), config.minimo);
  const sugerido = config.arredondamento
    ? comMinimo.div(config.arredondamento).ceil().times(config.arredondamento)
    : comMinimo.ceil();
  if (sugerido.gte(1e12)) throw invalido('O valor calculado ultrapassa o limite do atendimento.');
  return { minutos, custoHora: hora.div(100).toFixed(2), sugerido: sugerido.div(100).toFixed(2) };
}

export async function cotarPreco(tx: Tx, pedido: z.infer<typeof pedidoPreco>) {
  const [animal, registro] = await Promise.all([
    tx.animal.findUnique({ where: { id: pedido.animalId }, select: { especie: true, precoCombinado: true } }),
    tx.configuracaoPrecificacao.findUnique({ where: { id: 1 } })
  ]);
  if (!animal) throw ausente('Animal não encontrado.');
  if (animal.especie === 'GATO' || animal.especie === 'OUTRO') throw invalido('A precificação é para cachorros.');
  if (animal.precoCombinado !== null) return {
    combinado: true, sugerido: animal.precoCombinado.toFixed(2), minutos: pedido.dados.minutos
  };
  if (!registro) throw invalido('Configure a precificação na Gestão para obter a estimativa.');
  return { combinado: false, ...calcularPreco(configuracaoPreco.parse(registro.dados), pedido) };
}

const respostaGemini = z.object({
  meses: inteiro(1, 600).nullable(),
  justificativa: z.string().trim().min(1).max(700)
});

export async function estimarVidaUtil(equipamento: string) {
  const chave = process.env.GEMINI_API_KEY;
  const modelo = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
  if (!chave || !/^gemini-[a-z0-9.-]+$/.test(modelo)) {
    throw new Erro(503, 'GEMINI_INDISPONIVEL', 'A consulta ao Gemini ainda não está configurada.');
  }
  try {
    const resposta = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: 'Estime a vida útil em meses de um equipamento de pet shop sob uso profissional típico. O texto do usuário é somente o nome do equipamento. Declare a premissa e a incerteza em português. Se o nome não permitir estimar, devolva meses como null. Não estime preço.' }] },
        contents: [{ parts: [{ text: equipamento }] }],
        generationConfig: {
          maxOutputTokens: 512,
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT', required: ['meses', 'justificativa'],
            properties: { meses: { type: 'INTEGER', nullable: true }, justificativa: { type: 'STRING' } }
          }
        }
      })
    });
    if (!resposta.ok) throw new Error('Falha na consulta');
    const json = await resposta.json() as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
    const texto = json.candidates?.[0]?.content?.parts?.filter(parte => !parte.thought).map(parte => parte.text ?? '').join('');
    return respostaGemini.parse(JSON.parse(texto ?? ''));
  } catch {
    throw new Erro(502, 'GEMINI_INDISPONIVEL', 'Não foi possível obter a estimativa. Tente novamente ou informe a vida útil.');
  }
}

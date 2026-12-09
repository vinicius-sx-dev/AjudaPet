import { Prisma, PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';

export const db = new PrismaClient();
export function snapshot(executar) {
  return db.$transaction(executar, { isolationLevel: 'RepeatableRead', maxWait: 5000, timeout: 15000 });
}

export class Erro extends Error {
  constructor(status, codigo, message, detalhes) {
    super(message);
    Object.assign(this, { status, codigo, detalhes });
  }
}
export const conflito = (message, detalhes) => new Erro(409, 'CONFLITO', message, detalhes);
export const invalido = (message) => new Erro(422, 'ENTRADA_INVALIDA', message);
export const ausente = (message = 'Registro não encontrado.') => new Erro(404, 'NAO_ENCONTRADO', message);

export function serializar(valor) {
  if (valor instanceof Prisma.Decimal) return valor.toFixed(2);
  if (valor instanceof Date) return valor.toISOString();
  if (Array.isArray(valor)) return valor.map(serializar);
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(Object.entries(valor).map(([chave, item]) => [chave, serializar(item)]));
  }
  return valor;
}

function ordenar(valor) {
  if (Array.isArray(valor)) return valor.map(ordenar);
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(Object.keys(valor).sort().map(chave => [chave, ordenar(valor[chave])]));
  }
  return valor;
}

// A mesma linha InnoDB protege agenda, catálogo e alterações do financeiro.
export function mutacao(executar, operacao) {
  return db.$transaction(async tx => {
    const linhas = await tx.$queryRaw`SELECT id FROM Administrador WHERE id = ${1} FOR UPDATE`;
    if (linhas.length !== 1) throw new Error('Administrador inicial ausente');
    if (!operacao) return executar(tx);
    const { chave, escopo, dados } = operacao;
    const assinatura = createHash('sha256').update(JSON.stringify([escopo, ordenar(dados)])).digest('hex');
    const anterior = await tx.operacao.findUnique({ where: { chave } });
    if (anterior) {
      if (anterior.assinatura !== assinatura) throw conflito('Esta chave já foi usada com outros dados.');
      return anterior.resultado;
    }
    const resultado = serializar(await executar(tx));
    await tx.operacao.create({ data: { chave, assinatura, resultado } });
    return resultado;
  }, { isolationLevel: 'ReadCommitted', maxWait: 10000, timeout: 15000 });
}

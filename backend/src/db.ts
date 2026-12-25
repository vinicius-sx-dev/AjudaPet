import { Prisma, PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';

export const db = new PrismaClient();
export type Tx = Prisma.TransactionClient;
export type Decimal = Prisma.Decimal;
export type Log = Pick<Console, 'info' | 'error'>;
export interface Operacao { chave: string; escopo: string; dados: unknown; aoRepetir?: () => void }

export function snapshot<T>(executar: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(executar, { isolationLevel: 'RepeatableRead', maxWait: 5000, timeout: 15000 });
}

export class Erro extends Error {
  status: number;
  codigo: string;
  detalhes: unknown;
  constructor(status: number, codigo: string, message: string, detalhes?: unknown) {
    super(message);
    this.status = status;
    this.codigo = codigo;
    this.detalhes = detalhes;
  }
}
export const conflito = (message: string, detalhes?: unknown) => new Erro(409, 'CONFLITO', message, detalhes);
export const invalido = (message: string) => new Erro(422, 'ENTRADA_INVALIDA', message);
export const ausente = (message: string = 'Registro não encontrado.') => new Erro(404, 'NAO_ENCONTRADO', message);

// Falhas do Prisma, da rede e do Node trazem código ou nome sem um tipo comum.
export function codigoDaFalha(erro: unknown): string {
  const { errorCode, code, name } = (erro ?? {}) as { errorCode?: string; code?: string; name?: string };
  return errorCode ?? code ?? name ?? 'Error';
}

export function serializar(valor: unknown): unknown {
  if (valor instanceof Prisma.Decimal) return valor.toFixed(2);
  if (valor instanceof Date) return valor.toISOString();
  if (Array.isArray(valor)) return valor.map(serializar);
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(Object.entries(valor).map(([chave, item]) => [chave, serializar(item)]));
  }
  return valor;
}

function ordenar(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(ordenar);
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(Object.keys(valor).sort().map(chave => [chave, ordenar((valor as Record<string, unknown>)[chave])]));
  }
  return valor;
}

// A mesma linha InnoDB protege agenda, catálogo e alterações do financeiro.
// Com chave de idempotência, o resultado devolvido é o JSON persistido na mesma transação.
export function mutacao<T>(executar: (tx: Tx) => Promise<T>): Promise<T>;
export function mutacao(executar: (tx: Tx) => Promise<unknown>, operacao?: Operacao): Promise<unknown>;
export function mutacao(executar: (tx: Tx) => Promise<unknown>, operacao?: Operacao): Promise<unknown> {
  return db.$transaction(async tx => {
    const linhas = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM Administrador WHERE id = ${1} FOR UPDATE`;
    if (linhas.length !== 1) throw new Error('Administrador inicial ausente');
    if (!operacao) return executar(tx);
    const { chave, escopo, dados, aoRepetir } = operacao;
    const assinatura = createHash('sha256').update(JSON.stringify([escopo, ordenar(dados)])).digest('hex');
    const anterior = await tx.operacao.findUnique({ where: { chave } });
    if (anterior) {
      if (anterior.assinatura !== assinatura) throw conflito('Esta chave já foi usada com outros dados.');
      aoRepetir?.();
      return anterior.resultado;
    }
    const resultado = serializar(await executar(tx)) as Prisma.InputJsonValue;
    await tx.operacao.create({ data: { chave, assinatura, resultado } });
    return resultado;
  }, { isolationLevel: 'ReadCommitted', maxWait: 10000, timeout: 15000 });
}

import { Prisma, type TipoMovimentacao } from '@prisma/client';

export const Decimal = Prisma.Decimal;
export type Decimal = Prisma.Decimal;

export interface MovimentoFato {
  tipo: TipoMovimentacao; createdAt: Date; estornadaEm: Date | null; referenciaOriginalId: number | null;
}
export interface AbatimentoFato { id: number; createdAt: Date; valor: Decimal; movimentacao: MovimentoFato }
export interface DividaFato {
  valorOriginal: Decimal;
  ajustes: { id: number; createdAt: Date; valorPosterior: Decimal }[];
  abatimentos: AbatimentoFato[];
}

export const zero = new Decimal(0);
export const somar = (valores: Decimal[]): Decimal => valores.reduce((total, valor) => total.plus(valor), zero);
export const ativoNoCorte = (movimento: Pick<MovimentoFato, 'createdAt' | 'estornadaEm'>, corte: Date): boolean =>
  movimento.createdAt < corte && (!movimento.estornadaEm || movimento.estornadaEm >= corte);

export function estadoDivida(divida: DividaFato, corte: Date) {
  const ajustes = divida.ajustes.filter(item => item.createdAt < corte);
  const valor = ajustes.at(-1)?.valorPosterior ?? divida.valorOriginal;
  const abatimentos = divida.abatimentos.filter(item =>
    item.createdAt < corte && ativoNoCorte(item.movimentacao, corte));
  const pagamentos = somar(abatimentos.filter(item => item.movimentacao.tipo === 'PAGAMENTO').map(item => item.valor));
  const compensacoes = somar(abatimentos.filter(item => item.movimentacao.tipo === 'COMPENSACAO').map(item => item.valor));
  return { valor, pagamentos, compensacoes, abatimentos, saldo: valor.minus(pagamentos).minus(compensacoes) };
}

export const fatosDivida = {
  ajustes: {
    select: { id: true, createdAt: true, valorPosterior: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
  },
  abatimentos: {
    select: {
      id: true, createdAt: true, valor: true,
      movimentacao: { select: { id: true, tipo: true, createdAt: true, estornadaEm: true, referenciaOriginalId: true } }
    }
  }
} satisfies Prisma.DividaSelect;

export function caixa(movimentos: (MovimentoFato & { valor: Decimal })[], inicio: Date, fim: Date) {
  const dentro = (data: Date | null) => data && data >= inicio && data < fim;
  const entradas = movimentos.filter(item => item.tipo === 'PAGAMENTO');
  const bruto = somar(entradas.filter(item => !item.referenciaOriginalId && dentro(item.createdAt)).map(item => item.valor));
  const substituicoes = somar(entradas.filter(item => item.referenciaOriginalId && dentro(item.createdAt)).map(item => item.valor));
  const estornos = somar(entradas.filter(item => dentro(item.estornadaEm)).map(item => item.valor));
  const correcaoLiquida = substituicoes.minus(estornos);
  return { bruto, substituicoes, estornos, correcaoLiquida, liquido: bruto.plus(correcaoLiquida) };
}

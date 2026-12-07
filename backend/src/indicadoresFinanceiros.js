import { Prisma } from '@prisma/client';

export const Decimal = Prisma.Decimal;
export const zero = new Decimal(0);
export const somar = valores => valores.reduce((total, valor) => total.plus(valor), zero);
export const ativoNoCorte = (movimento, corte) =>
  movimento.createdAt < corte && (!movimento.estornadaEm || movimento.estornadaEm >= corte);

export function estadoDivida(divida, corte) {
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
};

export function caixa(movimentos, inicio, fim) {
  const dentro = data => data && data >= inicio && data < fim;
  const entradas = movimentos.filter(item => item.tipo === 'PAGAMENTO');
  const bruto = somar(entradas.filter(item => !item.referenciaOriginalId && dentro(item.createdAt)).map(item => item.valor));
  const substituicoes = somar(entradas.filter(item => item.referenciaOriginalId && dentro(item.createdAt)).map(item => item.valor));
  const estornos = somar(entradas.filter(item => dentro(item.estornadaEm)).map(item => item.valor));
  const correcaoLiquida = substituicoes.minus(estornos);
  return { bruto, substituicoes, estornos, correcaoLiquida, liquido: bruto.plus(correcaoLiquida) };
}

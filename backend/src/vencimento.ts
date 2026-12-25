import { DateTime } from 'luxon';
import type { Decimal } from './db.ts';
import { fuso, iso } from './validacao.ts';

export const politicaVencimento = 'mes-civil-v1';
export const dataCivil = (data: Date): string => iso(DateTime.fromJSDate(data, { zone: fuso }));
export const inicioCivil = (data: string): DateTime => DateTime.fromISO(data, { zone: fuso }).startOf('day');
export const vencimentoDe = (entrega: Date): string => iso(DateTime.fromJSDate(entrega, { zone: fuso }).plus({ months: 1 }));
export const dataBanco = (civil: string): Date => new Date(civil + 'T00:00:00.000Z');
export const civilBanco = (data: Date | null | undefined): string | undefined => data?.toISOString().slice(0, 10);

export function classificarDivida(vencimento: string, saldo: Decimal, instante: Date) {
  const dias = Math.max(0, inicioCivil(dataCivil(instante)).diff(inicioCivil(vencimento), 'days').days);
  const situacao = saldo.lte(0) ? 'QUITADO' : dias >= 7 ? 'INADIMPLENTE' : dias ? 'VENCIDO' : 'A_VENCER';
  return { dias, situacao };
}

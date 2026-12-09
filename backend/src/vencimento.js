import { DateTime } from 'luxon';
import { fuso } from './validacao.js';

export const politicaVencimento = 'mes-civil-v1';
export const dataCivil = data => DateTime.fromJSDate(data, { zone: fuso }).toISODate();
export const inicioCivil = data => DateTime.fromISO(data, { zone: fuso }).startOf('day');
export const vencimentoDe = entrega => DateTime.fromJSDate(entrega, { zone: fuso }).plus({ months: 1 }).toISODate();
export const dataBanco = civil => new Date(civil + 'T00:00:00.000Z');
export const civilBanco = data => data?.toISOString().slice(0, 10);

export function classificarDivida(vencimento, saldo, instante) {
  const dias = Math.max(0, inicioCivil(dataCivil(instante)).diff(inicioCivil(vencimento), 'days').days);
  const situacao = saldo.lte(0) ? 'QUITADO' : dias >= 7 ? 'INADIMPLENTE' : dias ? 'VENCIDO' : 'A_VENCER';
  return { dias, situacao };
}

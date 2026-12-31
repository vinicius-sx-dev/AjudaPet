import { DateTime } from 'luxon';
import { z } from 'zod';
import { dadosPreco } from './precificacao.ts';
import { invalido } from './db.ts';

export const fuso = 'America/Sao_Paulo';
export const iso = (data: DateTime): string => {
  const valor = data.toISODate();
  if (!valor) throw invalido('Data inválida.');
  return valor;
};
export const hoje = (): string => iso(DateTime.now().setZone(fuso));
export const id = z.number().int().min(1).max(2147483647);
export const texto = (limite = 120) => z.string().trim().min(1).max(limite);
export const obs = z.string().trim().max(2000).nullable().optional();
export const dinheiro = z.string().regex(/^(0|[1-9]\d{0,9})\.\d{2}$/, 'Use valor decimal com duas casas.');
export const objeto = z.strictObject;
export const telefone = z.string().trim().max(40)
  .regex(/^\+?[\d ()-]+$/)
  .transform(valor => valor.replace(/\D/g, ''))
  .pipe(z.string().regex(/^[1-9]\d{7,14}$/, 'Informe o telefone internacional com DDI e DDD.'));
const instante = z.iso.datetime({ offset: true }).transform(valor => new Date(valor));
export const intervalo = objeto({ inicio: instante, fim: instante })
  .refine(({ inicio, fim }) => inicio < fim, 'O fim deve ser posterior ao início.');
const destino = {
  blocoHorarioId: id.optional(),
  intervalo: intervalo.optional()
};
const camposAtendimento = {
  ...destino,
  servicoIds: z.array(id).min(1).refine(ids => new Set(ids).size === ids.length),
  valorPrevisto: dinheiro,
  dadosPreco: dadosPreco.optional(),
  salvarPerfilPreco: z.boolean().optional(),
  modalidadeRetirada: z.enum(['PETSHOP', 'PROPRIETARIO']),
  modalidadeDevolucao: z.enum(['PETSHOP', 'PROPRIETARIO']),
  observacoes: obs
};
export const novoAtendimento = objeto({
  ...camposAtendimento, animalId: id, clienteId: id.optional(),
  statusInicial: z.enum(['AGUARDANDO', 'RECEBIDO']).default('AGUARDANDO')
}).refine(dados => Boolean(dados.blocoHorarioId) !== Boolean(dados.intervalo), 'Escolha um bloco ou um intervalo.');
export const editarAtendimento = objeto({ ...camposAtendimento, revisaoEsperada: instante }).partial()
  .refine(dados => !(dados.blocoHorarioId && dados.intervalo), 'Escolha somente um destino.');

export type Intervalo = z.infer<typeof intervalo>;
export type NovoAtendimento = z.infer<typeof novoAtendimento>;
export type EdicaoAtendimento = z.infer<typeof editarAtendimento>;

export function diaLocal(valor: unknown = hoje()): DateTime<true> {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) throw invalido('Informe a data como AAAA-MM-DD.');
  const dia = DateTime.fromISO(valor, { zone: fuso });
  if (!dia.isValid || dia.year < 1000) throw invalido('Data inválida.');
  return dia.startOf('day');
}

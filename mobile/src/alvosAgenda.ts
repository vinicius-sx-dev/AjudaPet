import { instante } from './formatos';
import type { Atendimento, Bloco, Intervalo } from './tipos';

export type Alvo = { id: string } & ({ bloco: Bloco; inicio?: undefined; fim?: undefined } | (Intervalo & { bloco?: undefined }));
export type Arraste = { id: string } & (
  { tipo: 'bloco'; bloco: Bloco; pai?: undefined; item?: undefined }
  | { tipo: 'animal'; item: Atendimento; pai: string; bloco?: undefined });
export interface Intencao {
  acao?: 'livre' | 'animal' | 'troca'; texto?: string; esperados?: Bloco[]; adjacentes?: boolean; horarios?: Record<number, Intervalo>;
}

function inicioLocal(dia: string): string {
  try {
    return instante(dia + ' 00:00');
  } catch {
    return instante(dia + ' 01:00');
  }
}

function limitesDia(dia: string): [string, string] {
  const inicio = inicioLocal(dia);
  const proximo = new Date(dia + 'T12:00:00Z');
  proximo.setUTCDate(proximo.getUTCDate() + 1);
  return [inicio, inicioLocal(proximo.toISOString().slice(0, 10))];
}

function datasDosAlvos(blocos: Bloco[], dia: string): Alvo[] {
  const [inicio, fim] = limitesDia(dia);
  const itens: Alvo[] = [];
  let cursor = inicio;
  for (const bloco of blocos) {
    if (bloco.inicio > cursor) itens.push({ id: 'livre-' + cursor, inicio: cursor, fim: bloco.inicio });
    itens.push({ id: 'bloco-' + bloco.id, bloco });
    if (bloco.fim > cursor) cursor = bloco.fim;
  }
  if (cursor < fim) itens.push({ id: 'livre-' + cursor, inicio: cursor, fim });
  return itens;
}

function destinoValido(arraste: Arraste | null | undefined, alvo: Alvo | null | undefined): boolean {
  if (!arraste || !alvo) return false;
  const { bloco } = alvo;
  if (!bloco) return true;
  return arraste.tipo === 'animal' && arraste.item.blocoHorarioId !== bloco.id
    && !bloco.atendimentos.some(atendimento => atendimento.animalId === arraste.item.animalId);
}

function intencao(arraste: Arraste | null, alvo: Alvo | null, blocos: Bloco[], dia: string, trocaExplicita: boolean): Intencao {
  if (!arraste || !alvo || arraste.id === alvo.id) return {};
  const { bloco: ocupado } = alvo;
  if (!ocupado) return { acao: 'livre', texto: 'Mover para o horário disponível' };
  if (arraste.tipo === 'animal') {
    if (arraste.item.blocoHorarioId === ocupado.id) return {};
    return destinoValido(arraste, alvo)
      ? { acao: 'animal', texto: 'Mover animal para este horário' }
      : { texto: 'Este animal já está neste horário.' };
  }
  if (!trocaExplicita) return { texto: 'Horário ocupado. Aponte para o centro do bloco para trocar.' };
  const selecionados = blocos.filter(bloco => bloco.id === arraste.bloco.id || bloco.id === ocupado.id);
  if (selecionados.length !== 2) return {};
  if (selecionados.some(bloco => bloco.atendimentos.some(item => item.statusOperacional === 'ENTREGUE'))) {
    return { texto: 'Um dos horários contém atendimento finalizado.' };
  }

  const [a, b] = selecionados;
  const aInicio = Date.parse(a.inicio);
  const aDuracao = Date.parse(a.fim) - aInicio;
  const bInicio = Date.parse(b.inicio);
  const bDuracao = Date.parse(b.fim) - bInicio;
  const adjacentes = blocos.indexOf(b) === blocos.indexOf(a) + 1;
  const novoA = adjacentes ? Date.parse(b.fim) - aDuracao : bInicio;
  const novoFimB = aInicio + bDuracao;
  const novoFimA = novoA + aDuracao;
  const outros = blocos.filter(bloco => !selecionados.includes(bloco));
  const [inicioDia, fimDia] = limitesDia(dia).map(valor => Date.parse(valor));
  if (novoFimB > novoA || aInicio < inicioDia || novoFimA > fimDia || outros.some(bloco => {
    const inicio = Date.parse(bloco.inicio);
    const fim = Date.parse(bloco.fim);
    return (aInicio < fim && novoFimB > inicio) || (novoA < fim && novoFimA > inicio);
  })) return { texto: 'Um dos horários não cabe no espaço disponível para a troca.' };

  const iso = (valor: number): string => new Date(valor).toISOString();
  return {
    acao: 'troca', texto: 'Trocar horários', esperados: selecionados, adjacentes,
    horarios: {
      [a.id]: { inicio: iso(novoA), fim: iso(novoFimA) },
      [b.id]: { inicio: iso(aInicio), fim: iso(novoFimB) }
    }
  };
}

export { datasDosAlvos, destinoValido, intencao };

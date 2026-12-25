export type Aba = 'Agenda' | 'Operacional' | 'Clientes' | 'Gestão' | 'Ajuda';

// Só um movimento claramente horizontal conta, para não disputar a rolagem nem o arraste das alças.
export const gestoHorizontal = (dx: number, dy: number, minimo: number): boolean =>
  Math.abs(dx) >= minimo && Math.abs(dx) > Math.abs(dy) * 2;

export function abaDoGesto(aba: Aba, dx: number, dy: number): Aba | null {
  if (!gestoHorizontal(dx, dy, 60)) return null;
  if (aba === 'Agenda' && dx < 0) return 'Operacional';
  if (aba === 'Operacional' && dx > 0) return 'Agenda';
  return null;
}

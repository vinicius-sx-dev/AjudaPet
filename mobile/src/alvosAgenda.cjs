const { instante } = require('./formatos.cjs');

function datasDosAlvos(blocos, dia) {
  const inicio = instante(dia + ' 00:00');
  const proximo = new Date(dia + 'T12:00:00Z');
  proximo.setUTCDate(proximo.getUTCDate() + 1);
  const fim = instante(proximo.toISOString().slice(0, 10) + ' 00:00');
  const itens = [];
  let cursor = inicio;
  for (const bloco of blocos) {
    if (bloco.inicio > cursor) itens.push({ id: 'livre-' + cursor, inicio: cursor, fim: bloco.inicio });
    itens.push({ id: 'bloco-' + bloco.id, bloco });
    if (bloco.fim > cursor) cursor = bloco.fim;
  }
  if (cursor < fim) itens.push({ id: 'livre-' + cursor, inicio: cursor, fim });
  return itens;
}

function destinoValido(arraste, alvo) {
  if (!arraste || !alvo) return false;
  if (!alvo.bloco) return true;
  return arraste.tipo === 'animal' && arraste.item.blocoHorarioId !== alvo.bloco.id
    && !alvo.bloco.atendimentos.some(atendimento => atendimento.animalId === arraste.item.animalId);
}

module.exports = { datasDosAlvos, destinoValido };

const fuso = 'America/Sao_Paulo';
const formatoLocal = new Intl.DateTimeFormat('sv-SE', {
  timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

function local(valor = new Date()) {
  const partes = Object.fromEntries(formatoLocal.formatToParts(new Date(valor)).map(({ type, value }) => [type, value]));
  return `${partes.year}-${partes.month}-${partes.day} ${partes.hour}:${partes.minute}`;
}

function instante(valor) {
  const texto = valor.trim().replace(/^(\d{2})\/(\d{2})\/(\d{4}) /, '$3-$2-$1 ');
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(texto)) {
    throw new Error('Informe data e hora como DD/MM/AAAA HH:MM.');
  }
  const base = Date.parse(texto.replace(' ', 'T') + ':00Z');
  if (!Number.isFinite(base)) throw new Error('Data ou hora inválida.');
  let utc = base;
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const correspondente = local(utc);
    if (correspondente === texto) return new Date(utc).toISOString();
    utc += base - Date.parse(correspondente.replace(' ', 'T') + ':00Z');
  }
  throw new Error('Essa data e hora não existe no fuso de São Paulo.');
}

function dinheiro(valor) {
  const entrada = String(valor).trim().replace(',', '.');
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(entrada)) throw new Error('Informe um valor válido com até duas casas decimais.');
  const [inteiro, fracao = ''] = entrada.split('.');
  return inteiro.replace(/^0+(?=\d)/, '') + '.' + fracao.padEnd(2, '0');
}

function centavos(valor) {
  return BigInt(valor.replace('.', ''));
}

function decimal(valorEmCentavos) {
  const negativo = valorEmCentavos < 0n;
  const digitos = String(negativo ? -valorEmCentavos : valorEmCentavos).padStart(3, '0');
  return (negativo ? '-' : '') + digitos.slice(0, -2) + '.' + digitos.slice(-2);
}

function reais(valor) {
  const [inteiro, fracao] = String(valor).split('.');
  return 'R$ ' + inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + (fracao ?? '00');
}

const dataBR = dia => dia.split('-').reverse().join('/');
const entradaLocal = valor => valor.replace(/^(\d{4}-\d{2}-\d{2}) /, (_, dia) => dataBR(dia) + ' ');
function dataHora(valor) {
  const [dia, hora] = local(valor).split(' ');
  return dataBR(dia) + ' às ' + hora;
}

function whatsapp(telefone, mensagem) {
  if (!/^[1-9]\d{7,14}$/.test(telefone)) throw new Error('Telefone internacional inválido.');
  return 'https://wa.me/' + telefone + '?text=' + encodeURIComponent(mensagem);
}

function situacao(item) {
  if (item.statusOperacional === 'AGUARDANDO') {
    return item.modalidadeRetirada === 'PETSHOP' ? 'A retirar' : 'Aguardando chegada';
  }
  if (item.statusOperacional === 'RECEBIDO') {
    return item.modalidadeRetirada === 'PETSHOP' ? 'Retirado' : 'Recebido';
  }
  return item.modalidadeDevolucao === 'PETSHOP' ? 'Devolvido' : 'Entregue';
}

module.exports = { local, instante, dinheiro, centavos, decimal, reais, dataBR, entradaLocal, dataHora, whatsapp, situacao };

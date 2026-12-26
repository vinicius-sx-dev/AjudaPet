import { ErroVisivel } from './erros';
import type { Modalidade, Status } from './tipos';

const fuso = 'America/Sao_Paulo';
const formatoLocal = new Intl.DateTimeFormat('sv-SE', {
  timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

function local(valor: string | number | Date = new Date()): string {
  const partes = Object.fromEntries(formatoLocal.formatToParts(new Date(valor)).map(({ type, value }) => [type, value]));
  return `${partes.year}-${partes.month}-${partes.day} ${partes.hour}:${partes.minute}`;
}

function instante(valor: string, campo?: string): string {
  const texto = valor.trim().replace(/^(\d{2})\/(\d{2})\/(\d{4}) /, '$3-$2-$1 ');
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(texto)) {
    throw new ErroVisivel('Informe data e hora como DD/MM/AAAA HH:MM.', { campo });
  }
  const base = Date.parse(texto.replace(' ', 'T') + ':00Z');
  if (!Number.isFinite(base)) throw new ErroVisivel('Informe uma data e hora válidas.', { campo });
  let utc = base;
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const correspondente = local(utc);
    if (correspondente === texto) return new Date(utc).toISOString();
    utc += base - Date.parse(correspondente.replace(' ', 'T') + ':00Z');
  }
  throw new ErroVisivel('Essa data e hora não existe no fuso de São Paulo.', { campo });
}

function dinheiro(valor: string, campo?: string): string {
  const texto = valor.trim();
  const entrada = texto.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(texto) ? texto.replace(/\.(?=\d{3})/g, '').replace(',', '.') : texto;
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(entrada)) throw new ErroVisivel('Informe um valor válido com até duas casas decimais.', { campo });
  const [inteiro, fracao = ''] = entrada.split('.');
  return inteiro.replace(/^0+(?=\d)/, '') + '.' + fracao.padEnd(2, '0');
}

function centavos(valor: string): bigint {
  return BigInt(valor.replace('.', ''));
}

function decimal(valorEmCentavos: bigint): string {
  const negativo = valorEmCentavos < 0n;
  const digitos = String(negativo ? -valorEmCentavos : valorEmCentavos).padStart(3, '0');
  return (negativo ? '-' : '') + digitos.slice(0, -2) + '.' + digitos.slice(-2);
}

function reais(valor: string): string {
  const [inteiro, fracao] = valor.split('.');
  return 'R$ ' + inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + (fracao ?? '00');
}

const dataBR = (dia: string): string => dia.split('-').reverse().join('/');
const digitos = (valor: string, limite: number): string => valor.replace(/\D/g, '').slice(0, limite);
// Quem digita só os números não precisa procurar a barra ou os dois-pontos no teclado.
// Data colada como AAAA-MM-DD também entra na ordem certa.
const mascaraData = (valor: string): string => digitos(valor.trim().replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3$2$1'), 8).replace(/^(\d{2})(\d)/, '$1/$2').replace(/^(\d{2}\/\d{2})(\d)/, '$1/$2');
const mascaraHora = (valor: string): string => digitos(valor, 4).replace(/^(\d{2})(\d)/, '$1:$2');
const mascaraDataHora = (valor: string): string => {
  const numeros = digitos(valor, 12);
  return mascaraData(numeros.slice(0, 8)) + (numeros.length > 8 ? ' ' + mascaraHora(numeros.slice(8)) : '');
};
const mascaraCep = (valor: string): string => digitos(valor, 8).replace(/^(\d{5})(\d)/, '$1-$2');
const mascaraUf = (valor: string): string => valor.replace(/[^a-z]/gi, '').slice(0, 2).toUpperCase();
const mascaraRaio = (valor: string): string => digitos(valor, 3);

const agrupar = (inteiro: string): string => inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
// 60 continua valendo sessenta reais: a vírgula só entra quando a pessoa digita ou apaga centavos.
function mascaraDinheiro(valor: string, anterior = ''): string {
  let entrada = valor.replace(/[^\d.,]/g, '');
  // Um valor colado de uma vez pode vir com ponto decimal, como 60.50.
  const colado = Math.abs(valor.length - anterior.length) > 1 && /^\d+\.\d{1,2}$/.test(entrada);
  if (colado || entrada.endsWith('.')) entrada = entrada.replace(/\.(\d*)$/, ',$1');
  const [parte = '', ...resto] = entrada.split(',');
  const inteiro = parte.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 10);
  if (!resto.length) return agrupar(inteiro);
  return agrupar(inteiro || '0') + ',' + digitos(resto.join(''), 2);
}
const valorEditavel = (valor: string): string => {
  const [inteiro = '', fracao] = valor.split('.');
  return agrupar(inteiro) + (fracao === undefined ? '' : ',' + fracao);
};

// Número brasileiro dispensa o 55. Número de outro país começa com +.
function mascaraTelefone(valor: string): string {
  const numeros = valor.replace(/\D/g, '').slice(0, 15);
  const comDdi = /^\s*55/.test(valor) || /^\s*\+\s*55/.test(valor);
  const brasileiro = comDdi && [12, 13].includes(numeros.length);
  if (/^\s*\+/.test(valor) && !brasileiro) return '+' + numeros;
  const nacional = (brasileiro ? numeros.slice(2) : numeros).slice(0, 11);
  if (nacional.length <= 2) return nacional && '(' + nacional;
  const corte = nacional.length === 11 ? 7 : 6;
  return '(' + nacional.slice(0, 2) + ') ' + nacional.slice(2, corte) + (nacional.length > corte ? '-' + nacional.slice(corte) : '');
}
const telefoneEditavel = (telefone: string): string => telefone && mascaraTelefone('+' + telefone.replace(/\D/g, ''));
function telefoneCompleto(valor: string, campo = 'telefone'): string {
  const numeros = valor.replace(/\D/g, '');
  if (valor.trim().startsWith('+') && /^[1-9]\d{7,14}$/.test(numeros)) return numeros;
  if (/^[1-9]\d(9\d{8}|[2-8]\d{7})$/.test(numeros)) return '55' + numeros;
  throw new ErroVisivel('Informe o WhatsApp com DDD, como (44) 99999-8888. Se for de outro país, comece com +.', { campo });
}

// Entrada de data aceita DD/MM/AAAA ou AAAA-MM-DD e segue para a API sempre como AAAA-MM-DD.
function dataISO(valor: string, campo?: string): string {
  const texto = valor.trim().replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1');
  const data = new Date(texto + 'T12:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto) || Number.isNaN(+data) || data.toISOString().slice(0, 10) !== texto) {
    throw new ErroVisivel('Informe a data como DD/MM/AAAA.', { campo });
  }
  return texto;
}

function somarDias(dia: string, dias: number): string {
  const data = new Date(dia + 'T12:00:00Z');
  data.setUTCDate(data.getUTCDate() + dias);
  return data.toISOString().slice(0, 10);
}

const entradaLocal = (valor: string): string => valor.replace(/^(\d{4}-\d{2}-\d{2}) /, (_, dia: string) => dataBR(dia) + ' ');
function dataHora(valor: string): string {
  const [dia, hora] = local(valor).split(' ');
  return dataBR(dia) + ' às ' + hora;
}

// No próprio dia basta a hora. A data só aparece quando o intervalo cruza a meia-noite.
function faixaHoraria(inicio: string, fim: string, dia: string): string {
  const mostrar = (valor: string): string => {
    const [data = '', hora = ''] = local(valor).split(' ');
    return data === dia ? hora : dataBR(data).slice(0, 5) + ' ' + hora;
  };
  const de = mostrar(inicio);
  const ate = local(fim) === somarDias(dia, 1) + ' 00:00' ? '24:00' : mostrar(fim);
  return de === '00:00' && ate === '24:00' ? 'Dia inteiro' : de + ' – ' + ate;
}

const semana = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const diaSemana = (dia: string): string => semana[new Date(dia + 'T12:00:00Z').getUTCDay()] ?? '';
const contar = (total: number, singular: string, plural: string): string => total + ' ' + (total === 1 ? singular : plural);

function whatsapp(telefone: string, mensagem: string): string {
  if (!/^[1-9]\d{7,14}$/.test(telefone)) throw new ErroVisivel('Confira o WhatsApp do cliente, incluindo DDI e DDD.');
  return 'https://wa.me/' + telefone + '?text=' + encodeURIComponent(mensagem);
}

function situacao(item: { statusOperacional: Status; modalidadeRetirada: Modalidade; modalidadeDevolucao: Modalidade }): string {
  if (item.statusOperacional === 'AGUARDANDO') {
    return item.modalidadeRetirada === 'PETSHOP' ? 'A retirar' : 'Aguardando chegada';
  }
  if (item.statusOperacional === 'RECEBIDO') {
    return item.modalidadeRetirada === 'PETSHOP' ? 'Retirado' : 'Recebido';
  }
  return item.modalidadeDevolucao === 'PETSHOP' ? 'Devolvido' : 'Entregue';
}

export { local, instante, dinheiro, centavos, decimal, reais, dataBR, dataISO, somarDias, mascaraData, mascaraHora, mascaraDataHora, mascaraCep, mascaraUf, mascaraRaio, mascaraDinheiro, mascaraTelefone, telefoneEditavel, telefoneCompleto, valorEditavel, entradaLocal, dataHora, faixaHoraria, diaSemana, contar, whatsapp, situacao };

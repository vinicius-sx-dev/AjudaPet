import Svg, { Circle, Ellipse, G, Path } from 'react-native-svg';
import { cores } from './theme';
import type { Especie } from './tipos';

const cabeca = 'M43 30C52 26.5 63 26.3 71.5 29.8C80 34 84 41 84 50C84 61 78 73 70 85C64 93 57 96.5 52 96.5C46 96.5 40 91 34 83C27 73 24 62 24 52C24 43 28 37 33 34C36 32 40 31 43 30Z';
const mancha = 'M43 30C49 34 52 42 52 50C52 64 44 76 34 83C27 73 24 62 24 52C24 43 28 37 33 34C36 32 40 31 43 30Z';
const orelhaEsquerda = 'M28.5 20L38.5 32.5L33 36L26.5 31C26.5 39 21 43.5 14 43.5C10 43.5 6.5 42 3.5 40L20 26Z';
const orelhaDireita = 'M79 18.5L70.5 30.5L76.5 34L81.5 30C82 37 87 42.5 94 42.5C98 42.5 102 40.5 104.2 38.5C96 33 86 25 79 18.5Z';

function Olho({ x }: { x: number }) {
  return <G>
    <Ellipse cx={x} cy={65} rx={3.4} ry={5.2} fill="#FFFFFF" />
    <Ellipse cx={x} cy={65} rx={2.3} ry={4.1} fill={cores.tinta} />
    <Ellipse cx={x} cy={66} rx={0.9} ry={1.5} fill="#FFFFFF" />
  </G>;
}

function Focinho() {
  return <G>
    <Path d="M40.5 85.5C45 76.5 57 76 63.8 84L52.5 91.5Z" fill={cores.tinta} stroke={cores.tinta} strokeWidth={1} strokeLinejoin="round" />
    <Ellipse cx={57.4} cy={82.8} rx={3.9} ry={1.8} rotation={14} origin="57.4, 82.8" fill="#FFFFFF" />
  </G>;
}

// Versão vetorial do logo do AjudaPet, sem o fundo cinza do arquivo original.
export function Mascote({ tamanho = 64, cor = cores.marca }: { tamanho?: number; cor?: string }) {
  return <Svg width={tamanho} height={tamanho * 82 / 105} viewBox="1 16 105 82" accessible={false}>
    <Path d={orelhaDireita} fill={cor} />
    <Path d={cabeca} fill={cor} />
    <Path d={mancha} fill={cores.tinta} />
    <Path d={orelhaEsquerda} fill={cores.tinta} />
    <Olho x={39.6} /><Olho x={64.7} /><Focinho />
  </Svg>;
}

// Mostra só a espécie. Não varia a pelagem para não sugerir uma aparência errada na hora de identificar o animal.
export function RostoPet({ especie, tamanho = 48 }: { especie?: Especie | null; tamanho?: number }) {
  const claro = cores.marcaBorda;
  if (especie === 'CAO') return <Mascote tamanho={tamanho} cor={claro} />;
  if (especie === 'GATO') return <Svg width={tamanho} height={tamanho * 82 / 105} viewBox="1 16 105 82" accessible={false}>
    <Path d="M52 34C74 34 88 46 88 63C88 82 72 95 52 95C32 95 16 82 16 63C16 46 30 34 52 34Z" fill={claro} />
    <Path d="M87 58L86 19L62 36Z" fill={claro} />
    <Path d="M52 34C54 52 45 66 17 68C12 48 28 34 52 34Z" fill={cores.tinta} />
    <Path d="M17 58L18 19L42 36Z" fill={cores.tinta} />
    <Olho x={35} /><Olho x={69} />
    <Path d="M47.5 76H56.5L52 81.5Z" fill={cores.tinta} stroke={cores.tinta} strokeWidth={1.5} strokeLinejoin="round" />
    <Path d="M52 81.5V85M52 85C50 88 46 88 44 86M52 85C54 88 58 88 60 86M22 78L8 75M22 84L9 87M82 78L96 75M82 84L95 87" stroke={cores.tinta}
      strokeWidth={2} strokeLinecap="round" fill="none" />
  </Svg>;
  return <Svg width={tamanho} height={tamanho * 82 / 105} viewBox="0 0 105 82" accessible={false}>
    <Path d="M52.5 36C66 36 78 52 78 63C78 72 70 74 63 72C58 70.5 47 70.5 42 72C35 74 27 72 27 63C27 52 39 36 52.5 36Z" fill={cores.tinta} />
    <Ellipse cx={24} cy={35} rx={8} ry={11} fill={cores.tinta} /><Ellipse cx={42} cy={18} rx={8.5} ry={12} fill={cores.tinta} />
    <Ellipse cx={63} cy={18} rx={8.5} ry={12} fill={claro} /><Ellipse cx={81} cy={35} rx={8} ry={11} fill={claro} />
  </Svg>;
}

const tracos = {
  agenda: 'M4 9.5H20M8 3V6M16 3V6M5.5 5H18.5A1.5 1.5 0 0 1 20 6.5V19A1.5 1.5 0 0 1 18.5 20.5H5.5A1.5 1.5 0 0 1 4 19V6.5A1.5 1.5 0 0 1 5.5 5ZM8 14H11',
  operacional: 'M9 5.5H20M9 12H20M9 18.5H20M3.5 5.5L4.7 6.7L6.7 4.3M3.5 12L4.7 13.2L6.7 10.8M4.2 18.5H5.5',
  clientes: 'M12 11.5A4 4 0 1 0 12 3.5A4 4 0 0 0 12 11.5ZM4.5 20.5C4.5 16.5 7.5 14.5 12 14.5S19.5 16.5 19.5 20.5',
  gestao: 'M4 20.5H20M7 20.5V13M12 20.5V4.5M17 20.5V9.5',
  ajuda: 'M12 21A9 9 0 1 0 12 3A9 9 0 0 0 12 21ZM9.5 9.5C9.5 8 10.6 7 12 7S14.5 8 14.5 9.4C14.5 11.3 12 11.5 12 13.5M12 16.8V17',
  voltar: 'M14.5 5L7.5 12L14.5 19', avancar: 'M9.5 5L16.5 12L9.5 19', abaixo: 'M5 9.5L12 16.5L19 9.5',
  ajustes: 'M4 7H13M17 7H20M4 17H7M11 17H20M15 9A2 2 0 1 0 15 5A2 2 0 0 0 15 9ZM9 19A2 2 0 1 0 9 15A2 2 0 0 0 9 19Z',
  mais: 'M12 5V19M5 12H19', certo: 'M5 12.5L10 17.5L19.5 7', fechar: 'M6 6L18 18M18 6L6 18',
  arrastar: 'M9 5.5V5.6M9 12V12.1M9 18.5V18.6M15 5.5V5.6M15 12V12.1M15 18.5V18.6',
  buscar: 'M10.5 17A6.5 6.5 0 1 0 10.5 4A6.5 6.5 0 0 0 10.5 17ZM15.5 15.5L20 20',
  repetir: 'M4 12A7.5 7.5 0 0 1 17 6.5L20 9M20 4.5V9H15.5M20 12A7.5 7.5 0 0 1 7 17.5L4 15M4 19.5V15H8.5',
  van: 'M3 16.5V6.5H14V16.5M14 10H18L21 13.5V16.5H19M3 16.5H5M9 16.5H15M7 18.5A2 2 0 1 0 7 14.5A2 2 0 0 0 7 18.5ZM17 18.5A2 2 0 1 0 17 14.5A2 2 0 0 0 17 18.5Z',
  casa: 'M4 11L12 4L20 11M6 9.5V20H18V9.5M10 20V14.5H14V20',
  dinheiro: 'M3 7H21V18H3ZM12 15A2.5 2.5 0 1 0 12 10A2.5 2.5 0 0 0 12 15ZM6.5 12.5V12.6M17.5 12.5V12.6',
  atraso: 'M12 21A9 9 0 1 0 12 3A9 9 0 0 0 12 21ZM12 7.5V12L15 14',
  sino: 'M6 16.5V11A6 6 0 0 1 18 11V16.5L19.5 18H4.5ZM10 20.5H14',
  posicao: 'M8 4H16V10A4 4 0 0 1 8 10ZM8 5.5H4.5C4.5 8.5 6 10 8 10M16 5.5H19.5C19.5 8.5 18 10 16 10M12 14V17.5M8.5 20.5H15.5M10 20.5V17.5H14V20.5',
  fechamento: 'M6 3.5H18V20.5L15 18.5L12 20.5L9 18.5L6 20.5ZM9.5 8H14.5M9.5 12H14.5',
  som: 'M4 9.5V14.5H7.5L12 18.5V5.5L7.5 9.5ZM15.5 9C17 10.5 17 13.5 15.5 15M18 6.5C21 9.5 21 14.5 18 17.5',
  vibrar: 'M8.5 4H15.5V20H8.5ZM4.5 8.5V15.5M19.5 8.5V15.5', sair: 'M10 4H5V20H10M14.5 8L18.5 12L14.5 16M18.5 12H9.5',
  servicos: 'M3 12H21V13.5C21 16.5 19 18.5 16 18.5H8C5 18.5 3 16.5 3 13.5ZM7.5 18.5L6.5 21M16.5 18.5L17.5 21M6 12V5.5A2 2 0 0 1 10 5.5V6.5M8.5 6.5H11.5',
  mensagem: 'M4 5.5H20V16.5H11L7 20.5V16.5H4ZM8 9.5H16M8 12.5H13',
  play: 'M8 5L19 12L8 19Z', local: 'M12 21C16 16.5 18.5 13.5 18.5 10A6.5 6.5 0 0 0 5.5 10C5.5 13.5 8 16.5 12 21ZM12 12A2 2 0 1 0 12 8A2 2 0 0 0 12 12Z'
};
export type NomeIcone = keyof typeof tracos;

export function Icone({ nome, tamanho = 24, cor = cores.texto }: { nome: NomeIcone; tamanho?: number; cor?: string }) {
  return <Svg width={tamanho} height={tamanho} viewBox="0 0 24 24" accessible={false}>
    <Path d={tracos[nome]} stroke={cor} strokeWidth={nome === 'arrastar' ? 2.8 : 2} strokeLinecap="round" strokeLinejoin="round"
      fill={nome === 'play' ? cor : 'none'} />
  </Svg>;
}

// Plaquinha da coleira, usada na barra de abas e nos passos da ajuda.
export function Plaquinha({ tamanho = 40, cor = cores.marca }: { tamanho?: number; cor?: string }) {
  return <Svg width={tamanho} height={tamanho * 1.2} viewBox="0 0 40 48" accessible={false}>
    <Circle cx={20} cy={5.5} r={4} stroke={cor} strokeWidth={2.5} fill="none" />
    <Circle cx={20} cy={28} r={19} fill={cor} />
  </Svg>;
}

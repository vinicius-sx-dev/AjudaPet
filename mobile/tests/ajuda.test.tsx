import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Image } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Ajuda, AjudaAba, TopicoAjuda } from '../src/ajuda';
import { temAjuda, topicos } from '../src/ajudaConteudo';
import { BarraAbas, abas } from '../src/barra';
import { FormBloco } from '../src/formularios';
import { mascaraData, mascaraHora } from '../src/formatos';

const criarApp = () => ({ abrir: jest.fn(), irPara: jest.fn(), requisitar: jest.fn(async () => ({})), concluir: jest.fn(), versao: 0 });

test('a ajuda lista todos os assuntos e cada aba de trabalho tem a sua', () => {
  const app = criarApp();
  const tela = render(<Ajuda app={app} />);
  for (const topico of topicos) expect(tela.getByRole('button', { name: topico.titulo })).toBeTruthy();
  fireEvent.press(tela.getByRole('button', { name: 'Cobrar pelo WhatsApp' }));
  expect(app.abrir).toHaveBeenCalledWith('ajudaTopico', 'Cobrar pelo WhatsApp', { id: 'cobrar' });
  for (const { nome } of abas) expect(temAjuda(nome)).toBe(nome !== 'Ajuda');
});

test('ajuda da aba mostra só os assuntos dela', () => {
  const tela = render(<AjudaAba app={criarApp()} aba="Clientes" />);
  expect(tela.getByRole('button', { name: 'Registrar um pagamento' })).toBeTruthy();
  expect(tela.queryByRole('button', { name: 'Agendar um atendimento' })).toBeNull();
});

test('todo vídeo tem duração, capa e passo a passo escrito, e toda imagem tem descrição', () => {
  const fonte = readFileSync(join(__dirname, '../src/ajudaConteudo.ts'), 'utf8');
  const arquivos = [...fonte.matchAll(/require\('\.\.\/(assets\/ajuda\/[^']+)'\)/g)].map(([, caminho]) => join(__dirname, '..', caminho));
  expect(arquivos.length).toBeGreaterThan(10);
  for (const arquivo of arquivos) expect([arquivo, existsSync(arquivo) && statSync(arquivo).size > 4000]).toEqual([arquivo, true]);
  for (const topico of topicos) {
    expect(topico.passos.length).toBeGreaterThan(2);
    if (topico.video) expect(topico.video.segundos).toBeGreaterThan(5);
    for (const { imagem } of topico.passos) if (imagem) expect(imagem.descricao.length).toBeGreaterThan(20);
  }
});

test('o vídeo só começa quando a pessoa pede e o assunto leva à aba', () => {
  const app = criarApp();
  const { useVideoPlayer } = require('expo-video');
  const tela = render(<TopicoAjuda app={app} id="entregar" />);
  expect(useVideoPlayer).not.toHaveBeenCalled();
  fireEvent.press(tela.getByRole('button', { name: 'Assistir ao vídeo: Receber e entregar um pet' }));
  expect(useVideoPlayer.mock.results[0].value.play).toHaveBeenCalled();
  expect(useVideoPlayer.mock.results[0].value.muted).toBe(true);
  fireEvent.press(tela.getByRole('button', { name: 'Ir para Operacional' }));
  expect(app.irPara).toHaveBeenCalledWith('Operacional');
});

test('falha no vídeo mantém o passo a passo', async () => {
  const { useVideoPlayer } = require('expo-video');
  useVideoPlayer.mockImplementationOnce((arquivo, preparar) => {
    const player = { play() {}, addListener: (_, avisar) => { setTimeout(() => avisar({ status: 'error' }), 0); return { remove() {} }; } };
    preparar(player);
    return player;
  });
  const tela = render(<TopicoAjuda app={criarApp()} id="agendar" />);
  fireEvent.press(tela.getByRole('button', { name: /^Assistir/ }));
  await waitFor(() => expect(tela.getByRole('alert')).toBeTruthy());
  expect(tela.getByLabelText(/^1 de 6/)).toBeTruthy();
});

test('barra anuncia a aba aberta e troca ao toque', () => {
  const trocar = jest.fn();
  const tela = render(<BarraAbas aba="Agenda" trocar={trocar} />);
  expect(tela.getByRole('tab', { name: 'Agenda' })).toBeSelected();
  fireEvent.press(tela.getByRole('tab', { name: 'Ajuda' }));
  expect(trocar).toHaveBeenCalledWith('Ajuda');
});

describe('dia, início e fim', () => {
  async function salvar(tela, app) {
    fireEvent.press(tela.getByText('Salvar bloco'));
    await waitFor(() => expect(app.concluir).toHaveBeenCalled());
    return app.requisitar.mock.calls[0][1].dados;
  }

  test('digitar só números funciona e o fim acompanha o início', async () => {
    expect(mascaraHora('1300')).toBe('13:00');
    expect(mascaraData('25122026')).toBe('25/12/2026');
    const app = criarApp();
    const tela = render(<FormBloco app={app} dia="2026-12-25" />);
    for (const parcial of ['1', '13', '13:0', '13:00']) fireEvent.changeText(tela.getByLabelText('Início'), parcial);
    expect(tela.getByLabelText('Fim').props.value).toBe('14:00');
    expect(await salvar(tela, app)).toEqual({ inicio: '2026-12-25T16:00:00.000Z', fim: '2026-12-25T17:00:00.000Z' });
  });

  test('fim menor que o início termina no dia seguinte', async () => {
    const app = criarApp();
    const tela = render(<FormBloco app={app} dia="2026-12-31" />);
    fireEvent.changeText(tela.getByLabelText('Início'), '2330');
    fireEvent.changeText(tela.getByLabelText('Fim'), '0100');
    expect(tela.getByText('Termina no dia seguinte.')).toBeTruthy();
    expect(await salvar(tela, app)).toEqual({ inicio: '2027-01-01T02:30:00.000Z', fim: '2027-01-01T04:00:00.000Z' });
  });

  test('bloco que já cruza a meia-noite abre e salva sem mudar', async () => {
    const app = criarApp();
    const bloco = { id: 4, inicio: '2027-01-01T02:30:00.000Z', fim: '2027-01-01T04:00:00.000Z' };
    const tela = render(<FormBloco app={app} dia="2026-12-31" bloco={bloco} />);
    expect(await salvar(tela, app)).toEqual({ inicio: bloco.inicio, fim: bloco.fim });
  });
});

test('entrar sem internet orienta sobre a conexão, não sobre alterações salvas', async () => {
  const { requisicao } = require('../src/requisicao');
  jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('offline'));
  await expect(requisicao('http://fixture', '/auth/login', { metodo: 'POST' })).rejects.toThrow('Não foi possível conectar');
  global.fetch.mockRestore();
});

test('cada imagem da ajuda aparece inteira: a proporção declarada é a do arquivo', () => {
  const conteudo = readFileSync(join(__dirname, '../src/ajudaConteudo.ts'), 'utf8');
  const imagens = [...conteudo.matchAll(/ajuda\/(\w+)\.jpg'\), proporcao: (\d+) \/ (\d+)/g)];
  expect(imagens).toHaveLength(topicos.flatMap(topico => topico.passos).filter(passo => passo.imagem).length);
  for (const [, nome, largura, altura] of imagens) {
    const jpg = readFileSync(join(__dirname, '../assets/ajuda', nome + '.jpg'));
    let i = 2;
    while (![0xc0, 0xc2].includes(jpg[i + 1])) i += 2 + jpg.readUInt16BE(i + 2);
    expect([nome, jpg.readUInt16BE(i + 7), jpg.readUInt16BE(i + 5)]).toEqual([nome, Number(largura), Number(altura)]);
  }
  // A altura própria do arquivo venceria a proporção e cortaria a imagem.
  const tela = render(<TopicoAjuda app={criarApp()} id="abas" />);
  for (const imagem of tela.UNSAFE_getAllByType(Image)) expect(imagem.props.style).toEqual(expect.objectContaining({ height: 'auto', aspectRatio: expect.any(Number) }));
});

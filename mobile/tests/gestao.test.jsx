import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Operacional } from '../src/agenda';
import { FecharDia } from '../src/gestao';
import { Ranking } from '../src/ranking';
import { ErroVisivel } from '../src/erros.cjs';
import formatos from '../src/formatos.cjs';

const resumo = {
  recebidos: 0, retiradasPetshop: 0, devolucoesPetshop: 0, aguardando: 0, pendentes: [],
  faturado: '0.00', entregas: 0, pets: 0, clientes: 0, ticketMedio: null,
  previstos: 0, previsao: '0.00', servicos: [], detalhes: [],
  caixa: { liquido: '0.00', bruto: '0.00', correcaoLiquida: '0.00' },
  pagamentosNovosAntigos: '0.00', realocacaoAntigas: '0.00',
  coorte: { pagamentos: '0.00', compensacoes: '0.00', saldo: '0.00' },
  contas: { saldoGeral: '0.00', saldoInicial: '0.00', novasDividas: '0.00', ajustes: '0.00',
    pagamentosLiquidos: '0.00', compensacoesLiquidas: '0.00' }
};
const dia = '2026-12-07';
const previa = { dataLocal: dia, hash: 'a'.repeat(64), resumo, corteEm: dia + 'T13:00:00-03:00', retroativo: false };
const criarApp = requisitar => ({ requisitar: jest.fn(requisitar), abrir: jest.fn(), atualizar: jest.fn(), versao: 0 });

test('operacional atual oferece fechamento manual e abrir a prévia não confirma', async () => {
  const app = criarApp(async () => []);
  const hoje = formatos.local().slice(0, 10);
  const tela = render(<Operacional app={app} dia={hoje} mudarDia={jest.fn()} />);
  await tela.findByText('Nenhum animal nesta seleção.');
  fireEvent.press(tela.getByRole('button', { name: 'Fechar o dia' }));
  expect(app.abrir).toHaveBeenCalledWith('fechar', 'Fechamento diário', { dia: hoje });
  expect(app.requisitar.mock.calls.every(([, opcoes]) => opcoes.metodo !== 'POST')).toBe(true);
});

test('fechamento requer confirmação explícita com o hash da prévia e orienta após 409', async () => {
  const app = criarApp(async (rota, opcoes) => {
    if (opcoes.metodo === 'POST') throw new ErroVisivel('Os dados mudaram. Atualize a prévia antes de fechar o dia.');
    return previa;
  });
  const tela = render(<FecharDia app={app} dia={dia} />);
  const botao = await tela.findByRole('button', { name: 'Confirmar fechamento' });
  expect(app.requisitar).toHaveBeenCalledTimes(1);
  fireEvent.press(botao);
  await tela.findByText('Os dados mudaram. Atualize a prévia antes de fechar o dia.');
  expect(app.requisitar).toHaveBeenCalledWith('/gestao/fechamentos/' + dia, expect.objectContaining({
    metodo: 'POST', dados: { confirmar: true, hash: previa.hash }, chave: expect.any(String)
  }));
  expect(app.atualizar).not.toHaveBeenCalled();
  fireEvent.press(tela.getByRole('button', { name: 'Atualizar prévia' }));
  await waitFor(() => expect(app.requisitar).toHaveBeenCalledTimes(3));
});

test('ranking filtra por atraso e mantém a posição global retornada pela API', async () => {
  const app = criarApp(async () => ({ total: 1, limite: 20, itens: [
    { id: 22, posicao: 9, nome: 'Tutor da Mel', score: -4, visitas: 1, servicos: 1, saldo: '42.00', atraso: true }
  ] }));
  const tela = render(<Ranking app={app} />);
  await tela.findByText('9. Tutor da Mel · -4 pontos');
  fireEvent.press(tela.getByRole('button', { name: 'Com atraso' }));
  await waitFor(() => expect(app.requisitar).toHaveBeenCalledWith('/clientes/ranking?pagina=1&filtro=com-atraso', expect.anything()));
  fireEvent.press(await tela.findByRole('button', { name: 'Detalhar pontuação' }));
  expect(app.abrir).toHaveBeenCalledWith('score', 'Tutor da Mel', { id: 22 });
});

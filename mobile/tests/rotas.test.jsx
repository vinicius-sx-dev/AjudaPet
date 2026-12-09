import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { iconeParada, PainelRota, PlanejarRota } from '../src/rotas';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
const ponto = { lat: -24.5, lng: -51.6 };
const cliente = { id: 1, nome: 'Tutor da Nina', endereco: 'Endereço incompleto',
  itens: [{ id: 3, nome: 'Nina', especie: 'GATO', valorPrevisto: '40.00' }] };
const appCom = requisitar => ({ versao: 1, requisitar: jest.fn(requisitar), atualizar: jest.fn(), iniciarMapa: jest.fn(), abrir: jest.fn() });

test('endereço indisponível tem correção na mesma tela sem perder as paradas selecionadas', async () => {
  const outro = { ...cliente, id: 2, nome: 'Outro tutor' };
  const rota = { tipo: 'entrega', paradas: [{ ...cliente, ponto }] };
  const app = appCom(async (url, opcoes) => {
    if (!opcoes.dados) return { configurado: true, temBase: true, maxParadas: 12, clientes: [cliente, outro] };
    if (!opcoes.dados.clientes[0].endereco) return { indisponiveis: [{ id: 1, motivo: 'Informe o endereço completo.' }] };
    return rota;
  });
  const tela = render(<PlanejarRota app={app} tipo="entrega" />);
  fireEvent.press(await tela.findByRole('button', { name: 'Petshop' }));
  fireEvent.press(tela.getAllByRole('button', { name: 'Incluída ✓' })[1]);
  fireEvent.press(tela.getByRole('button', { name: 'Iniciar rota' }));
  await tela.findByText('Rota indisponível. Informe o endereço completo.');
  fireEvent.changeText(tela.getByLabelText('Endereço alternativo de Tutor da Nina'), '-24.5, -51.6');
  fireEvent.press(tela.getByRole('button', { name: 'Iniciar rota' }));
  await waitFor(() => expect(app.iniciarMapa).toHaveBeenCalledWith(rota));
  expect(app.requisitar).toHaveBeenLastCalledWith('/rotas/calcular', expect.objectContaining({
    dados: { tipo: 'entrega', clientes: [{ id: 1, endereco: ponto }] }
  }));
});

test('painel miniatura pode ser aberto e finalizar a rota exige confirmação', async () => {
  const app = appCom(async () => [{ id: 3, statusOperacional: 'AGUARDANDO', modalidadeRetirada: 'PETSHOP' }]);
  const rota = { tipo: 'retirada', paradas: [{ ...cliente, ponto }], destino: ponto, retorno: 'Petshop', metros: 100, segundos: 70 };
  const finalizar = jest.fn();
  const maximizar = jest.fn();
  const alerta = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const tela = render(<PainelRota {...{ app, rota, finalizar, maximizar }} maximizado={false} />);
  fireEvent.press(tela.getByRole('button', { name: 'Expandir mapa da rota' }));
  expect(maximizar).toHaveBeenCalledWith(true);
  tela.rerender(<PainelRota {...{ app, rota, finalizar, maximizar }} maximizado />);
  fireEvent.press(await tela.findByRole('button', { name: 'Pular parada' }));
  expect(tela.getByText('Parada pulada nesta rota')).toBeTruthy();
  fireEvent.press(tela.getByRole('button', { name: 'Finalizar retiradas' }));
  expect(finalizar).not.toHaveBeenCalled();
  alerta.mock.calls[0][2].find(botao => botao.text === 'Finalizar rota').onPress();
  expect(finalizar).toHaveBeenCalledTimes(1);
  alerta.mockRestore();
});

test('paradas distinguem gatos, múltiplos cães, espécies diferentes e cadastros antigos', () => {
  expect(iconeParada([{ especie: 'GATO' }]).icone).toBe('🐱');
  expect(iconeParada([{ especie: 'CAO' }, { especie: 'CAO' }]).icone).toBe('🐶🐶');
  expect(iconeParada([{ especie: 'CAO' }, { especie: 'OUTRO' }]).icone).toBe('🐶🐾');
  expect(iconeParada([{}]).icone).toBe('🐾');
});

test('rota integrada persistida exibe cancelamento na miniatura e aguarda o servidor', async () => {
  const app = appCom(async (url) => url.includes('/situacao') ?
    [{ id: 3, statusOperacional: 'AGUARDANDO', modalidadeRetirada: 'PETSHOP' }] : {});
  const rota = { tipo: 'retirada', persistida: 6, revisao: 1, paradas: [{ ...cliente, ponto }], destino: ponto };
  const finalizar = jest.fn();
  const alerta = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  try {
    const tela = render(<PainelRota {...{ app, rota, finalizar }} maximizar={jest.fn()} maximizado={false} />);
    await tela.findByText('Próxima parada · Tutor da Nina');
    fireEvent.press(tela.getByRole('button', { name: 'Cancelar rota' }));
    expect(finalizar).not.toHaveBeenCalled();
    alerta.mock.calls[0][2].find(botao => botao.text === 'Cancelar rota').onPress();
    await waitFor(() => expect(finalizar).toHaveBeenCalledTimes(1));
    expect(app.requisitar).toHaveBeenLastCalledWith('/rotas/6/cancelar', expect.objectContaining({ metodo: 'POST' }));
  } finally { alerta.mockRestore(); }
});

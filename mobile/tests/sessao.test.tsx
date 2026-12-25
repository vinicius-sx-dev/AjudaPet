import { ErroVisivel } from '../src/erros';
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import App from '../App';
import * as SecureStore from 'expo-secure-store';
import { api } from '../src/api';
jest.mock('../src/api', () => ({
  api: jest.fn(),
  lerSessao: jest.fn(async () => null),
  lerRascunho: jest.fn(async () => null),
  salvarSessao: jest.fn(async () => {}),
  apagarSessao: jest.fn(async () => {}),
  salvarRascunho: jest.fn(async () => {}),
  apagarRascunho: jest.fn(async () => {})
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
import { lerSessao, lerRascunho, salvarSessao, apagarSessao } from '../src/api';

beforeEach(() => {
  lerSessao.mockResolvedValue(null);
  lerRascunho.mockResolvedValue(null);
  api.mockResolvedValue([]);
});
test('login mostra erro e permite nova tentativa, armazenando token somente após sucesso', async () => {
  api.mockRejectedValueOnce(new ErroVisivel('Credenciais incorretas')).mockResolvedValueOnce({ token: 'fixture' }).mockResolvedValue([]);
  const tela = render(<App />);
  await waitFor(() => expect(tela.getByLabelText('Identificador')).toBeTruthy());
  fireEvent.changeText(tela.getByLabelText('Identificador'), 'admin');
  fireEvent.changeText(tela.getByLabelText('Senha'), 'fixture-senha');
  await act(async () => fireEvent.press(tela.getByText('Entrar')));
  await waitFor(() => expect(tela.getByText('Credenciais incorretas')).toBeTruthy());
  expect(salvarSessao).not.toHaveBeenCalled();
  await act(async () => fireEvent.press(tela.getByText('Entrar')));
  await waitFor(() => expect(salvarSessao).toHaveBeenCalledWith('fixture'));
  await waitFor(() => expect(tela.getByLabelText('Configurações')).toBeTruthy());
});
test('restaura sessão e permite sair pelas configurações', async () => {
  lerSessao.mockResolvedValue('fixture');
  const tela = render(<App />);
  await waitFor(() => expect(tela.getByLabelText('Configurações')).toBeTruthy());
  expect(api).toHaveBeenCalledWith('/auth/me', expect.objectContaining({ token: 'fixture' }));
  fireEvent.press(tela.getByLabelText('Configurações'));
  await act(async () => fireEvent.press(tela.getByText('Sair da sessão')));
  await waitFor(() => expect(apagarSessao).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(tela.getByText('Entrar')).toBeTruthy());
});
test('sessão indisponível volta ao login com diagnóstico de rede', async () => {
  lerSessao.mockResolvedValue('fixture');
  api.mockRejectedValue(new ErroVisivel('Sem conexão'));
  const tela = render(<App />);
  await waitFor(() => expect(tela.getByText('Sem conexão')).toBeTruthy());
  expect(tela.getByText('Entrar')).toBeTruthy();
});
test('rascunho persistido volta com confirmação explícita depois de reiniciar', async () => {
  lerSessao.mockResolvedValue('fixture');
  lerRascunho.mockResolvedValue(JSON.stringify({ id: 9, clienteId: 1, nome: 'Mariana', valorTotal: '50.00' }));
  const tela = render(<App />);
  await waitFor(() => expect(tela.getByText('Sim, confirmei o envio')).toBeTruthy());
  expect(api).not.toHaveBeenCalledWith('/clientes/1/cobrancas', expect.anything());
  await act(async () => fireEvent.press(tela.getByText('Sim, confirmei o envio')));
  await waitFor(() => expect(api).toHaveBeenCalledWith('/clientes/1/cobrancas', expect.objectContaining({ metodo: 'POST', dados: { cobrancaId: 9 } })));
});

test('cancelar confirmação restaurada mantém cobrança fora do histórico', async () => {
  lerSessao.mockResolvedValue('fixture');
  lerRascunho.mockResolvedValue(JSON.stringify({ id: 9, clienteId: 1, nome: 'Mariana', valorTotal: '50.00' }));
  const tela = render(<App />);
  await waitFor(() => expect(tela.getByText('Cancelar cobrança')).toBeTruthy());
  await act(async () => fireEvent.press(tela.getByText('Cancelar cobrança')));
  expect(tela.queryByText('Cancelar cobrança')).toBeNull();
  expect(api).not.toHaveBeenCalledWith('/clientes/1/cobrancas', expect.anything());
});

test.each([true, false])('abrir WhatsApp com sucesso=%s exige confirmação e trata falha', async sucesso => {
  const { Linking } = require('react-native');
  const abrir = jest.spyOn(Linking, 'openURL');
  if (sucesso) abrir.mockResolvedValue(undefined);
  else abrir.mockRejectedValue(new Error('Destino indisponível'));
  lerSessao.mockResolvedValue('fixture');
  api.mockImplementation(async rota => {
    if (rota === '/clientes?busca=') return [{
      id: 1, nome: 'Mariana', saldo: '50.00', saldoNaoCobrado: '50.00', _count: { animais: 1 }
    }];
    if (rota.includes('/cobranca')) return {
      id: 9, clienteId: 1, telefone: '5541900000000', mensagem: 'Olá & #1', valorTotal: '50.00'
    };
    return [];
  });
  const tela = render(<App />);
  await waitFor(() => expect(tela.getByLabelText('Configurações')).toBeTruthy());
  await act(async () => fireEvent.press(tela.getByRole('tab', { name: 'Clientes' })));
  await waitFor(() => expect(tela.getByText('Realizar cobrança')).toBeTruthy());
  await act(async () => fireEvent.press(tela.getByText('Realizar cobrança')));
  await act(async () => fireEvent.press(await tela.findByText('Abrir no WhatsApp')));
  expect(abrir).toHaveBeenCalledWith('https://wa.me/5541900000000?text=' + encodeURIComponent('Olá & #1'));
  if (sucesso) expect(tela.getByText('Sim, confirmei o envio')).toBeTruthy();
  else expect(tela.getByText(/^Não foi possível abrir o WhatsApp\. Nenhuma cobrança foi confirmada\./)).toBeTruthy();
  expect(api).not.toHaveBeenCalledWith('/clientes/1/cobrancas', expect.anything());
  abrir.mockRestore();
});

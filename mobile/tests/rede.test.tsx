import React from "react";
import { act, render } from "@testing-library/react-native";
import * as SecureStore from 'expo-secure-store';
import { api, lerSessao, salvarSessao, apagarSessao, lerRascunho, salvarRascunho, apagarRascunho } from '../src/api';
import { requisicao } from '../src/requisicao';
import { datasDosAlvos, destinoValido } from '../src/alvosAgenda';
import * as formatos from '../src/formatos';

afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });
function resposta(status, corpo) {
  return { status, ok: status < 400, json: jest.fn(async () => corpo) };
}
test('SecureStore persiste, restaura e remove sessão e rascunho', async () => {
  await salvarSessao('fixture');
  expect(await lerSessao()).toBe('fixture');
  await apagarSessao();
  expect(await lerSessao()).toBeNull();
  await salvarRascunho({ id: 9 });
  expect(JSON.parse(await lerRascunho())).toEqual({ id: 9 });
  await apagarRascunho();
  expect(await lerRascunho()).toBeNull();
});
test('API usa URL configurada e autenticação no cabeçalho', async () => {
  const fetch = jest.spyOn(global, 'fetch').mockResolvedValue(resposta(200, { dados: [1] }));
  expect(await api('/servicos', { token: 'fixture' })).toEqual([1]);
  expect(fetch).toHaveBeenCalledWith('http://fixture/servicos', expect.objectContaining({ headers: { Authorization: 'Bearer fixture' } }));
});
test('requisição envia corpo e chave e retorna dados', async () => {
  const fetch = jest.spyOn(global, 'fetch').mockResolvedValue(resposta(201, { dados: { id: 1 } }));
  expect(await requisicao('http://fixture', '/pagamentos', { metodo: 'POST', dados: { valor: '10.00' }, chave: 'fixture', token: 'fixture' })).toEqual({ id: 1 });
  expect(fetch.mock.calls[0][1].body).toBe('{"valor":"10.00"}');
  expect(fetch.mock.calls[0][1].headers['Idempotency-Key']).toBe('fixture');
});
test('204 dispensa leitura de JSON e falta de URL orienta sem expor configuração', async () => {
  const retorno = resposta(204);
  jest.spyOn(global, 'fetch').mockResolvedValue(retorno);
  expect(await requisicao('http://fixture', '/blocos/1', { metodo: 'DELETE' })).toBeUndefined();
  expect(retorno.json).not.toHaveBeenCalled();
  await expect(requisicao(undefined, '/servicos')).rejects.toThrow('O sistema está indisponível neste aparelho');
});
test('401 expira sessão e 409 propaga mensagem e request ID', async () => {
  const expirar = jest.fn();
  const fetch = jest.spyOn(global, 'fetch').mockResolvedValueOnce(resposta(401, { erro: { mensagem: 'Sessão expirada' } }))
    .mockResolvedValueOnce(resposta(409, { erro: { mensagem: 'Conflito', requestId: 'fixture' } }));
  await expect(requisicao('http://fixture', '/a', { token: 'fixture', expirar })).rejects.toThrow('Sua sessão expirou');
  expect(expirar).toHaveBeenCalledTimes(1);
  await expect(requisicao('http://fixture', '/b')).rejects.toMatchObject({ status: 409, requestId: 'fixture', message: 'Os dados atuais impedem esta alteração. Atualize a tela e confira os registros.' });
});
test('erro sem JSON mantém mensagem útil', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValue({ status: 502, ok: false, json: async () => { throw new Error(); } });
  await expect(requisicao('http://fixture', '/a')).rejects.toThrow('Não foi possível concluir esta ação');
});
test('timeout aborta requisição e libera temporizador', async () => {
  jest.useFakeTimers();
  let sinal;
  jest.spyOn(global, 'fetch').mockImplementation((_, { signal }) => new Promise((resolve, reject) => {
    sinal = signal;
    signal.addEventListener('abort', () => reject(new Error('Abortado')));
  }));
  const promise = requisicao('http://fixture', '/a');
  const rejeicao = expect(promise).rejects.toThrow('O sistema demorou para responder');
  await jest.advanceTimersByTimeAsync(20000);
  await rejeicao;
  expect(sinal.aborted).toBe(true);
  expect(jest.getTimerCount()).toBe(0);
});
test('cancelamento externo é encaminhado e listener é removido', async () => {
  const controller = new AbortController();
  const remover = jest.spyOn(controller.signal, 'removeEventListener');
  jest.spyOn(global, 'fetch').mockImplementation((_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('Abortado')));
  }));
  const promise = requisicao('http://fixture', '/a', { signal: controller.signal });
  controller.abort();
  await expect(promise).rejects.toThrow('Não foi possível conectar');
  expect(remover).toHaveBeenCalledWith('abort', expect.any(Function));
});
test('arraste trata blocos consecutivos, período atravessando meia-noite e destinos inválidos', () => {
  const bloco = { id: 1, inicio: '2026-12-02T23:00:00.000Z', fim: '2026-12-03T05:00:00.000Z', atendimentos: [{ animalId: 1 }] };
  const alvos = datasDosAlvos([bloco], '2026-12-03');
  expect(alvos).toHaveLength(2);
  expect(alvos[0].bloco.id).toBe(1);
  expect(alvos[1].inicio).toBe(bloco.fim);
  expect(destinoValido(null, alvos[0])).toBe(false);
  expect(destinoValido({ tipo: 'bloco' }, alvos[0])).toBe(false);
  expect(destinoValido({ tipo: 'animal', item: { blocoHorarioId: 2, animalId: 1 } }, alvos[0])).toBe(false);
  expect(destinoValido({ tipo: 'animal', item: { blocoHorarioId: 2, animalId: 2 } }, alvos[0])).toBe(true);
  expect(destinoValido({ tipo: 'bloco' }, alvos[1])).toBe(true);
});
test('formatos tratam centavos, datas e todos os rótulos operacionais', () => {
  expect(formatos.reais('1234567.89')).toBe('R$ 1.234.567,89');
  expect(formatos.decimal(-1n)).toBe('-0.01');
  expect(formatos.dinheiro('0001,5')).toBe('1.50');
  expect(formatos.entradaLocal('2026-12-03 08:00')).toBe('03/12/2026 08:00');
  expect(formatos.instante('03/12/2026 08:00')).toBe('2026-12-03T11:00:00.000Z');
  for (const valor of ['2026-02-30 08:00', 'invalido', '2026-12-03 25:00']) expect(() => formatos.instante(valor)).toThrow();
  for (const valor of ['-1', '1.0011', '1,001', 'abc']) expect(() => formatos.dinheiro(valor)).toThrow();
  expect(() => formatos.whatsapp('abc', 'Oi')).toThrow();
  expect(new URL(formatos.whatsapp('5541900000000', 'Olá & #1')).searchParams.get('text')).toBe('Olá & #1');
  for (const modalidade of ['PETSHOP', 'PROPRIETARIO']) {
    const item = { modalidadeRetirada: modalidade, modalidadeDevolucao: modalidade };
    expect(formatos.situacao({ ...item, statusOperacional: 'AGUARDANDO' })).toBe(modalidade === 'PETSHOP' ? 'A retirar' : 'Aguardando chegada');
    expect(formatos.situacao({ ...item, statusOperacional: 'RECEBIDO' })).toBe(modalidade === 'PETSHOP' ? 'Retirado' : 'Recebido');
    expect(formatos.situacao({ ...item, statusOperacional: 'ENTREGUE' })).toBe(modalidade === 'PETSHOP' ? 'Devolvido' : 'Entregue');
  }
});

test('mantém a última resposta durante atualização e separa dados por endereço', async () => {
  const { useDados, Estado } = require('../src/ui');
  const { Text } = require('react-native');
  let responder;
  const requisitar = jest.fn().mockResolvedValueOnce('Segunda').mockImplementationOnce(() =>
    new Promise(resolve => { responder = resolve; })).mockResolvedValueOnce('Terça');
  function Tela({ rota, versao }) {
    const recurso = useDados(requisitar, rota, versao);
    return <Estado recurso={recurso}><Text>{recurso.dados}</Text></Estado>;
  }
  const tela = render(<Tela rota="/agenda?data=segunda" versao={1} />);
  await tela.findByText('Segunda');
  tela.rerender(<Tela rota="/agenda?data=segunda" versao={2} />);
  expect(tela.getByText('Segunda')).toBeTruthy();
  expect(tela.queryByLabelText('Carregando')).toBeNull();
  tela.rerender(<Tela rota="/agenda?data=terca" versao={2} />);
  expect(tela.queryByText('Segunda')).toBeNull();
  await tela.findByText('Terça');
  await act(async () => responder('Resposta obsoleta'));
  expect(tela.queryByText('Resposta obsoleta')).toBeNull();
});

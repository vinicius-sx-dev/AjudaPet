import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Alert, Linking, Text } from 'react-native';
import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import App from '../App';
import { api, apagarSessao, lerSessao } from '../src/api';
import { ErroVisivel, erroHttp } from '../src/erros';
import { requisicao } from '../src/requisicao';
import { Cobranca, Historico } from '../src/clientes';
import { PainelRota } from '../src/rotas';
import { Serie } from '../src/recorrencias';
import { abaDoGesto } from '../src/gestos';
import { dataISO, faixaHoraria, somarDias } from '../src/formatos';
import { Estado, useDados, useEnvio } from '../src/ui';

jest.mock('../src/api', () => ({
  api: jest.fn(), lerSessao: jest.fn(), lerRascunho: jest.fn(async () => null), salvarSessao: jest.fn(async () => {}),
  apagarSessao: jest.fn(async () => {}), salvarRascunho: jest.fn(async () => {}), apagarRascunho: jest.fn(async () => {})
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

beforeEach(() => {
  api.mockReset().mockResolvedValue([]);
  lerSessao.mockResolvedValue(null);
});
afterEach(() => { jest.restoreAllMocks(); });

describe('repetição segura de pagamentos', () => {
  const pagar = enviar => enviar('/clientes/1/pagamentos', 'POST', { valor: '50.00' }, true);
  const chaveUsada = (requisitar, i) => requisitar.mock.calls[i][1].chave;

  test('pagamento igual dias depois recebe chave nova, mesmo após resposta perdida', async () => {
    const requisitar = jest.fn().mockRejectedValueOnce(new ErroVisivel('Sem resposta')).mockResolvedValue({ id: 1 });
    const { result } = renderHook(() => useEnvio(requisitar));
    const agora = Date.now();
    const relogio = jest.spyOn(Date, 'now').mockReturnValue(agora);
    await act(async () => { await result.current.executar(pagar); });
    relogio.mockReturnValue(agora + 5 * 60000);
    const repetido = renderHook(() => useEnvio(requisitar));
    await act(async () => { await repetido.result.current.executar(pagar); });
    expect(chaveUsada(requisitar, 1)).toBe(chaveUsada(requisitar, 0));

    requisitar.mockRejectedValueOnce(new ErroVisivel('Sem resposta'));
    await act(async () => { await result.current.executar(pagar); });
    relogio.mockReturnValue(agora + 7 * 86400000);
    await act(async () => { await result.current.executar(pagar); });
    expect(chaveUsada(requisitar, 3)).not.toBe(chaveUsada(requisitar, 2));
  });

  test('recusa definitiva do servidor descarta a chave', async () => {
    const requisitar = jest.fn().mockRejectedValue(new ErroVisivel('Conflito', { status: 409 }));
    const { result } = renderHook(() => useEnvio(requisitar));
    await act(async () => { await result.current.executar(pagar); });
    await act(async () => { await result.current.executar(pagar); });
    expect(chaveUsada(requisitar, 1)).not.toBe(chaveUsada(requisitar, 0));
  });

  test('avisa quando o servidor devolve uma operação já registrada', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({ dados: { id: 1 } }), {
      headers: { 'Idempotency-Replayed': 'true' }
    }));
    const alerta = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { result } = renderHook(() => useEnvio((rota, opcoes) => requisicao('http://fixture', rota, opcoes)));
    await act(async () => { await result.current.executar(pagar); });
    expect(alerta).toHaveBeenCalledWith('Este envio já estava registrado', expect.any(String));
  });
});

test('dados em cache avisam quando a atualização falhou', async () => {
  const requisitar = jest.fn().mockResolvedValueOnce('Agenda de hoje').mockRejectedValue(new ErroVisivel('Sem internet.'));
  function Tela({ versao }) {
    const recurso = useDados(requisitar, '/agenda', versao);
    return <Estado recurso={recurso}><Text>{recurso.dados}</Text></Estado>;
  }
  const tela = render(<Tela versao={1} />);
  await tela.findByText('Agenda de hoje');
  tela.rerender(<Tela versao={2} />);
  await tela.findByText(/podem estar desatualizados.*Sem internet/);
  expect(tela.getByText('Agenda de hoje')).toBeTruthy();
  expect(tela.getByRole('button', { name: 'Atualizar agora' })).toBeTruthy();
});

describe('sessão', () => {
  test('abrir sem internet mantém a sessão e permite tentar de novo sem senha', async () => {
    lerSessao.mockResolvedValue('fixture');
    api.mockRejectedValueOnce(new ErroVisivel('Sem conexão')).mockResolvedValue([]);
    const tela = render(<App />);
    fireEvent.press(await tela.findByText('Tentar restaurar a sessão'));
    await tela.findByLabelText('Configurações');
    expect(apagarSessao).not.toHaveBeenCalled();
  });

  test('sessão recusada pelo servidor não oferece restauração', async () => {
    lerSessao.mockResolvedValue('fixture');
    api.mockRejectedValue(new ErroVisivel('Sua sessão expirou.', { status: 401 }));
    const tela = render(<App />);
    await tela.findByText('Entrar');
    expect(tela.queryByText('Tentar restaurar a sessão')).toBeNull();
  });

  test('sair funciona sem internet mesmo com avisos ativos no aparelho', async () => {
    lerSessao.mockResolvedValue('fixture');
    await SecureStore.setItemAsync('ajudapet.push', JSON.stringify({ instalacao: 'x', id: 4, ativo: true }));
    api.mockImplementation(async rota => {
      if (rota.startsWith('/dispositivos/push/4')) throw new ErroVisivel('Sem conexão');
      return [];
    });
    const tela = render(<App />);
    fireEvent.press(await tela.findByLabelText('Configurações'));
    await act(async () => { fireEvent.press(tela.getByText('Sair da sessão')); });
    await tela.findByText('Entrar');
    expect(apagarSessao).toHaveBeenCalled();
  });
});

describe('cobrança', () => {
  const previa = { clienteId: 1, telefone: '5541900000000', valorTotal: '60.00', mensagem: 'Olá, Ana!' };
  const cliente = { id: 1, nome: 'Ana', saldo: '60.00', saldoNaoCobrado: '60.00', _count: { animais: 1 } };
  async function abrirPrevia(preparada) {
    lerSessao.mockResolvedValue('fixture');
    api.mockImplementation(async rota => {
      if (rota.startsWith('/clientes?')) return [cliente];
      if (rota === '/clientes/1/cobranca') return previa;
      if (rota.endsWith('/preparar')) return { ...previa, id: 9, ...preparada };
      return [];
    });
    const tela = render(<App />);
    fireEvent.press(await tela.findByRole('tab', { name: 'Clientes' }));
    fireEvent.press(await tela.findByText('Realizar cobrança'));
    await tela.findByText('Olá, Ana!');
    return tela;
  }

  test('mostra a prévia antes de abrir o WhatsApp e só então pede confirmação', async () => {
    const abrir = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const tela = await abrirPrevia({});
    expect(abrir).not.toHaveBeenCalled();
    expect(api).not.toHaveBeenCalledWith('/clientes/1/cobranca/preparar', expect.anything());
    await act(async () => { fireEvent.press(tela.getByText('Abrir no WhatsApp')); });
    expect(abrir).toHaveBeenCalledTimes(1);
    expect(tela.getByText('Sim, confirmei o envio')).toBeTruthy();
  });

  test('saldo alterado depois da prévia não abre o WhatsApp', async () => {
    const abrir = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const tela = await abrirPrevia({ mensagem: 'Olá, Ana! Valor novo', valorTotal: '10.00' });
    await act(async () => { fireEvent.press(tela.getByText('Abrir no WhatsApp')); });
    expect(abrir).not.toHaveBeenCalled();
    expect(tela.getByText(/mudaram desde a prévia/)).toBeTruthy();
    expect(tela.queryByText('Sim, confirmei o envio')).toBeNull();
  });
});

describe('rota sem GPS integrado', () => {
  const casa = (id, pets) => ({ id, nome: 'Casa ' + id, endereco: 'Rua ' + id, ponto: { placeId: 'p' + id },
    itens: pets.map(pet => ({ id: pet, nome: 'Pet ' + pet, especie: 'CAO' })) });
  const rota = (progresso, revisao = 1) => ({ tipo: 'retirada', persistida: 6, revisao, retorno: 'Petshop', destino: { placeId: 'base' },
    enderecoBase: 'Rua Base, 1', modoNavegacao: 'externa', baseValida: true, enderecosInvalidos: [], paradas: [casa(1, [11, 12]), casa(2, [21])], progresso });
  const inicio = { paradaId: null, base: false, continuadas: [] };
  const situacao = recebidos => [11, 12, 21].map(id => ({ id, modalidadeRetirada: 'PETSHOP',
    statusOperacional: recebidos.includes(id) ? 'RECEBIDO' : 'AGUARDANDO' }));

  test('motorista registra chegada, recebe um de dois pets e avança deixando o outro pendente', async () => {
    let recebidos = [];
    const app = { versao: 1, atualizar: jest.fn(), abrir: jest.fn(), atualizarRota: jest.fn(), recarregarRota: jest.fn(),
      requisitar: jest.fn(async url => url.includes('/situacao') ? situacao(recebidos) : { id: 6 }) };
    const props = { app, maximizado: true, maximizar: jest.fn(), finalizar: jest.fn() };
    const tela = render(<PainelRota {...props} rota={rota(inicio)} />);
    fireEvent.press(await tela.findByRole('button', { name: 'Cheguei em Casa 1' }));
    await waitFor(() => expect(app.requisitar).toHaveBeenCalledWith('/rotas/6/progresso', expect.objectContaining({
      metodo: 'PATCH', dados: { revisao: 1, paradaId: 1, acao: 'chegar' } })));
    recebidos = [11];
    tela.rerender(<PainelRota {...props} app={{ ...app, versao: 2 }} rota={rota({ ...inicio, paradaId: 1 }, 2)} />);
    await tela.findByText('Pet 11 · Retirado');
    fireEvent.press(tela.getByRole('button', { name: 'Continuar com pendências nesta parada' }));
    await waitFor(() => expect(app.requisitar).toHaveBeenCalledWith('/rotas/6/progresso', expect.objectContaining({
      dados: { revisao: 2, paradaId: 1, acao: 'continuar' } })));
    tela.rerender(<PainelRota {...props} app={{ ...app, versao: 2 }} rota={rota({ ...inicio, continuadas: [1] }, 3)} />);
    await tela.findByRole('button', { name: 'Cheguei em Casa 2' });
    expect(tela.getByRole('button', { name: 'Confirmar retirada de Pet 12' })).toBeTruthy();
    tela.rerender(<PainelRota {...props} maximizado={false} app={{ ...app, versao: 2 }} rota={rota({ ...inicio, continuadas: [1] }, 3)} />);
    expect(tela.getByText('Próxima parada · Casa 2')).toBeTruthy();
  });
});

describe('datas', () => {
  test('aceita o formato brasileiro e o ISO, e recusa datas impossíveis', () => {
    expect(dataISO('05/12/2026')).toBe('2026-12-05');
    expect(dataISO(' 2026-12-05 ')).toBe('2026-12-05');
    for (const valor of ['31/02/2026', '2026-13-01', '5/12', '']) expect(() => dataISO(valor)).toThrow(ErroVisivel);
    expect(somarDias('2026-12-31', 1)).toBe('2027-01-01');
  });

  test('histórico filtra com DD/MM/AAAA e explica data inválida', async () => {
    const app = { versao: 0, requisitar: jest.fn(async () => ({ mes: 0, ano: 0, total: 0, porAno: {}, porMes: {}, visitas: [] })) };
    const tela = render(<Historico app={app} rota="/animais/2/historico" />);
    fireEvent.changeText(tela.getByLabelText('De (DD/MM/AAAA)'), '01/12/2026');
    fireEvent.press(tela.getByText('Filtrar visitas'));
    await waitFor(() => expect(app.requisitar).toHaveBeenCalledWith('/animais/2/historico?inicio=2026-12-01', expect.anything()));
    fireEvent.changeText(tela.getByLabelText('De (DD/MM/AAAA)'), '31/02/2026');
    fireEvent.press(tela.getByText('Filtrar visitas'));
    expect(tela.getByRole('alert')).toBeTruthy();
  });

  test('remarcar ocorrência que cruza a meia-noite sugere o fim no dia seguinte', async () => {
    const serie = { id: 3, animalId: 2, versao: 1, estado: 'ATIVA', horaInicio: '23:00', horaFim: '01:00', diasSemana: [1], servicos: [],
      animal: { nome: 'Thor', cliente: { nome: 'Ana' } },
      ocorrencias: [{ id: 1, dataOriginal: '2026-12-28', estado: 'CONFLITO', excecao: false }] };
    const app = { versao: 0, abrir: jest.fn(), atualizar: jest.fn(), requisitar: jest.fn(async () => serie) };
    const tela = render(<Serie app={app} id={3} />);
    fireEvent.press(await tela.findByText('Remarcar esta ocorrência'));
    fireEvent.press(tela.getByText('Confirmar novo horário'));
    await waitFor(() => expect(app.requisitar).toHaveBeenLastCalledWith('/recorrencias/3/ocorrencias/resolver', expect.objectContaining({
      dados: expect.objectContaining({ intervalo: { inicio: '2026-12-29T02:00:00.000Z', fim: '2026-12-29T04:00:00.000Z' } }) })));
  });
});

test('gesto horizontal alterna só entre Agenda e Operacional', () => {
  expect(abaDoGesto('Agenda', -90, 10)).toBe('Operacional');
  expect(abaDoGesto('Operacional', 90, -10)).toBe('Agenda');
  expect(abaDoGesto('Agenda', 90, 0)).toBeNull();
  expect(abaDoGesto('Agenda', -90, 80)).toBeNull();
  expect(abaDoGesto('Agenda', -30, 0)).toBeNull();
  expect(abaDoGesto('Clientes', 120, 0)).toBeNull();
});

test('toda mensagem de negócio do servidor chega ao usuário com orientação própria', () => {
  const pasta = join(__dirname, '../../backend/src');
  const fontes = readdirSync(pasta).map(arquivo => readFileSync(join(pasta, arquivo), 'utf8')).join('\n');
  const genericas = [erroHttp(409, '/x', 't', {}), erroHttp(422, '/x', 't', {}), erroHttp(500, '/x', 't', {})].map(erro => erro.message);
  const semTraducao = [];
  let conferidas = 0;
  for (const [, tipo, mensagem] of fontes.matchAll(/(?:throw|=>|=) (conflito|invalido)\('([^']+)'/g)) {
    conferidas++;
    const status = tipo === 'conflito' ? 409 : 422;
    if (genericas.includes(erroHttp(status, '/x', 't', { mensagem }).message)) semTraducao.push(mensagem);
  }
  for (const [, status, codigo, mensagem] of fontes.matchAll(/(?:erroMapas|new Erro)\((\d{3}), '([A-Z_]+)', '([^']+)'/g)) {
    if (['NAO_ENCONTRADO', 'ERRO_INTERNO', 'JSON_INVALIDO', 'CORPO_GRANDE', 'LIMITE_LOGIN', 'INICIALIZACAO'].includes(codigo)) continue;
    if (genericas.includes(erroHttp(Number(status), '/x', 't', { codigo, mensagem }).message)) semTraducao.push(codigo);
  }
  expect(conferidas).toBeGreaterThan(40);
  expect(semTraducao).toEqual([]);
});

test('horário mostra só as horas no próprio dia e a data quando cruza a meia-noite', () => {
  expect(faixaHoraria('2026-12-25T12:00:00Z', '2026-12-25T13:20:00Z', '2026-12-25')).toBe('09:00 – 10:20');
  expect(faixaHoraria('2026-12-26T02:00:00Z', '2026-12-26T04:00:00Z', '2026-12-25')).toBe('23:00 – 26/12 01:00');
  expect(faixaHoraria('2026-12-26T02:00:00Z', '2026-12-26T04:00:00Z', '2026-12-26')).toBe('25/12 23:00 – 01:00');
});

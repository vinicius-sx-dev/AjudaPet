import { ErroVisivel } from '../src/erros';
import React from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import { Botao, Campo, Erro, Estado, useDados, useEnvio } from '../src/ui';
import { Cadastro, FormBloco, FormEntrega, FormFinanceiro, FormServico, FormAtendimento } from '../src/formularios';
import { Clientes, Perfil, Animal, Historico, Servicos } from '../src/clientes';
import { Agenda, Operacional, SeletorDia } from '../src/agenda';

function criarApp(dados = []) {
  return { requisitar: jest.fn(async () => dados), atualizar: jest.fn(), concluir: jest.fn(), abrir: jest.fn(), versao: 0, cobrar: jest.fn() };
}
const cliente = { id: 1, nome: 'Mariana', telefone: '5541900000000', endereco: 'Rua de teste', saldo: '0.00', saldoNaoCobrado: '0.00', _count: { animais: 1 }, animais: [] };
const item = {
  id: 3, animalId: 2, blocoHorarioId: 4, statusOperacional: 'RECEBIDO', valorPrevisto: '80.00',
  modalidadeRetirada: 'PETSHOP', modalidadeDevolucao: 'PROPRIETARIO',
  recebidoEm: '2026-12-03T11:00:00Z',
  animal: { id: 2, nome: 'Thor', porte: 'Médio', clienteId: 1, cliente },
  servicos: [{ servicoId: 1, nomeServicoSnapshot: 'Banho' }],
  bloco: { id: 4, inicio: '2026-12-03T11:00:00Z', fim: '2026-12-03T12:00:00Z' }
};
const frequencia = { mes: 1, ano: 1, total: 1, porAno: { 2026: 1 }, porMes: { '2026-12': 1 }, visitas: [{ ...item, entregueEm: '2026-12-03T12:00:00Z', valorFinal: '80.00' }] };

test('botão desativado não executa ação e campo mantém rótulo acessível', () => {
  const clicar = jest.fn();
  const tela = render(<><Botao titulo="Salvar" disabled onPress={clicar} /><Campo rotulo="Nome" value="" /><Erro mensagem="Falha" /></>);
  expect(tela.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  expect(clicar).not.toHaveBeenCalled();
  expect(tela.getByLabelText('Nome')).toBeTruthy();
  expect(tela.getByRole('alert')).toBeTruthy();
});
test('Estado mostra carregamento, erro com retry e vazio', () => {
  const retry = jest.fn();
  const tela = render(<Estado recurso={{ carregando: true }} />);
  expect(tela.getByLabelText('Carregando')).toBeTruthy();
  tela.rerender(<Estado recurso={{ erro: 'Sem conexão', recarregar: retry }} />);
  fireEvent.press(tela.getByText('Tentar novamente'));
  expect(retry).toHaveBeenCalledTimes(1);
  tela.rerender(<Estado recurso={{}} vazio="Sem resultados" />);
  expect(tela.getByText('Sem resultados')).toBeTruthy();
});
test('useDados ignora resposta de rota antiga e permite nova tentativa', async () => {
  let resolver;
  const requisitar = jest.fn().mockImplementationOnce(() => new Promise(resolve => { resolver = resolve; }))
    .mockRejectedValueOnce(new ErroVisivel('Sem rede')).mockResolvedValueOnce(['novo']);
  const { result, rerender } = renderHook(({ rota }) => useDados(requisitar, rota, 0), { initialProps: { rota: '/a' } });
  rerender({ rota: '/b' });
  await waitFor(() => expect(result.current.erro).toBe('Sem rede'));
  await act(async () => resolver(['antigo']));
  expect(result.current.dados).toBeUndefined();
  act(() => result.current.recarregar());
  await waitFor(() => expect(result.current.dados).toEqual(['novo']));
});
test('useEnvio impede dupla submissão e restaura botão após erro', async () => {
  let rejeitar;
  const acao = jest.fn(() => new Promise((_, reject) => { rejeitar = reject; }));
  const { result } = renderHook(() => useEnvio(jest.fn()));
  let primeira;
  act(() => { primeira = result.current.executar(acao); result.current.executar(acao); });
  expect(acao).toHaveBeenCalledTimes(1);
  await act(async () => { rejeitar(new Error('Falha')); await primeira; });
  expect(result.current.ocupado).toBe(false);
  expect(result.current.erro).toMatch(/^Não foi possível concluir/);
});
test('chave de idempotência sobrevive à falha e à remontagem do hook', async () => {
  const requisitar = jest.fn().mockRejectedValueOnce(new Error('Timeout')).mockResolvedValue({ id: 1 });
  const operacao = enviar => enviar('/pagamentos', 'POST', { valor: '20.00' }, true);
  const primeiro = renderHook(() => useEnvio(requisitar));
  await act(async () => primeiro.result.current.executar(operacao));
  const chave = requisitar.mock.calls[0][1].chave;
  primeiro.unmount();
  const segundo = renderHook(() => useEnvio(requisitar));
  await act(async () => segundo.result.current.executar(operacao));
  expect(requisitar.mock.calls[1][1].chave).toBe(chave);
  expect(SecureStore.deleteItemAsync).toHaveBeenCalledTimes(1);
});
test('cadastro envia campos editáveis e normaliza raça vazia', async () => {
  const app = criarApp({ id: 2 });
  const salvo = jest.fn();
  const tela = render(<Cadastro app={app} tipo="animal" clienteId={1} aoSalvar={salvo} />);
  fireEvent.changeText(tela.getByLabelText('Nome'), 'Luna');
  fireEvent.changeText(tela.getByLabelText('Porte'), 'Pequeno');
  fireEvent.press(tela.getByText('Salvar cadastro'));
  await waitFor(() => expect(salvo).toHaveBeenCalledWith({ id: 2 }));
  expect(app.requisitar).toHaveBeenCalledWith('/clientes/1/animais', expect.objectContaining({ metodo: 'POST', dados: { nome: 'Luna', porte: 'Pequeno', raca: null, observacoes: '' }, chave: expect.any(String) }));
});
test('formulário financeiro não conclui quando API rejeita', async () => {
  const app = criarApp();
  app.requisitar.mockRejectedValue(new ErroVisivel('Valor supera o saldo'));
  const tela = render(<FormFinanceiro app={app} rota="/clientes/1/pagamentos" metodo="POST" titulo="Pagar" />);
  fireEvent.changeText(tela.getByLabelText('Valor (R$)'), '30,00');
  fireEvent.press(tela.getByText('Pagar'));
  await waitFor(() => expect(tela.getByText('Valor supera o saldo')).toBeTruthy());
  expect(app.concluir).not.toHaveBeenCalled();
});
test('formulário de correção envia motivo e centavos canônicos', async () => {
  const app = criarApp();
  const tela = render(<FormFinanceiro app={app} rota="/dividas/1" metodo="PATCH" titulo="Corrigir" correcao />);
  fireEvent.changeText(tela.getByLabelText('Valor (R$)'), '0,3');
  fireEvent.changeText(tela.getByLabelText('Motivo obrigatório'), 'Revisão');
  fireEvent.press(tela.getByText('Corrigir'));
  await waitFor(() => expect(app.concluir).toHaveBeenCalledTimes(1));
  expect(app.requisitar).toHaveBeenCalledWith('/dividas/1', expect.objectContaining({ dados: { valor: '0.30', motivo: 'Revisão' } }));
});
test('bloco converte data brasileira para UTC e rejeita entrada impossível', async () => {
  const app = criarApp();
  const tela = render(<FormBloco app={app} dia="2026-12-03" />);
  fireEvent.changeText(tela.getByLabelText('Dia'), '30022026');
  fireEvent.press(tela.getByText('Salvar bloco'));
  await waitFor(() => expect(tela.getByRole('alert')).toBeTruthy());
  expect(app.requisitar).not.toHaveBeenCalled();
  fireEvent.changeText(tela.getByLabelText('Dia'), '03122026');
  fireEvent.press(tela.getByText('Salvar bloco'));
  await waitFor(() => expect(app.concluir).toHaveBeenCalled());
  expect(app.requisitar.mock.calls[0][1].dados.inicio).toBe('2026-12-03T11:00:00.000Z');
});
test('entrega mostra saldo FIFO e envia preço final e pagamento', async () => {
  const app = criarApp({ ...cliente, saldo: '60.00' });
  const tela = render(<FormEntrega app={app} item={item} />);
  await waitFor(() => expect(tela.getByLabelText('Devia antes, R$ 60,00')).toBeTruthy());
  fireEvent.changeText(tela.getByLabelText('Pagamento recebido (R$)'), '80,00');
  expect(tela.getByLabelText('Fica devendo, R$ 60,00')).toBeTruthy();
  fireEvent.press(tela.getByText('Confirmar entrega e registrar valores'));
  await waitFor(() => expect(app.concluir).toHaveBeenCalled());
  expect(app.requisitar).toHaveBeenLastCalledWith('/atendimentos/3/finalizar', expect.objectContaining({ dados: { valorFinal: '80.00', pagamentoRecebido: '80.00' }, chave: expect.any(String) }));
});
test('catálogo permite desativar um serviço existente', async () => {
  const app = criarApp();
  const tela = render(<FormServico app={app} servico={{ id: 1, nome: 'Banho', ativo: true }} />);
  fireEvent.press(tela.getByText('Ativo ✓'));
  fireEvent.press(tela.getByText('Salvar serviço'));
  await waitFor(() => expect(app.concluir).toHaveBeenCalled());
  expect(app.requisitar).toHaveBeenCalledWith('/servicos/1', expect.objectContaining({ metodo: 'PATCH', dados: { nome: 'Banho', ativo: false } }));
});
test('atendimento exige selecionar animal antes de gravar', async () => {
  const app = criarApp();
  const tela = render(<FormAtendimento app={app} dia="2026-12-03" />);
  await waitFor(() => expect(app.requisitar).toHaveBeenCalledTimes(3));
  fireEvent.press(tela.getByText('Salvar atendimento'));
  await waitFor(() => expect(tela.getByText('Selecione um animal.')).toBeTruthy());
  expect(app.concluir).not.toHaveBeenCalled();
});
test('clientes não oferece cobrança sem saldo e abre perfil', async () => {
  const app = criarApp([cliente]);
  const tela = render(<Clientes app={app} />);
  await waitFor(() => expect(tela.getByText('Mariana')).toBeTruthy());
  expect(tela.queryByRole('button', { name: 'Realizar cobrança' })).toBeNull();
  expect(tela.getByText('Em dia')).toBeTruthy();
  fireEvent.press(tela.getByText('Abrir perfil'));
  expect(app.abrir).toHaveBeenCalledWith('perfil', 'Mariana', { id: 1 });
});
test('perfil carrega financeiro e abre cadastro de animal', async () => {
  const app = criarApp();
  app.requisitar.mockImplementation(async rota => rota.endsWith('/financeiro')
    ? { saldo: '0.00', dividas: [], movimentacoes: [], cobrancas: [] } : cliente);
  const tela = render(<Perfil app={app} id={1} />);
  await waitFor(() => expect(tela.getByText('Cadastrar animal')).toBeTruthy());
  fireEvent.press(tela.getByText('Cadastrar animal'));
  expect(app.abrir).toHaveBeenCalledWith('cadastro', 'Cadastrar animal', { tipo: 'animal', clienteId: 1 });
});
test('animal mostra histórico e valores das visitas', async () => {
  const app = criarApp();
  app.requisitar.mockImplementation(async rota => rota.endsWith('/historico') ? frequencia : item.animal);
  const tela = render(<Animal app={app} id={2} />);
  await waitFor(() => expect(tela.getByText('1 neste mês · 1 neste ano · 1 no total')).toBeTruthy());
});
test('histórico filtra período e catálogo permite editar', async () => {
  const app = criarApp(frequencia);
  const tela = render(<Historico app={app} rota="/animais/2/historico" />);
  await waitFor(() => expect(tela.getByText('1 neste mês · 1 neste ano · 1 no total')).toBeTruthy());
  fireEvent.changeText(tela.getByLabelText('De (DD/MM/AAAA)'), '2026-12-01');
  fireEvent.press(tela.getByText('Filtrar visitas'));
  await waitFor(() => expect(app.requisitar).toHaveBeenCalledWith('/animais/2/historico?inicio=2026-12-01', expect.anything()));
  tela.unmount();
  app.requisitar.mockResolvedValue([{ id: 1, nome: 'Banho', ativo: true }]);
  const catalogo = render(<Servicos app={app} />);
  await waitFor(() => expect(catalogo.getByText('Editar serviço')).toBeTruthy());
  fireEvent.press(catalogo.getByText('Editar serviço'));
  expect(app.abrir).toHaveBeenCalledWith('servico', 'Editar serviço', { servico: { id: 1, nome: 'Banho', ativo: true } });
});
test('seletor de dia valida datas e muda mês corretamente', () => {
  const mudarDia = jest.fn();
  const tela = render(<SeletorDia dia="2026-12-31" mudarDia={mudarDia} />);
  fireEvent.press(tela.getByRole('button', { name: 'Dia seguinte' }));
  expect(mudarDia).toHaveBeenCalledWith('2027-01-01');
  expect(tela.queryByText('Ir para data')).toBeNull();
  fireEvent.press(tela.getByRole('button', { name: /^Escolher outra data/ }));
  fireEvent.changeText(tela.getByLabelText('Data (DD/MM/AAAA)'), '30/02/2026');
  fireEvent.press(tela.getByText('Ir para data'));
  expect(tela.getByRole('alert')).toBeTruthy();
});
test('agenda vazia mostra intervalo livre e acesso à inclusão rápida', async () => {
  const app = criarApp([]);
  const tela = render(<Agenda app={app} dia="2026-12-03" mudarDia={jest.fn()} />);
  await waitFor(() => expect(tela.getByLabelText('Agendar em horário livre, Dia inteiro')).toBeTruthy());
  fireEvent.press(tela.getByRole('button', { name: 'Novo atendimento' }));
  expect(app.abrir).toHaveBeenCalledWith('atendimento', 'Inclusão rápida', { dia: '2026-12-03' });
});
test('operacional recebido permite entrega e inclusão de outro animal', async () => {
  const app = criarApp([item]);
  const tela = render(<Operacional app={app} dia="2026-12-03" mudarDia={jest.fn()} />);
  await waitFor(() => expect(tela.getByText('Confirmar entrega')).toBeTruthy());
  fireEvent.press(tela.getByText('Confirmar entrega'));
  expect(app.abrir).toHaveBeenCalledWith('entrega', 'Finalizar atendimento', { item });
});

test('inclusão rápida reutiliza cliente, seleciona animal e cria recebido no bloco existente', async () => {
  const app = criarApp();
  app.requisitar.mockImplementation(async rota => {
    if (rota.endsWith('/animais')) return [item.animal];
    if (rota === '/servicos') return [{ id: 1, nome: 'Banho', ativo: true }];
    if (rota.startsWith('/agenda')) return [{ ...item.bloco, atendimentos: [] }];
    return { id: 10 };
  });
  const tela = render(<FormAtendimento app={app} dia="2026-12-03" clienteInicial={cliente} bloco={item.bloco} />);
  await waitFor(() => expect(tela.getByText('Thor')).toBeTruthy());
  fireEvent.press(tela.getByText('Thor'));
  fireEvent.press(tela.getByText('Banho'));
  fireEvent.changeText(tela.getByLabelText('Valor previsto (R$)'), '75,50');
  fireEvent.press(tela.getByText('Ainda aguardando'));
  fireEvent.press(tela.getByText('Salvar atendimento'));
  await waitFor(() => expect(app.concluir).toHaveBeenCalled());
  expect(app.requisitar).toHaveBeenLastCalledWith('/atendimentos', expect.objectContaining({
    metodo: 'POST', dados: expect.objectContaining({ animalId: 2, clienteId: 1, blocoHorarioId: 4, statusInicial: 'RECEBIDO', servicoIds: [1], valorPrevisto: '75.50' })
  }));
});
test('remanejamento manual para intervalo livre preserva dados individuais', async () => {
  const app = criarApp([]);
  const tela = render(<FormAtendimento app={app} dia="2026-12-03" item={item} inicioLivre="2026-12-03 10:00" somenteMover />);
  await waitFor(() => expect(app.requisitar).toHaveBeenCalledTimes(1));
  fireEvent.press(tela.getByText('Mover atendimento'));
  await waitFor(() => expect(app.concluir).toHaveBeenCalled());
  expect(app.requisitar).toHaveBeenLastCalledWith('/atendimentos/3', expect.objectContaining({ dados: {
    intervalo: { inicio: '2026-12-03T13:00:00.000Z', fim: '2026-12-03T14:00:00.000Z' }
  } }));
});
test('perfil exibe dívida, movimentação auditada e cobrança, permitindo correção', async () => {
  const app = criarApp();
  app.requisitar.mockImplementation(async rota => rota.endsWith('/financeiro') ? {
    saldo: '50.00',
    dividas: [{ id: 9, atendimento: { ...item, entregueEm: '2026-12-03T12:00:00Z' }, saldo: '50.00', valorAtual: '80.00', abatido: '30.00', saldoNaoCobrado: '50.00', statusPagamento: 'PARCIALMENTE_QUITADO', abatimentos: [{ id: 1, valor: '30.00', createdAt: '2026-12-03T12:00:00Z', movimentacao: { tipo: 'PAGAMENTO' } }], ajustes: [] }],
    movimentacoes: [{ id: 5, tipo: 'PAGAMENTO', valor: '30.00', createdAt: '2026-12-03T12:00:00Z', abatimentos: [{ id: 1, dividaId: 9, valor: '30.00' }], ajustes: [] }],
    cobrancas: [{ id: 7, confirmadaEm: '2026-12-03T12:00:00Z', valorTotal: '50.00', mensagem: 'Mensagem snapshot' }]
  } : { ...cliente, saldo: '50.00', saldoNaoCobrado: '50.00', animais: [item.animal] });
  const tela = render(<Perfil app={app} id={1} />);
  await waitFor(() => expect(tela.getByText('Mensagem snapshot')).toBeTruthy());
  fireEvent.press(tela.getByText('Corrigir valor final'));
  expect(app.abrir).toHaveBeenCalledWith('financeiro', 'Corrigir valor final', expect.objectContaining({ rota: '/dividas/9', correcao: true, inicial: '80.00' }));
  fireEvent.press(tela.getByText('Corrigir ou estornar'));
  expect(app.abrir).toHaveBeenCalledWith('financeiro', 'Corrigir ou estornar', expect.objectContaining({ rota: '/movimentacoes/5', correcao: true }));
});
test('agenda ocupada abre edição individual e operacional confirma recebimento', async () => {
  const app = criarApp([{ ...item.bloco, atendimentos: [item] }]);
  app.requisitar.mockImplementation(async rota =>
    rota.startsWith('/recorrencias/conflitos') ? [] : [{ ...item.bloco, atendimentos: [item] }]);
  const tela = render(<Agenda app={app} dia="2026-12-03" mudarDia={jest.fn()} />);
  await waitFor(() => expect(tela.getByRole('button', { name: 'Editar ou mover Thor' })).toBeTruthy());
  fireEvent.press(tela.getByRole('button', { name: 'Editar ou mover Thor' }));
  expect(app.abrir).toHaveBeenCalledWith('atendimento', 'Editar atendimento', expect.objectContaining({ item }));
  tela.unmount();
  app.requisitar.mockResolvedValue([{ ...item, statusOperacional: 'AGUARDANDO' }]);
  const operacional = render(<Operacional app={app} dia="2026-12-03" mudarDia={jest.fn()} />);
  await waitFor(() => expect(operacional.getByText('Confirmar retirada')).toBeTruthy());
  fireEvent.press(operacional.getByText('Confirmar retirada'));
  await waitFor(() => expect(app.atualizar).toHaveBeenCalled());
  expect(app.requisitar).toHaveBeenLastCalledWith('/atendimentos/3/status', expect.objectContaining({ metodo: 'PATCH', dados: { status: 'RECEBIDO' } }));
});

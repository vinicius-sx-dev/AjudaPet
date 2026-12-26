import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Navegacao } from '../src/navegacao';

const mockSilenciar = jest.fn();
const mockController = {
  init: jest.fn(), showTermsAndConditionsDialog: jest.fn(), startUpdatingLocation: jest.fn(),
  setDestinations: jest.fn(), setDestinationsWithToken: jest.fn(),
  startGuidance: jest.fn(), stopGuidance: jest.fn(),
  continueToNextDestination: jest.fn(), cleanup: jest.fn()
};
let mockChegada;
let mockPosicao;
const mockSetChegada = callback => { mockChegada = callback; };
const mockSetPosicao = callback => { mockPosicao = callback; };

jest.mock('../src/feedback', () => ({ useFeedback: () => ({ silenciar: mockSilenciar, emitir() {} }) }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: jest.fn(async () => {}), deactivateKeepAwake: jest.fn(async () => {}) }));
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: async () => ({ granted: true }),
  hasServicesEnabledAsync: async () => true
}));
jest.mock('@googlemaps/react-native-navigation-sdk', () => ({
  NavigationProvider: ({ children }) => children, NavigationView: () => null,
  RouteStatus: { OK: 'ok' }, NavigationSessionStatus: { OK: 'ok' }, TravelMode: { DRIVING: 0 },
  useNavigation: () => ({
    navigationController: mockController, setOnArrival: mockSetChegada, setOnLocationChanged: mockSetPosicao
  })
}));

const casa = id => ({ id, ordem: id, nome: 'Casa ' + id, ponto: { placeId: 'casa-' + id }, itens: [] });
const [a, b, c] = [1, 2, 3].map(casa);
const base = { id: null, nome: 'Petshop', ponto: { placeId: 'base' } };
const posicao = { lat: -24.5, lng: -51.6 };
const inicial = [a, b, c, base];

beforeEach(() => {
  jest.clearAllMocks();
  for (const [nome, fn] of Object.entries(mockController)) if (fn.mock) fn.mockResolvedValue('ok');
  // O SDK 0.19.1 devolve void aqui, e a posição chega depois pelo listener.
  mockController.startUpdatingLocation.mockImplementation(() => { setTimeout(() => mockPosicao?.(posicao), 0); });
  mockController.continueToNextDestination.mockResolvedValue({ waypoint: b.ponto });
});

test('R01/R04 GPS serializa remoção e reinclusão, usa token instalado e exibe fallback', async () => {
  const obterTrajeto = jest.fn().mockResolvedValueOnce({ routeToken: 'token-inicial', segundos: 90 })
    .mockResolvedValueOnce({ routeToken: 'token-rejeitado' }).mockResolvedValue(undefined);
  mockController.setDestinationsWithToken.mockResolvedValueOnce('ok').mockResolvedValueOnce('erro');
  const props = { rotaId: 7, expandida: true, obterTrajeto, registrarChegada: jest.fn() };
  const tela = render(<Navegacao {...props} destinos={inicial} />);
  fireEvent.press(tela.getByText('Iniciar navegação'));
  await tela.findByText('GPS · Casa 1');
  expect(mockController.setDestinationsWithToken).toHaveBeenCalledWith(expect.objectContaining({ routeToken: 'token-inicial' }));
  tela.rerender(<Navegacao {...props} destinos={inicial.map(item => ({ ...item }))} expandida={false} />);
  expect(obterTrajeto).toHaveBeenCalledTimes(1);
  const callbackAntigo = mockChegada;
  tela.rerender(<Navegacao {...props} destinos={[a, c, base]} />);
  await tela.findByText('Trajeto recalculado pelo GPS');
  expect(mockController.stopGuidance).toHaveBeenCalled();
  expect(mockController.setDestinations.mock.lastCall[0].map(item => item.placeId)).toEqual(['casa-1', 'casa-3', 'base']);
  act(() => callbackAntigo({ waypoint: a.ponto }));
  expect(props.registrarChegada).not.toHaveBeenCalled();
  tela.rerender(<Navegacao {...props} destinos={[b, c, base]} />);
  await tela.findByText('GPS · Casa 2');
  tela.rerender(<Navegacao {...props} destinos={[c, base]} />);
  await tela.findByText('GPS · Casa 3');
  tela.rerender(<Navegacao {...props} destinos={[b, c, base]} />);
  await tela.findByText('GPS · Casa 2');
  expect(mockController.setDestinations.mock.lastCall[0].map(item => item.placeId)).toEqual(['casa-2', 'casa-3', 'base']);
});

test('R02/R03 chegada duplicada não reinicia GPS e confirmação avança nativamente', async () => {
  const props = { rotaId: 8, expandida: true, obterTrajeto: jest.fn().mockResolvedValue({}),
    registrarChegada: jest.fn().mockResolvedValue(undefined) };
  const tela = render(<Navegacao {...props} destinos={inicial} />);
  fireEvent.press(tela.getByText('Iniciar navegação'));
  await tela.findByText('GPS · Casa 1');
  act(() => {
    mockChegada({ waypoint: a.ponto });
    mockChegada({ waypoint: a.ponto });
  });
  await waitFor(() => expect(props.registrarChegada).toHaveBeenCalledTimes(1));
  expect(mockSilenciar).toHaveBeenLastCalledWith(false);
  tela.rerender(<Navegacao {...props} destinos={inicial} aguardando />);
  await tela.findByText('GPS · Aguardando atendimento');
  tela.rerender(<Navegacao {...props} destinos={[b, c, base]} />);
  await tela.findByText('GPS · Casa 2');
  expect(mockController.continueToNextDestination).toHaveBeenCalledTimes(1);
  expect(props.obterTrajeto).toHaveBeenCalledTimes(1);
});

test('R02 desmontar durante cálculo pendente não volta a orientar', async () => {
  let entregar;
  const obterTrajeto = jest.fn().mockImplementation(() => new Promise(resolve => { entregar = resolve; }));
  const tela = render(<Navegacao rotaId={9} expandida destinos={inicial} obterTrajeto={obterTrajeto} />);
  fireEvent.press(tela.getByText('Iniciar navegação'));
  await waitFor(() => expect(obterTrajeto).toHaveBeenCalledTimes(1));
  tela.unmount();
  entregar({ routeToken: 'tardio' });
  await waitFor(() => expect(mockController.cleanup).toHaveBeenCalled());
  expect(mockController.startGuidance).not.toHaveBeenCalled();
});

test('R02 revisão que retorna à fila anterior corrige chamada nativa obsoleta em andamento', async () => {
  let resolver;
  mockController.setDestinations.mockResolvedValueOnce('ok').mockImplementationOnce(() => new Promise(resolve => { resolver = resolve; }));
  const props = { rotaId: 10, expandida: true, obterTrajeto: jest.fn().mockResolvedValue({}) };
  const tela = render(<Navegacao {...props} destinos={inicial} />);
  fireEvent.press(tela.getByText('Iniciar navegação'));
  await tela.findByText('GPS · Casa 1');
  tela.rerender(<Navegacao {...props} destinos={[a, c, base]} />);
  await waitFor(() => expect(mockController.setDestinations).toHaveBeenCalledTimes(2));
  tela.rerender(<Navegacao {...props} destinos={inicial} />);
  resolver('ok');
  await waitFor(() => expect(mockController.setDestinations).toHaveBeenCalledTimes(3));
  expect(mockController.setDestinations.mock.lastCall[0].map(item => item.placeId)).toEqual(['casa-1', 'casa-2', 'casa-3', 'base']);
});

test('navegando, o mapa ocupa a tela; na chegada volta a lista e a tela pode apagar', async () => {
  const { activateKeepAwakeAsync, deactivateKeepAwake } = require('expo-keep-awake');
  const aoNavegar = jest.fn();
  const verParadas = jest.fn();
  const props = { rotaId: 11, expandida: true, aoNavegar, verParadas, obterTrajeto: jest.fn().mockResolvedValue({}), registrarChegada: jest.fn() };
  const tela = render(<Navegacao {...props} destinos={inicial} />);
  expect(tela.queryByText('Ver paradas')).toBeNull();
  fireEvent.press(tela.getByText('Iniciar navegação'));
  await tela.findByText('GPS · Casa 1');
  expect(aoNavegar).toHaveBeenLastCalledWith(true);
  expect(activateKeepAwakeAsync).toHaveBeenCalledTimes(1);
  tela.rerender(<Navegacao {...props} destinos={inicial} cheia />);
  fireEvent.press(tela.getByText('Ver paradas'));
  expect(verParadas).toHaveBeenCalled();
  tela.rerender(<Navegacao {...props} destinos={inicial} aguardando />);
  await waitFor(() => expect(aoNavegar).toHaveBeenLastCalledWith(false));
  expect(deactivateKeepAwake).toHaveBeenCalledTimes(1);
});

import { useFeedback } from './feedback';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import * as Location from 'expo-location';
import {
  MapView, NavigationProvider, NavigationView, NavigationSessionStatus, RouteStatus, TravelMode, useNavigation
} from '@googlemaps/react-native-navigation-sdk';
import { Botao, Erro, Texto, estilo } from './ui';
import destinosGps from './destinos.cjs';

const { assinatura, mesmoWaypoint, chegadaCorreta, filaSerial, marcadoresRota } = destinosGps;
const executarNativo = filaSerial();
const termos = { companyName: 'AjudaPet', title: 'Navegação do Google Maps' };

function waypoint({ ponto, nome }) {
  return ponto.placeId ? { placeId: ponto.placeId, title: nome } : {
    title: nome, position: { lat: ponto.lat, lng: ponto.lng }
  };
}

function useOrientacao(props) {
  const { silenciar } = useFeedback();
  const { navigationController: controller, setOnArrival, setOnLocationChanged, setOnRemainingTimeOrDistanceChanged } = useNavigation();
  const [ativa, definirAtiva] = useState(false);
  const [ocupado, definirOcupado] = useState(false);
  const [pausada, definirPausada] = useState(false);
  const [confirmacaoManual, definirConfirmacaoManual] = useState(false);
  const [erro, definirErro] = useState('');
  const [mapa, definirMapa] = useState();
  const [mapaPronto, definirMapaPronto] = useState(false);
  const recebeuMapa = useCallback(controller => definirMapa(controller), []);
  const pronto = useCallback(() => definirMapaPronto(true), []);
  const [posicoesTrajeto, definirPosicoesTrajeto] = useState(null);
  const marcadores = useRef(new Map());
  const alterarMarcadores = useRef(filaSerial());
  const desejados = marcadoresRota(props.rotaId, props.destinos ?? [], { ...posicoesTrajeto, ...props.posicoes });
  const chaveMarcadores = JSON.stringify(desejados);
  const [estimativa, definirEstimativa] = useState('');
  const [eta, definirEta] = useState('');
  const atual = useRef(props);
  atual.current = props;
  const sessao = useRef(null);
  if (!sessao.current) sessao.current = {
    executar: executarNativo, geracao: 0, viva: true, iniciada: false, deseja: false
  };
  const s = sessao.current;
  const chave = props.destinos && assinatura(props.destinos);

  useEffect(() => {
    s.viva = true;
    return () => {
      s.viva = false;
      s.deseja = false;
      s.geracao++;
      s.abortar?.abort();
      s.cancelarPosicao?.();
      setOnArrival(null);
      setOnLocationChanged(null);
      setOnRemainingTimeOrDistanceChanged?.(null);
      silenciar?.(false);
      void s.executar(() => controller.cleanup()).catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (!mapa || !mapaPronto) return;
    let cancelado = false;
    void alterarMarcadores.current(async () => {
      const proximo = new Map(desejados.map(item => [item.id, item]));
      for (const [id, anterior] of marcadores.current) {
        if (cancelado) return;
        if (anterior.mapa === mapa && proximo.has(id)) continue;
        if (anterior.mapa === mapa) await mapa.removeMarker(id);
        marcadores.current.delete(id);
      }
      for (const item of desejados) {
        if (cancelado) return;
        if (JSON.stringify(marcadores.current.get(item.id)?.item) === JSON.stringify(item)) continue;
        await mapa.addMarker(item);
        marcadores.current.set(item.id, { mapa, item });
      }
    }).catch(() => {
      if (!cancelado) definirEstimativa('Marcadores indisponíveis. Consulte a lista numerada.');
    });
    return () => { cancelado = true; };
  }, [mapa, mapaPronto, chaveMarcadores]);

  function localizacao() {
    return new Promise((resolver, rejeitar) => {
      function concluir(falha, ponto) {
        clearTimeout(timer);
        s.cancelarPosicao = null;
        setOnLocationChanged(null);
        if (falha) rejeitar(falha); else resolver(ponto);
      }
      const timer = setTimeout(() => concluir(new Error('O GPS ainda não tem uma posição válida.')), 12000);
      s.cancelarPosicao = () => concluir(new Error('Localização cancelada.'));
      setOnLocationChanged(ponto => {
        if (Number.isFinite(ponto.lat) && Number.isFinite(ponto.lng)) concluir(null, ponto);
      });
      controller.startUpdatingLocation().catch(concluir);
    });
  }

  function sincronizar(iniciar = false) {
    if (iniciar) {
      s.deseja = true;
      definirPausada(false);
    }
    if (!s.deseja) return;
    const geracao = ++s.geracao;
    s.abortar?.abort();
    s.cancelarPosicao?.();
    const vigente = () => s.viva && s.deseja && geracao === s.geracao;
    definirOcupado(true);
    definirErro('');
    definirConfirmacaoManual(false);
    definirEta('');
    void s.executar(async () => {
      if (!vigente()) return;
      const { destinos, aguardando, chegouBase, obterTrajeto } = atual.current;
      if (chegouBase) {
        if (s.orientando) await controller.stopGuidance();
        s.orientando = false;
        silenciar?.(false);
        return;
      }
      const anterior = s.destinos;
      const chegou = s.chegou;
      setOnArrival(null);
      setOnRemainingTimeOrDistanceChanged?.(null);
      if (s.orientando) {
        await controller.stopGuidance();
        s.orientando = false;
        silenciar?.(false);
      }
      if (!destinos || aguardando || chegouBase) return;
      if (!s.iniciada) {
        if (!(await Location.requestForegroundPermissionsAsync()).granted || !await Location.hasServicesEnabledAsync()) {
          throw new Error('Autorize e ative a localização para orientar o trajeto.');
        }
        if (!vigente()) return;
        if (!await controller.showTermsAndConditionsDialog()) throw new Error('Aceite os termos do Google Maps para iniciar.');
        if (!vigente()) return;
        if (await controller.init() !== NavigationSessionStatus.OK) throw new Error('O GPS integrado não pôde ser inicializado.');
        s.iniciada = true;
      }
      if (!vigente()) return;
      const usaAvanco = chegou !== undefined && anterior?.[0]?.id === chegou &&
        assinatura(anterior.slice(1)) === assinatura(destinos);
      const mesmaFila = s.destinos && assinatura(s.destinos) === assinatura(destinos) && chegou === undefined;
      if (usaAvanco) {
        s.destinos = null;
        const proximo = await controller.continueToNextDestination();
        if ((proximo.routeStatus !== undefined && proximo.routeStatus !== RouteStatus.OK) ||
            !mesmoWaypoint(destinos[0].ponto, proximo.waypoint)) {
          throw new Error('O GPS não confirmou o próximo destino.');
        }
      } else if (!mesmaFila) {
        const posicao = await localizacao();
        if (!vigente()) return;
        const controle = new AbortController();
        s.abortar = controle;
        const trajeto = await obterTrajeto(posicao, destinos, controle.signal);
        if (!vigente()) return;
        const posicoes = Object.fromEntries(destinos.flatMap((destino, i) => {
          const ponto = trajeto?.trechos?.[i]?.endLocation?.latLng;
          return Number.isFinite(ponto?.latitude) && Number.isFinite(ponto?.longitude)
            ? [[destino.id ?? 'base', { lat: ponto.latitude, lng: ponto.longitude }]] : [];
        }));
        definirPosicoesTrajeto(posicoes);
        const displayOptions = { showDestinationMarkers:
          marcadoresRota(props.rotaId, destinos, { ...posicoes, ...props.posicoes }).length !== destinos.length };
        let status;
        s.destinos = null;
        if (trajeto?.routeToken) {
          try {
            status = await controller.setDestinationsWithToken({ routeToken: trajeto.routeToken, travelMode: TravelMode.DRIVING, displayOptions });
          } catch {
            status = undefined;
          }
        }
        if (!vigente()) return;
        if (status === RouteStatus.OK) {
          definirEstimativa(trajeto.segundos === undefined ? '' : 'Estimativa do trajeto · ' + Math.round(trajeto.segundos / 60) + ' min');
        } else {
          status = await controller.setDestinations(destinos.map(waypoint), { displayOptions });
          definirEstimativa('Trajeto recalculado pelo GPS');
        }
        if (status !== RouteStatus.OK) throw new Error('O GPS não encontrou um trajeto para as paradas selecionadas.');
      }
      s.destinos = destinos;
      s.chegou = undefined;
      if (!vigente()) return;
      let recebido = false;
      const destino = destinos[0];
      const ponto = s.ultimoDestino?.ponto;
      const repetido = ponto && s.ultimoDestino.id !== destino.id && mesmoWaypoint(ponto, {
        placeId: destino.ponto.placeId, position: destino.ponto
      });
      const vigenteNoPlano = () => vigente() && atual.current.destinos &&
        assinatura(atual.current.destinos) === assinatura(destinos);
      const registrar = () => {
        if (!vigenteNoPlano() || recebido) return;
        recebido = true;
        s.chegou = destino.id;
        s.ultimoDestino = destino;
        definirConfirmacaoManual(false);
        void s.executar(async () => {
          if (!vigente()) return;
          await controller.stopGuidance();
          s.orientando = false;
          silenciar?.(false);
          if (vigente()) await atual.current.registrarChegada(destino.id);
        }).catch(erro => { if (vigente()) falhar(erro); });
      };
      s.chegadaManual = registrar;
      setOnArrival(evento => {
        if (!vigenteNoPlano() || recebido) return;
        if (!chegadaCorreta(destino, evento) || repetido) {
          if (repetido || !evento.waypoint?.placeId) definirConfirmacaoManual(true);
          return;
        }
        registrar();
      });
      setOnRemainingTimeOrDistanceChanged?.(dados => {
        if (!vigenteNoPlano() || recebido || !Number.isFinite(dados.seconds) || !Number.isFinite(dados.meters)) return;
        const minutos = Math.max(0, Math.round(dados.seconds / 60));
        const km = (Math.max(0, dados.meters) / 1000).toFixed(1).replace('.', ',');
        definirEta('GPS até a próxima parada · ' + minutos + ' min · ' + km + ' km');
      });
      await controller.startGuidance();
      s.orientando = true;
      if (!vigente()) {
        await controller.stopGuidance();
        s.orientando = false;
        return;
      }
      silenciar?.(true);
      definirAtiva(true);
    }).catch(falha => {
      if (vigente()) falhar(falha);
    }).finally(() => {
      if (vigente()) definirOcupado(false);
    });
  }

  function pausar() {
    s.deseja = false;
    s.geracao++;
    s.abortar?.abort();
    s.cancelarPosicao?.();
    setOnArrival(null);
    setOnRemainingTimeOrDistanceChanged?.(null);
    definirPausada(true);
    definirConfirmacaoManual(false);
    definirOcupado(false);
    void s.executar(async () => {
      if (s.orientando) await controller.stopGuidance();
      s.orientando = false;
      silenciar?.(false);
    }).catch(falhar);
  }

  function falhar(falha) {
    if (!s.viva) return;
    s.destinos = null;
    s.chegou = undefined;
    s.deseja = false;
    s.iniciada = false;
    s.orientando = false;
    setOnArrival(null);
    setOnLocationChanged(null);
    setOnRemainingTimeOrDistanceChanged?.(null);
    silenciar?.(false);
    definirAtiva(false);
    definirMapaPronto(false);
    definirMapa(undefined);
    definirOcupado(false);
    definirErro(falha.message?.length < 160 ? falha.message : 'O GPS integrado está indisponível.');
    void s.executar(() => controller.cleanup()).catch(() => {});
  }

  useEffect(() => {
    sincronizar();
  }, [chave, props.aguardando, props.chegouBase]);

  return { ativa, ocupado, pausada, confirmacaoManual, erro, estimativa, eta, chave, recebeuMapa, pronto,
    iniciar: () => sincronizar(true), pausar, registrarChegadaManual: () => s.chegadaManual?.() };
}

function Orientacao(props) {
  const { ativa, ocupado, pausada, confirmacaoManual, erro, estimativa, eta, chave,
    recebeuMapa, pronto, iniciar, pausar, registrarChegadaManual } = useOrientacao(props);
  return <>
    <View style={{ height: ativa ? props.expandida ? 320 : 120 : 0 }}>
      {ativa && <NavigationView style={{ flex: 1 }} onMapViewControllerCreated={recebeuMapa} onMapReady={pronto} />}
    </View>
    {props.chegouBase ? <Texto>GPS · Chegada à base</Texto> :
      props.aguardando ? <Texto>GPS · Aguardando atendimento</Texto> :
      ocupado ? <Texto>GPS · Sincronizando orientação…</Texto> :
      pausada ? <Texto>GPS · Orientação pausada</Texto> :
      ativa && props.destinos?.[0] && <Texto>GPS · {props.destinos[0].nome}</Texto>}
    {ativa && !pausada && !ocupado && !props.aguardando && !props.chegouBase && <>
      {estimativa ? <Texto suave>{estimativa}</Texto> : null}
      {eta ? <Texto suave>{eta}</Texto> : null}
    </>}
    {props.expandida && <View style={estilo.linha}>
      {(!ativa || pausada) && !props.aguardando && !props.chegouBase && <Botao
        titulo={erro ? 'Tentar orientação novamente' : pausada || props.retomada ? 'Retomar orientação' : 'Iniciar orientação'} disabled={ocupado || !chave}
        onPress={iniciar} />}
      {ativa && !pausada && !props.aguardando && !props.chegouBase &&
        <Botao titulo="Pausar orientação" tipo="leve" onPress={pausar} />}
      {confirmacaoManual && <Botao titulo="Registrar chegada nesta parada" tipo="leve" onPress={registrarChegadaManual} />}
      <Erro mensagem={erro} />
    </View>}
  </>;
}

export function Navegacao(props) {
  return <NavigationProvider termsAndConditionsDialogOptions={termos}>
    <Orientacao {...props} />
  </NavigationProvider>;
}

export function PreviaMapa({ rota }) {
  const [mapa, definirMapa] = useState();
  const [pronto, definirPronto] = useState(false);
  const [erro, definirErro] = useState(false);
  const recebeuMapa = useCallback(controller => definirMapa(controller), []);
  const mapaPronto = useCallback(() => definirPronto(true), []);
  const { centro, zoom, pontos } = rota.mapaGeral;
  useEffect(() => {
    if (!mapa || !pronto) return;
    let cancelado = false;
    const destinos = [...rota.paradas.map((item, i) => ({ ...item, ordem: i + 1 })),
      { id: null, ponto: rota.destino, nome: rota.retorno }];
    void (async () => {
      await mapa.addPolyline({ id: 'previa', points: pontos, strokeColor: '#b81f60', strokeWidth: 5 });
      for (const marker of marcadoresRota('previa', destinos)) {
        if (cancelado) break;
        await mapa.addMarker(marker);
      }
    })().catch(() => { if (!cancelado) definirErro(true); });
    return () => { cancelado = true; };
  }, [mapa, pronto, rota]);
  if (erro) return <Texto suave>Mapa da prévia indisponível. Consulte a lista ordenada.</Texto>;
  return <MapView style={{ height: 280, width: '100%' }} initialCameraPosition={{ target: centro, zoom }}
    onMapViewControllerCreated={recebeuMapa} onMapReady={mapaPronto} />;
}

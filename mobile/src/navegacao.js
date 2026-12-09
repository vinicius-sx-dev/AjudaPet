import { useFeedback } from './feedback';
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import * as Location from 'expo-location';
import {
  NavigationProvider, NavigationView, NavigationSessionStatus, RouteStatus, useNavigation
} from '@googlemaps/react-native-navigation-sdk';
import { Botao, Erro, Texto, estilo } from './ui';

const termos = { companyName: 'AjudaPet', title: 'Navegação do Google Maps' };

function waypoint(ponto, titulo) {
  return ponto.placeId ? { placeId: ponto.placeId, title: titulo } : {
    title: titulo, position: { lat: ponto.lat, lng: ponto.lng }
  };
}

function Orientacao({ paradas, destino, expandida }) {
  const { silenciar } = useFeedback();
  const { navigationController, setOnArrival, setOnLocationChanged } = useNavigation();
  const [ativo, definirAtivo] = useState(false);
  const [ocupado, definirOcupado] = useState(false);
  const [erro, definirErro] = useState('');
  const [proximo, definirProximo] = useState('');
  const operacao = useRef(null);
  const vivo = useRef(true);
  const controlador = useRef(navigationController);
  const fila = useRef([]);

  useEffect(() => {
    vivo.current = true;
    const controller = controlador.current;
    return () => {
      vivo.current = false;
      silenciar?.(false);
      setOnArrival(null);
      setOnLocationChanged(null);
      void Promise.resolve(operacao.current).catch(() => {}).then(() =>
        controller.cleanup().catch(() => {}));
    };
  }, []);

  function iniciar() {
    if (operacao.current) return;
    definirOcupado(true);
    definirErro('');
    const executar = async () => {
      const controller = controlador.current;
      if (!(await Location.requestForegroundPermissionsAsync()).granted || !(await Location.hasServicesEnabledAsync())) {
        throw new Error('Autorize e ative a localização para orientar o trajeto.');
      }
      if (!await controller.showTermsAndConditionsDialog()) throw new Error('Aceite os termos do Google Maps para iniciar.');
      if (await controller.init() !== NavigationSessionStatus.OK) throw new Error('O GPS integrado não pôde ser inicializado.');
      if (!vivo.current) return;
      try {
        await new Promise((resolver, rejeitar) => {
          const timer = setTimeout(() => rejeitar(new Error('O GPS ainda não tem uma posição válida.')), 12000);
          setOnLocationChanged(ponto => {
            if (!Number.isFinite(ponto.lat) || !Number.isFinite(ponto.lng)) return;
            clearTimeout(timer);
            resolver();
          });
          controller.startUpdatingLocation().catch(erro => { clearTimeout(timer); rejeitar(erro); });
        });
      } finally {
        setOnLocationChanged(null);
      }
      if (!vivo.current) return;
      fila.current = [...paradas.map((parada, i) => waypoint(parada.ponto, (i + 1) + '. ' + parada.nome)), waypoint(destino, 'Petshop')];
      if (await controller.setDestinations(fila.current) !== RouteStatus.OK) {
        throw new Error('O GPS não encontrou um trajeto para as paradas selecionadas.');
      }
      if (!vivo.current) return;
      setOnArrival(evento => {
        if (!vivo.current) return;
        if (evento.isFinalDestination) {
          definirProximo('Chegada à base');
          void controller.stopGuidance().catch(() => {});
          return;
        }
        fila.current.shift();
        definirProximo(fila.current[0]?.title ?? 'Petshop');
        void controller.continueToNextDestination().then(() => controller.startGuidance())
          .catch(() => definirErro('Não foi possível avançar para o próximo destino.'));
      });
      definirProximo(fila.current[0].title);
      silenciar?.(true);
      await controller.startGuidance();
      if (vivo.current) definirAtivo(true);
    };
    operacao.current = executar().catch(async falha => {
      silenciar?.(false);
      setOnArrival(null);
      await controlador.current.cleanup().catch(() => {});
      if (vivo.current) definirErro(falha.message?.length < 160 ? falha.message : 'O GPS integrado está indisponível.');
    }).finally(() => {
      operacao.current = null;
      if (vivo.current) definirOcupado(false);
    });
  }

  return <>
    <View style={{ height: expandida ? 320 : ativo ? 120 : 0 }}>
      {ativo && <NavigationView style={{ flex: 1 }} />}
    </View>
    {proximo ? <Texto>GPS · {proximo}</Texto> : null}
    {expandida && <View style={estilo.linha}>
      {!ativo && <Botao titulo={ocupado ? 'Localizando…' : 'Iniciar orientação'} disabled={ocupado} onPress={iniciar} />}
      <Erro mensagem={erro} />
    </View>}
  </>;
}

export function Navegacao(props) {
  return <NavigationProvider termsAndConditionsDialogOptions={termos}>
    <Orientacao {...props} />
  </NavigationProvider>;
}

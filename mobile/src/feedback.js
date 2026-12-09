import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Haptics from 'expo-haptics';

const chave = 'ajudapet.feedback';
const Contexto = createContext({ preferencias: {}, reduzir: true, emitir: () => {} });
const sons = {
  toque: [require('../assets/sons/toque.wav'), 0.14],
  encaixe: [require('../assets/sons/encaixe.wav'), 0.20],
  sucesso: [require('../assets/sons/sucesso.wav'), 0.21],
  erro: [require('../assets/sons/erro.wav'), 0.16]
};

export function Feedback({ children }) {
  const [preferencias, definir] = useState({ sons: false, vibracao: false });
  const [reduzir, definirReducao] = useState(true);
  const orientando = useRef(false);
  const anterior = useRef(0);
  const player = useRef(null);
  useEffect(() => {
    let montado = true;
    AccessibilityInfo.isReduceMotionEnabled().then(valor => { if (montado) definirReducao(valor); }).catch(() => {});
    const movimento = AccessibilityInfo.addEventListener('reduceMotionChanged', definirReducao);
    SecureStore.getItemAsync(chave).then(valor => {
      if (valor && montado) definir(JSON.parse(valor));
    }).catch(() => {});
    return () => { montado = false; movimento.remove(); player.current?.remove(); };
  }, []);

  async function alternar(campo) {
    const novas = { ...preferencias, [campo]: !preferencias[campo] };
    await SecureStore.setItemAsync(chave, JSON.stringify(novas));
    definir(novas);
  }

  function silenciar(navegando) {
    orientando.current = navegando;
    if (navegando) player.current?.pause();
  }

  function emitir(evento) {
    if (orientando.current || Date.now() - anterior.current < 100) return;
    anterior.current = Date.now();
    if (preferencias.vibracao) {
      const resposta = evento === 'erro' ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
        : evento === 'sucesso' ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
          : Haptics.selectionAsync();
      void resposta.catch(() => {});
    }
    if (!preferencias.sons) return;
    const [asset, volume] = sons[evento];
    try {
      const { createAudioPlayer } = require('expo-audio');
      if (!player.current) player.current = createAudioPlayer(asset);
      else player.current.replace(asset);
      player.current.volume = volume;
      player.current.play();
    } catch {
      // Visual feedback does not depend on native audio.
    }
  }
  return <Contexto.Provider value={{ preferencias, alternar, emitir, silenciar, reduzir }}>{children}</Contexto.Provider>;
}

export const useFeedback = () => useContext(Contexto);

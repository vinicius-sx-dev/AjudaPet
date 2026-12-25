import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { AudioPlayer } from 'expo-audio';
import { AccessibilityInfo } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Haptics from 'expo-haptics';

const chave = 'ajudapet.feedback';
type Evento = 'toque' | 'encaixe' | 'sucesso' | 'erro';
type Preferencias = { sons: boolean; vibracao: boolean };
interface ValorFeedback {
  preferencias: Preferencias; reduzir: boolean; emitir: (evento: Evento) => void;
  alternar: (campo: keyof Preferencias) => Promise<void>; silenciar: (navegando: boolean) => void;
}

const Contexto = createContext<ValorFeedback>({ 
  preferencias: { sons: false, vibracao: false }, reduzir: true, emitir: () => {}, alternar: async () => {}, silenciar: () => {}
});
const sons: Record<Evento, [number, number]> = {
  toque: [require('../assets/sons/toque.wav'), 0.14],
  encaixe: [require('../assets/sons/encaixe.wav'), 0.20],
  sucesso: [require('../assets/sons/sucesso.wav'), 0.21],
  erro: [require('../assets/sons/erro.wav'), 0.16]
};

export function Feedback({ children }: { children: ReactNode }) {
  const [preferencias, definir] = useState<Preferencias>({ sons: false, vibracao: false });
  const [reduzir, definirReducao] = useState(true);
  const orientando = useRef(false);
  const anterior = useRef(0);
  const player = useRef<AudioPlayer | null>(null);
  useEffect(() => {
    let montado = true;
    AccessibilityInfo.isReduceMotionEnabled().then(valor => { if (montado) definirReducao(valor); }).catch(() => {});
    const movimento = AccessibilityInfo.addEventListener('reduceMotionChanged', definirReducao);
    SecureStore.getItemAsync(chave).then(valor => {
      if (valor && montado) definir(JSON.parse(valor));
    }).catch(() => {});
    return () => { montado = false; movimento.remove(); player.current?.remove(); };
  }, []);

  async function alternar(campo: keyof Preferencias) {
    const novas = { ...preferencias, [campo]: !preferencias[campo] };
    await SecureStore.setItemAsync(chave, JSON.stringify(novas));
    definir(novas);
  }

  function silenciar(navegando: boolean) {
    orientando.current = navegando;
    if (navegando) player.current?.pause();
  }

  function emitir(evento: Evento) {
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
      const { createAudioPlayer } = require('expo-audio') as typeof import('expo-audio');
      const atual = player.current;
      if (atual) atual.replace(asset);
      const tocador = player.current = atual ?? createAudioPlayer(asset);
      tocador.volume = volume;
      tocador.play();
    } catch {
      // Visual feedback does not depend on native audio.
    }
  }
  return <Contexto.Provider value={{ preferencias, alternar, emitir, silenciar, reduzir }}>{children}</Contexto.Provider>;
}

export const useFeedback = () => useContext(Contexto);

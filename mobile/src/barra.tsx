import { useEffect, useRef } from 'react';
import { Animated, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { useFeedback } from './feedback';
import type { Aba } from './gestos';
import { Icone, Plaquinha, type NomeIcone } from './marca';
import { cores, fontes } from './theme';

export const abas: { nome: Aba; icone: NomeIcone }[] = [
  { nome: 'Agenda', icone: 'agenda' }, { nome: 'Operacional', icone: 'operacional' }, { nome: 'Clientes', icone: 'clientes' },
  { nome: 'Gestão', icone: 'gestao' }, { nome: 'Ajuda', icone: 'ajuda' }
];

// A barra é uma coleira: a faixa magenta segura a plaquinha, que desliza até a aba aberta.
export function BarraAbas({ aba, trocar }: { aba: Aba; trocar: (aba: Aba) => void }) {
  const { emitir, reduzir } = useFeedback();
  const { width } = useWindowDimensions();
  const largura = width / abas.length;
  const destino = abas.findIndex(item => item.nome === aba) * largura;
  const posicao = useRef(new Animated.Value(destino)).current;
  useEffect(() => {
    if (reduzir) posicao.setValue(destino);
    else Animated.spring(posicao, { toValue: destino, useNativeDriver: true, speed: 18, bounciness: 7 }).start();
  }, [destino, posicao, reduzir]);
  return <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: cores.cartao, borderTopWidth: 5, borderColor: cores.marca, paddingBottom: 5 }}>
    <Animated.View pointerEvents="none" style={{ position: 'absolute', top: -5, left: 0, width: largura, alignItems: 'center',
      transform: [{ translateX: posicao }] }}>
      <Plaquinha tamanho={40} />
    </Animated.View>
    {abas.map(({ nome, icone }) => {
      const aberta = nome === aba;
      return <Pressable key={nome} accessibilityRole="tab" accessibilityLabel={nome} accessibilityState={{ selected: aberta }}
        onPress={() => { emitir('toque'); trocar(nome); }} style={{ width: largura, alignItems: 'center', paddingTop: 11, gap: 10 }}>
        <Icone nome={icone} tamanho={24} cor={aberta ? cores.cartao : cores.suave} />
        <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ fontFamily: fontes.forte, fontSize: width < 350 ? 11 : 12.5, color: aberta ? cores.texto : cores.suave }}>{nome}</Text>
      </Pressable>;
    })}
  </View>;
}

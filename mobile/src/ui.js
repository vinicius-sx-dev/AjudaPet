import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

export const cores = {
  fundo: '#F2F6FA', cartao: '#FFFFFF', texto: '#142B3D', suave: '#435D72',
  azul: '#164F83', azulClaro: '#E0EDF9', ambar: '#764600', ambarClaro: '#FFF1D4',
  verde: '#16583D', verdeClaro: '#DEF4E6', vermelho: '#A92028', borda: '#CBD7E0'
};

export const estilo = StyleSheet.create({
  pagina: { padding: 16, gap: 14, paddingBottom: 28 },
  painel: { backgroundColor: cores.cartao, borderRadius: 14, padding: 14, gap: 9, borderWidth: 1, borderColor: cores.borda },
  titulo: { fontSize: 25, fontWeight: '800', color: cores.texto },
  subtitulo: { fontSize: 17, fontWeight: '700', color: cores.texto },
  texto: { fontSize: 15, color: cores.texto, lineHeight: 21 },
  suave: { fontSize: 14, color: cores.suave, lineHeight: 20 },
  linha: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  campo: { minHeight: 48, borderColor: cores.borda, borderWidth: 1, borderRadius: 10, padding: 11, color: cores.texto, backgroundColor: cores.cartao },
  botao: { minHeight: 45, paddingVertical: 10, paddingHorizontal: 13, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  erro: { color: cores.vermelho, fontSize: 15 }
});

export function Botao({ titulo, onPress, disabled, tipo = 'primario', selecionado }) {
  const leve = tipo === 'leve';
  const cor = tipo === 'perigo' ? cores.vermelho : tipo === 'verde' ? cores.verde : cores.azul;
  return <Pressable
    accessibilityRole="button" accessibilityState={{ disabled: Boolean(disabled), selected: Boolean(selecionado) }}
    disabled={disabled} onPress={onPress}
    style={({ pressed }) => [estilo.botao, { backgroundColor: leve ? cores.azulClaro : cor, opacity: disabled ? 0.45 : pressed ? 0.76 : 1 }]}
  ><Text style={{ color: leve ? cor : 'white', fontWeight: '700', fontSize: 14 }}>{titulo}</Text></Pressable>;
}

export function Campo({ rotulo, ...props }) {
  return <View style={{ gap: 4 }}>
    <Text style={estilo.suave}>{rotulo}</Text>
    <TextInput accessibilityLabel={rotulo} placeholderTextColor={cores.suave} style={estilo.campo} {...props} />
  </View>;
}

export function Texto({ children, suave }) {
  return <Text style={suave ? estilo.suave : estilo.texto}>{children}</Text>;
}

export function Erro({ mensagem }) {
  return mensagem ? <Text accessibilityRole="alert" style={estilo.erro}>{mensagem}</Text> : null;
}

export function Estado({ recurso, vazio, children }) {
  if (recurso.carregando) return <ActivityIndicator accessibilityLabel="Carregando" color={cores.azul} />;
  if (recurso.erro) return <View style={{ gap: 8 }}><Erro mensagem={recurso.erro} /><Botao titulo="Tentar novamente" onPress={recurso.recarregar} /></View>;
  if (vazio) return <Texto suave>{vazio}</Texto>;
  return children;
}

export function useDados(requisitar, rota, versao) {
  const [estado, setEstado] = useState({ carregando: Boolean(rota) });
  const [repetir, setRepetir] = useState(0);
  useEffect(() => {
    if (!rota) return;
    const controle = new AbortController();
    setEstado({ carregando: true });
    requisitar(rota, { signal: controle.signal })
      .then(dados => { if (!controle.signal.aborted) setEstado({ dados }); })
      .catch(erro => { if (!controle.signal.aborted) setEstado({ erro: erro.message }); });
    return () => controle.abort();
  }, [requisitar, rota, versao, repetir]);
  return { ...estado, recarregar: () => setRepetir(atual => atual + 1) };
}

export function useEnvio(requisitar) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const emAndamento = useRef(false);
  async function executar(acao) {
    if (emAndamento.current) return;
    emAndamento.current = true;
    setOcupado(true);
    setErro('');
    const enviar = async (rota, metodo, dados, idempotente = false) => {
      let registro;
      let chave;
      if (idempotente) {
        const assinatura = JSON.stringify([rota, metodo, dados]);
        registro = 'ajudapet.operacao.' + await digestStringAsync(CryptoDigestAlgorithm.SHA256, assinatura);
        chave = await SecureStore.getItemAsync(registro);
        if (!chave) {
          chave = randomUUID();
          await SecureStore.setItemAsync(registro, chave);
        }
      }
      const resultado = await requisitar(rota, { metodo, dados, chave });
      if (registro) await SecureStore.deleteItemAsync(registro);
      return resultado;
    };
    try {
      return await acao(enviar);
    } catch (falha) {
      setErro(falha.message);
      return undefined;
    } finally {
      emAndamento.current = false;
      setOcupado(false);
    }
  }
  return { executar, ocupado, erro };
}

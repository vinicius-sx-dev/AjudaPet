import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { cores } from './theme';
import erros from './erros.cjs';

export { cores };

export const estilo = StyleSheet.create({
  pagina: { padding: 16, gap: 16, paddingBottom: 28 },
  painel: { backgroundColor: cores.cartao, borderRadius: 14, padding: 12, gap: 8, borderWidth: 1, borderColor: cores.borda },
  horario: { fontSize: 17, fontWeight: '700', color: cores.texto, fontVariant: ['tabular-nums'] },
  valor: { fontSize: 14, fontWeight: '600', color: cores.texto, fontVariant: ['tabular-nums'] },
  titulo: { fontSize: 25, fontWeight: '700', color: cores.texto },
  subtitulo: { fontSize: 17, fontWeight: '700', color: cores.texto },
  texto: { fontSize: 15, color: cores.texto, lineHeight: 21 },
  suave: { fontSize: 14, color: cores.suave, lineHeight: 20 },
  linha: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  campo: { minHeight: 48, borderColor: cores.campoBorda, borderWidth: 1, borderRadius: 12, padding: 11, color: cores.texto, backgroundColor: cores.cartao },
  botao: { minHeight: 45, paddingVertical: 10, paddingHorizontal: 13, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  erro: { color: cores.vermelho, backgroundColor: cores.vermelhoClaro, borderRadius: 12, padding: 8, fontSize: 14 }
});

export function Botao({ titulo, onPress, disabled, tipo = 'primario', selecionado, compacto, icone }) {
  const leve = tipo === 'leve';
  const cor = tipo === 'perigo' ? cores.vermelho : tipo === 'verde' ? cores.verde : tipo === 'whatsapp' ? cores.whatsapp : cores.marca;
  return <Pressable
    accessibilityRole="button" accessibilityLabel={titulo} accessibilityState={{ disabled: Boolean(disabled), selected: Boolean(selecionado) }}
    disabled={disabled} onPress={onPress}
    style={({ pressed }) => [estilo.botao, compacto && { flex: 1, paddingHorizontal: 2, paddingVertical: 5, minHeight: 48 }, { backgroundColor: leve ? cores.marcaClara : pressed && cor === cores.marca ? cores.marcaPressionada : cor, opacity: disabled ? 0.45 : pressed && (leve || cor !== cores.marca) ? 0.78 : 1 }]}
  >{icone && <Text accessible={false} style={{ color: leve ? cores.marcaPressionada : cores.cartao, fontSize: 16 }}>{icone}</Text>}
    <Text style={{ color: leve ? cores.marcaPressionada : cores.cartao, fontWeight: '700', fontSize: compacto ? 12 : 14 }}>{titulo}</Text>
  </Pressable>;
}

export function Campo({ rotulo, erro, onFocus, onBlur, ...props }) {
  const [foco, definirFoco] = useState(false);
  return <View style={{ gap: 4 }}>
    <Text style={estilo.suave}>{rotulo}</Text>
    <TextInput accessibilityLabel={rotulo} placeholderTextColor={cores.suave} style={[estilo.campo, foco && { borderColor: cores.marca, borderWidth: 2 }, erro && { borderColor: cores.vermelho }]}
      onFocus={evento => { definirFoco(true); onFocus?.(evento); }} onBlur={evento => { definirFoco(false); onBlur?.(evento); }} {...props} />
    <Erro mensagem={erro} />
  </View>;
}

export function Texto({ children, suave }) {
  return <Text style={suave ? estilo.suave : estilo.texto}>{children}</Text>;
}

export function Erro({ mensagem }) {
  return mensagem ? <Text accessibilityRole="alert" style={estilo.erro}>{mensagem}</Text> : null;
}

export function Estado({ recurso, vazio, children }) {
  if (recurso.carregando) return <ActivityIndicator accessibilityLabel="Carregando" color={cores.marca} />;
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
      .catch(erro => { if (!controle.signal.aborted) setEstado({ erro: erros.mensagemDaFalha(erro) }); });
    return () => controle.abort();
  }, [requisitar, rota, versao, repetir]);
  return { ...estado, recarregar: () => setRepetir(atual => atual + 1) };
}

export function useEnvio(requisitar) {
  const [ocupado, setOcupado] = useState(false);
  const [falha, setFalha] = useState(null);
  const emAndamento = useRef(false);
  async function executar(acao) {
    if (emAndamento.current) return;
    emAndamento.current = true;
    setOcupado(true);
    setFalha(null);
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
      setFalha(falha);
      return undefined;
    } finally {
      emAndamento.current = false;
      setOcupado(false);
    }
  }
  return { executar, ocupado, campo: falha?.campo, erro: falha ? erros.mensagemDaFalha(falha) : '' };
}

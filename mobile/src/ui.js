import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { useFeedback } from './feedback';
import { cores } from './theme';
import erros from './erros.cjs';

export { cores };

export const estilo = StyleSheet.create({
  pagina: { padding: 16, gap: 16, paddingBottom: 28 },
  painel: { backgroundColor: cores.cartao, borderRadius: 16, shadowColor: cores.texto, shadowOpacity: 0.08, shadowRadius: 9, shadowOffset: { width: 0, height: 3 }, elevation: 1, padding: 12, gap: 8, borderWidth: 1, borderColor: cores.borda },
  horario: { fontSize: 17, fontWeight: '700', color: cores.texto, fontVariant: ['tabular-nums'] },
  valor: { fontSize: 14, fontWeight: '600', color: cores.texto, fontVariant: ['tabular-nums'] },
  titulo: { fontSize: 25, fontWeight: '700', color: cores.texto },
  subtitulo: { fontSize: 17, fontWeight: '700', color: cores.texto },
  texto: { fontSize: 15, color: cores.texto, lineHeight: 21 },
  suave: { fontSize: 14, color: cores.suave, lineHeight: 20 },
  linha: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  campo: { minHeight: 48, borderColor: cores.campoBorda, borderWidth: 1, borderRadius: 12, padding: 11, color: cores.texto, backgroundColor: cores.cartao },
  botao: { minHeight: 48, paddingVertical: 10, paddingHorizontal: 13, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  erro: { color: cores.vermelho, backgroundColor: cores.vermelhoClaro, borderRadius: 12, padding: 8, fontSize: 14 }
});

export function Botao({ titulo, onPress, disabled, tipo = 'primario', selecionado, compacto, icone }) {
  const leve = tipo === 'leve';
  const { emitir, reduzir: movimentoReduzido } = useFeedback();
  const escala = useRef(new Animated.Value(1)).current;
  const animar = (toValue, duration) => {
    if (!movimentoReduzido) Animated.timing(escala, { toValue, duration, useNativeDriver: true }).start();
  };
  const cor = tipo === 'perigo' ? cores.vermelho : tipo === 'verde' ? cores.verde : tipo === 'whatsapp' ? cores.whatsapp : cores.marca;
  return <Pressable
    accessibilityRole="button" accessibilityLabel={titulo} accessibilityState={{ disabled: Boolean(disabled), selected: Boolean(selecionado) }}
    disabled={disabled} onPress={onPress && (evento => { emitir('toque'); onPress(evento); })}
    onPressIn={() => animar(0.98, 80)} onPressOut={() => animar(1, 130)}
    style={({ pressed }) => [estilo.botao, compacto && { flex: 1, paddingHorizontal: 2, paddingVertical: 5, minHeight: 48 }, { backgroundColor: leve ? cores.marcaClara : pressed && cor === cores.marca ? cores.marcaPressionada : cor, opacity: disabled ? 0.45 : pressed && (leve || cor !== cores.marca) ? 0.78 : 1 }]}
  ><Animated.View style={{ alignItems: 'center', transform: [{ scale: escala }] }}>
    {icone && <Text accessible={false} style={{ color: leve ? cores.marcaPressionada : cores.cartao, fontSize: 16 }}>{icone}</Text>}
    <Text style={{ color: leve ? cores.marcaPressionada : cores.cartao, fontWeight: '700', fontSize: compacto ? 12 : 14 }}>{titulo}</Text>
    </Animated.View>
  </Pressable>;
}

export function Campo({ rotulo, erro, inputRef, onFocus, onBlur, ...props }) {
  const [foco, definirFoco] = useState(false);
  return <View style={{ gap: 4 }}>
    <Text style={estilo.suave}>{rotulo}</Text>
    <TextInput ref={inputRef} accessibilityLabel={rotulo} placeholderTextColor={cores.suave} style={[estilo.campo, foco && { borderColor: cores.marca, borderWidth: 2 }, erro && { borderColor: cores.vermelho }]}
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

const caches = new WeakMap();
const maxCache = 512 * 1024;
const maxResposta = 128 * 1024;

export function useDados(requisitar, rota, versao) {
  if (!caches.has(requisitar)) caches.set(requisitar, new Map());
  const cache = caches.get(requisitar);
  const [resposta, setResposta] = useState(null);
  const [repetir, setRepetir] = useState(0);
  const dados = rota ? (resposta?.cache === cache && resposta.rota === rota && resposta.valor !== undefined
    ? resposta.valor : cache.get(rota)?.valor) : undefined;
  const geracao = useRef(0);
  function gravar(valor) {
    cache.delete(rota);
    const tamanho = JSON.stringify(valor)?.length * 2;
    if (tamanho <= maxResposta && !valor?.mapa && !valor?.linha && !valor?.routeToken) {
      cache.set(rota, { valor, tamanho });
      let total = [...cache.values()].reduce((soma, entrada) => soma + entrada.tamanho, 0);
      while (cache.size > 80 || total > maxCache) {
        const chave = cache.keys().next().value;
        total -= cache.get(chave).tamanho;
        cache.delete(chave);
      }
    }
    setResposta({ cache, rota, valor });
  }
  function registrarErro(erro) {
    setResposta(anterior => ({ cache, rota, erro: erros.mensagemDaFalha(erro),
      valor: anterior?.cache === cache && anterior.rota === rota ? anterior.valor : undefined }));
  }
  async function conciliar() {
    const pedido = ++geracao.current;
    try {
      const valor = await requisitar(rota);
      if (geracao.current === pedido) gravar(valor);
    } catch (erro) {
      if (geracao.current === pedido) registrarErro(erro);
    }
  }
  useEffect(() => {
    if (!rota) return;
    const controle = new AbortController();
    const pedido = ++geracao.current;
    requisitar(rota, { signal: controle.signal })
      .then(dados => {
        if (!controle.signal.aborted && geracao.current === pedido) gravar(dados);
      })
      .catch(erro => {
        if (!controle.signal.aborted && geracao.current === pedido) registrarErro(erro);
      });
    return () => controle.abort();
  }, [cache, requisitar, rota, versao, repetir]);
  const erro = resposta?.cache === cache && resposta.rota === rota ? resposta.erro : undefined;
  return { dados, carregando: Boolean(rota && dados === undefined && !erro),
    erro: dados === undefined ? erro : undefined, erroAtualizacao: dados === undefined ? undefined : erro,
    conciliar, recarregar: () => setRepetir(atual => atual + 1) };
}

export function useEnvio(requisitar) {
  const [ocupado, setOcupado] = useState(false);
  const [falha, setFalha] = useState(null);
  const emAndamento = useRef(false);
  const controle = useRef(null);
  useEffect(() => () => controle.current?.abort(), []);
  async function executar(acao) {
    if (emAndamento.current) return;
    emAndamento.current = true;
    controle.current = new AbortController();
    setOcupado(true);
    setFalha(null);
    const enviar = async (rota, metodo, dados, idempotente = false, opcoes) => {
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
      const resultado = await requisitar(rota, { ...opcoes, metodo, dados, chave, signal: controle.current.signal });
      if (registro) await SecureStore.deleteItemAsync(registro);
      return resultado;
    };
    try {
      return await acao(enviar);
    } catch (falha) {
      if (!controle.current.signal.aborted) setFalha(falha);
      return undefined;
    } finally {
      controle.current = null;
      emAndamento.current = false;
      setOcupado(false);
    }
  }
  return { executar, cancelar: () => controle.current?.abort(), ocupado, campo: falha?.campo, erro: falha ? erros.mensagemDaFalha(falha) : '' };
}

import { useEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator, Alert, Animated, Pressable, StyleSheet, Text, TextInput, View, type GestureResponderEvent, type TextInputProps
} from 'react-native';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { useFeedback } from './feedback';
import { cores } from './theme';
import { ErroVisivel, mensagemDaFalha } from './erros';
import type { Enviar, Requisitar } from './tipos';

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
  botao: { minHeight: 48, minWidth: 48, paddingVertical: 10, paddingHorizontal: 13, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  erro: { color: cores.vermelho, backgroundColor: cores.vermelhoClaro, borderRadius: 12, padding: 8, fontSize: 14 }
});

interface PropsBotao {
  titulo: string; onPress?: (evento: GestureResponderEvent) => unknown; disabled?: boolean;
  tipo?: 'primario' | 'leve' | 'perigo' | 'verde' | 'whatsapp'; selecionado?: boolean; compacto?: boolean; icone?: string;
  // Usado quando o texto visível é curto demais para o leitor de tela.
  rotulo?: string; expandido?: boolean;
}

export function Botao({ titulo, onPress, disabled, tipo = 'primario', selecionado, compacto, icone, rotulo, expandido }: PropsBotao) {
  const leve = tipo === 'leve';
  const { emitir, reduzir: movimentoReduzido } = useFeedback();
  const escala = useRef(new Animated.Value(1)).current;
  const animar = (toValue: number, duration: number) => {
    if (!movimentoReduzido) Animated.timing(escala, { toValue, duration, useNativeDriver: true }).start();
  };
  const cor = tipo === 'perigo' ? cores.vermelho : tipo === 'verde' ? cores.verde : tipo === 'whatsapp' ? cores.whatsapp : cores.marca;
  return <Pressable
    accessibilityRole="button" accessibilityLabel={rotulo ?? titulo}
    accessibilityState={{ disabled: Boolean(disabled), selected: Boolean(selecionado), ...(expandido !== undefined && { expanded: expandido }) }}
    disabled={disabled} onPress={onPress && (evento => { emitir('toque'); onPress(evento); })}
    onPressIn={() => animar(0.98, 80)} onPressOut={() => animar(1, 130)}
    style={({ pressed }) => [estilo.botao, compacto && { flex: 1, paddingHorizontal: 2, paddingVertical: 5, minHeight: 48 }, { backgroundColor: leve ? cores.marcaClara : pressed && cor === cores.marca ? cores.marcaPressionada : cor, opacity: disabled ? 0.45 : pressed && (leve || cor !== cores.marca) ? 0.78 : 1 }]}
  ><Animated.View style={{ alignItems: 'center', transform: [{ scale: escala }] }}>
    {icone && <Text accessible={false} style={{ color: leve ? cores.marcaPressionada : cores.cartao, fontSize: 16 }}>{icone}</Text>}
    <Text style={{ color: leve ? cores.marcaPressionada : cores.cartao, fontWeight: '700', fontSize: compacto ? 12 : 14 }} numberOfLines={compacto ? 1 : undefined}>{titulo}</Text>
    </Animated.View>
  </Pressable>;
}

interface PropsCampo extends TextInputProps { rotulo: string; erro?: string; inputRef?: Ref<ComponentRef<typeof TextInput>> }

export function Campo({ rotulo, erro, inputRef, onFocus, onBlur, ...props }: PropsCampo) {
  const [foco, definirFoco] = useState(false);
  return <View style={{ gap: 4 }}>
    <Text style={estilo.suave}>{rotulo}</Text>
    <TextInput ref={inputRef} accessibilityLabel={rotulo} placeholderTextColor={cores.suave} style={[estilo.campo, foco && { borderColor: cores.marca, borderWidth: 2 }, !!erro && { borderColor: cores.vermelho }]}
      onFocus={evento => { definirFoco(true); onFocus?.(evento); }} onBlur={evento => { definirFoco(false); onBlur?.(evento); }} {...props} />
    <Erro mensagem={erro} />
  </View>;
}

export function Texto({ children, suave }: { children: ReactNode; suave?: boolean }) {
  return <Text style={suave ? estilo.suave : estilo.texto}>{children}</Text>;
}

export function Erro({ mensagem }: { mensagem?: string | false }) {
  return mensagem ? <Text accessibilityRole="alert" style={estilo.erro}>{mensagem}</Text> : null;
}

interface EstadoRecurso { carregando?: boolean; erro?: string; erroAtualizacao?: string; recarregar?: () => void }

export function Estado({ recurso, vazio, children }: { recurso: EstadoRecurso; vazio?: string | false; children?: ReactNode }) {
  if (recurso.carregando) return <ActivityIndicator accessibilityLabel="Carregando" color={cores.marca} />;
  if (recurso.erro) return <View style={{ gap: 8 }}><Erro mensagem={recurso.erro} /><Botao titulo="Tentar novamente" onPress={recurso.recarregar} /></View>;
  return <>
    {recurso.erroAtualizacao && <>
      <Erro mensagem={'Estes dados podem estar desatualizados. ' + recurso.erroAtualizacao} />
      <Botao titulo="Atualizar agora" tipo="leve" onPress={recurso.recarregar} />
    </>}
    {vazio ? <Texto suave>{vazio}</Texto> : children}
  </>;
}

type Cache = Map<string, { valor: unknown; tamanho: number }>;
interface Resposta<T> { cache: Cache; rota: string; valor?: T; erro?: string }
export interface Recurso<T> extends EstadoRecurso {
  dados: T | undefined; conciliar: () => Promise<void>; recarregar: () => void;
}

const caches = new WeakMap<Requisitar, Cache>();
const maxCache = 512 * 1024;
const maxResposta = 128 * 1024;

function cacheDe(requisitar: Requisitar): Cache {
  const cache: Cache = caches.get(requisitar) ?? new Map();
  caches.set(requisitar, cache);
  return cache;
}

export function useDados<T>(requisitar: Requisitar, rota: string | null, versao: number): Recurso<T> {
  const cache = cacheDe(requisitar);
  const [resposta, setResposta] = useState<Resposta<T> | null>(null);
  const [repetir, setRepetir] = useState(0);
  const dados = rota ? (resposta?.cache === cache && resposta.rota === rota && resposta.valor !== undefined
    ? resposta.valor : cache.get(rota)?.valor as T | undefined) : undefined;
  const geracao = useRef(0);
  function gravar(rota: string, valor: T) {
    cache.delete(rota);
    const tamanho = (JSON.stringify(valor)?.length ?? Infinity) * 2;
    const { mapa, linha, routeToken } = (valor ?? {}) as { mapa?: unknown; linha?: unknown; routeToken?: unknown };
    if (tamanho <= maxResposta && !mapa && !linha && !routeToken) {
      cache.set(rota, { valor, tamanho });
      let total = [...cache.values()].reduce((soma, entrada) => soma + entrada.tamanho, 0);
      for (const [chave, entrada] of cache) {
        if (cache.size <= 80 && total <= maxCache) break;
        total -= entrada.tamanho;
        cache.delete(chave);
      }
    }
    setResposta({ cache, rota, valor });
  }
  function registrarErro(rota: string, erro: unknown) {
    setResposta(anterior => ({ cache, rota, erro: mensagemDaFalha(erro),
      valor: anterior?.cache === cache && anterior.rota === rota ? anterior.valor : undefined }));
  }
  async function conciliar() {
    if (!rota) return;
    const pedido = ++geracao.current;
    try {
      const valor = await requisitar<T>(rota);
      if (geracao.current === pedido) gravar(rota, valor);
    } catch (erro) {
      if (geracao.current === pedido) registrarErro(rota, erro);
    }
  }
  useEffect(() => {
    if (!rota) return;
    const controle = new AbortController();
    const pedido = ++geracao.current;
    requisitar<T>(rota, { signal: controle.signal })
      .then(dados => {
        if (!controle.signal.aborted && geracao.current === pedido) gravar(rota, dados);
      })
      .catch(erro => {
        if (!controle.signal.aborted && geracao.current === pedido) registrarErro(rota, erro);
      });
    return () => controle.abort();
  }, [cache, requisitar, rota, versao, repetir]);
  const erro = resposta?.cache === cache && resposta.rota === rota ? resposta.erro : undefined;
  return { dados, carregando: Boolean(rota && dados === undefined && !erro),
    erro: dados === undefined ? erro : undefined, erroAtualizacao: dados === undefined ? undefined : erro,
    conciliar, recarregar: () => setRepetir(atual => atual + 1) };
}

// Espera o texto parar de mudar antes de consultar a API.
export function useAtraso(valor: string, ms = 300): string {
  const [estavel, definir] = useState(valor);
  useEffect(() => {
    const timer = setTimeout(() => definir(valor), ms);
    return () => clearTimeout(timer);
  }, [valor, ms]);
  return estavel;
}

// Uma chave guardada só vale para a mesma tentativa. Sem prazo, um pagamento igual feito dias depois
// reaproveitaria a chave de um envio sem resposta e a API devolveria o registro antigo, sem lançar o novo.
const validadeChave = 15 * 60 * 1000;
async function chavePendente(registro: string): Promise<string> {
  try {
    const { chave, em } = JSON.parse(await SecureStore.getItemAsync(registro) ?? '{}') as { chave?: string; em?: number };
    if (chave && em !== undefined && Date.now() - em < validadeChave) return chave;
  } catch {
    // Formato de versões anteriores, sem horário. Não dá para saber se ainda vale.
  }
  const chave = randomUUID();
  await SecureStore.setItemAsync(registro, JSON.stringify({ chave, em: Date.now() }));
  return chave;
}
const recusaDefinitiva = (erro: unknown): boolean =>
  erro instanceof ErroVisivel && erro.status !== undefined && erro.status >= 400 && erro.status < 500;

export function useEnvio(requisitar: Requisitar) {
  const [ocupado, setOcupado] = useState(false);
  const [falha, setFalha] = useState<unknown>(null);
  const emAndamento = useRef(false);
  const controle = useRef<AbortController | null>(null);
  useEffect(() => () => controle.current?.abort(), []);
  async function executar<R>(acao: (enviar: Enviar) => Promise<R>): Promise<R | undefined> {
    if (emAndamento.current) return;
    emAndamento.current = true;
    const { signal } = controle.current = new AbortController();
    setOcupado(true);
    setFalha(null);
    const enviar: Enviar = async <T,>(rota: string, metodo: Parameters<Enviar>[1], dados?: unknown, idempotente = false,
      opcoes?: Parameters<Enviar>[4]) => {
      let registro: string | undefined;
      let chave: string | undefined;
      if (idempotente) {
        const assinatura = JSON.stringify([rota, metodo, dados]);
        registro = 'ajudapet.operacao.' + await digestStringAsync(CryptoDigestAlgorithm.SHA256, assinatura);
        chave = await chavePendente(registro);
      }
      const aoRepetir = () => Alert.alert('Este envio já estava registrado',
        'O sistema já tinha recebido esta operação e nada foi lançado em dobro. Se for uma nova, igual à anterior, envie outra vez.');
      let resultado: T;
      try {
        resultado = await requisitar<T>(rota, { ...opcoes, metodo, dados, chave, signal, ...(chave && { aoRepetir }) });
      } catch (erro) {
        if (registro && recusaDefinitiva(erro)) await SecureStore.deleteItemAsync(registro);
        throw erro;
      }
      if (registro) await SecureStore.deleteItemAsync(registro);
      return resultado;
    };
    try {
      return await acao(enviar);
    } catch (falha) {
      if (!signal.aborted) setFalha(falha);
      return undefined;
    } finally {
      controle.current = null;
      emAndamento.current = false;
      setOcupado(false);
    }
  }
  return { executar, cancelar: () => controle.current?.abort(), ocupado, campo: falha instanceof ErroVisivel ? falha.campo : undefined, erro: falha ? mensagemDaFalha(falha) : '' };
}

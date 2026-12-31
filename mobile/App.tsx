import { Feedback, useFeedback } from './src/feedback';
import { desativarPush, PreferenciaPush, usarPush } from './src/push';
import { Inadimplencia, Notificacoes, RelatoriosInadimplencia } from './src/inadimplencia';
import { Petshop } from './src/petshop';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ComponentType } from 'react';
import {
  ActivityIndicator, Animated, AppState, BackHandler, KeyboardAvoidingView, Linking, PanResponder, Platform, ScrollView, Text, TextInput, View
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Gabarito_600SemiBold } from '@expo-google-fonts/gabarito/600SemiBold';
import { Gabarito_700Bold } from '@expo-google-fonts/gabarito/700Bold';
import { fontes } from './src/theme';
import { Agenda, Operacional } from './src/agenda';
import { Precificacao } from './src/precificacao';
import { Balanco, FecharDia, Fechamentos, Gestao } from './src/gestao';
import { PainelRota, PlanejarRota, TransportesDia } from './src/rotas';
import { Ranking, Score } from './src/ranking';
import { Recorrencias, Serie, FormRecorrencia } from './src/recorrencias';
import { Animal, Clientes, Cobranca, Historico, Perfil, Servicos } from './src/clientes';
import { Cadastro, FormAtendimento, FormBloco, FormEntrega, FormFinanceiro, FormServico } from './src/formularios';
import { api, apagarRascunho, apagarSessao, lerRascunho, lerSessao, salvarRascunho, salvarSessao } from './src/api';
import { Botao, Campo, Erro, Grupo, Item, Texto, cores, estilo, useEnvio } from './src/ui';
import { ErroVisivel, mensagemDaFalha } from './src/erros';
import { BarraAbas, abas } from './src/barra';
import { Ajuda, AjudaAba, TopicoAjuda } from './src/ajuda';
import { temAjuda } from './src/ajudaConteudo';
import { Mascote } from './src/marca';
import { abaDoGesto, gestoHorizontal, type Aba } from './src/gestos';
import { local, reais, whatsapp } from './src/formatos';

import type {
  CobrancaPreparada, Contexto, Opcoes, Paginas, PreviaCobranca, PropsAba, PropsCadastro, Rascunho, RegistroRota, Requisitar, RotaEmUso
} from './src/tipos';

type TipoPagina = keyof Paginas;
interface PaginaAberta { id: number; tipo: TipoPagina; titulo: string; props: object }

const ordemAbas = abas.map(item => item.nome);
// abrir() garante que cada tipo recebe as próprias props, por isso a tabela pode ser genérica aqui.
const paginas: Partial<Record<TipoPagina, ComponentType<any>>> = {
  ajudaTopico: TopicoAjuda, ajudaAba: AjudaAba, cobranca: Cobranca, petshop: Petshop, inadimplencia: Inadimplencia, notificacoes: Notificacoes, relatoriosInadimplencia: RelatoriosInadimplencia,
  planejarRota: PlanejarRota, transportesDia: TransportesDia,
  precificacao: Precificacao, balanco: Balanco, fechar: FecharDia, fechamentos: Fechamentos, ranking: Ranking, score: Score,
  recorrencias: Recorrencias, serie: Serie, formRecorrencia: FormRecorrencia, operacionalDia: Operacional,
  animal: Animal, atendimento: FormAtendimento, bloco: FormBloco, entrega: FormEntrega,
  financeiro: FormFinanceiro, historico: Historico, perfil: Perfil, servico: FormServico, servicos: Servicos
};

function Login({ entrar, erroSessao, restaurar }: { entrar: (token: string) => void; erroSessao: string; restaurar?: () => void }) {
  const [login, definirLogin] = useState('');
  const [senha, definirSenha] = useState('');
  const envio = useEnvio(api);
  const campoSenha = useRef<ComponentRef<typeof TextInput>>(null);
  const [visivel, definirVisivel] = useState(false);
  const [tentou, definirTentou] = useState(false);
  function enviar() {
    definirTentou(true);
    if (!login.trim() || !senha) return;
    return envio.executar(async () => {
      const resultado = await api<{ token: string }>('/auth/login', { metodo: 'POST', dados: { login, senha } });
      await salvarSessao(resultado.token);
      entrar(resultado.token);
    });
  }
  return <ScrollView style={{ flex: 1 }} contentContainerStyle={[estilo.pagina, { flexGrow: 1, justifyContent: 'center', gap: 24 }]}
    keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
    <View style={{ alignItems: 'center', gap: 8 }}>
      <Mascote tamanho={148} />
      <Text accessibilityRole="header" style={[estilo.titulo, { fontSize: 38, lineHeight: 44 }]}>AjudaPet</Text>
      <Texto suave>Entre com a conta do petshop.</Texto>
    </View>
    <View style={{ gap: 14 }}>
      <Campo erro={tentou && !login.trim() ? 'Informe seu identificador.' : undefined}
        rotulo="Identificador" value={login} onChangeText={definirLogin} autoCapitalize="none"
        autoComplete="username" returnKeyType="next" onSubmitEditing={() => campoSenha.current?.focus()} editable={!envio.ocupado} />
      <Campo inputRef={campoSenha} erro={tentou && !senha ? 'Informe sua senha.' : undefined}
        rotulo="Senha" value={senha} onChangeText={definirSenha} autoComplete="current-password"
        secureTextEntry={!visivel} returnKeyType="go" onSubmitEditing={enviar} editable={!envio.ocupado} />
      <Botao titulo={visivel ? 'Ocultar senha' : 'Mostrar senha'} tipo="discreto" onPress={() => definirVisivel(atual => !atual)} />
      <Erro mensagem={envio.erro || erroSessao} />
      {restaurar && <Botao titulo="Tentar restaurar a sessão" disabled={envio.ocupado} onPress={restaurar} />}
      <Botao titulo={envio.ocupado ? 'Entrando…' : 'Entrar'} tipo={restaurar ? 'leve' : 'primario'} disabled={envio.ocupado} onPress={enviar} />
    </View>
  </ScrollView>;
}

function Aplicacao() {
  const { preferencias, alternar, reduzir } = useFeedback();
  const deslocamento = useRef(new Animated.Value(0)).current;
  const opacidade = useRef(new Animated.Value(1)).current;
  const [rotaAtiva, definirRotaAtiva] = useState<RotaEmUso | null>(null);
  const [mapaMaximizado, maximizarMapa] = useState(false);
  const [token, definirToken] = useState<string | null>(null);
  const [iniciando, definirIniciando] = useState(true);
  const [erroSessao, definirErroSessao] = useState('');
  const [sessaoPendente, definirSessaoPendente] = useState(false);
  const [aba, definirAba] = useState<Aba>('Agenda');
  const [visitadas, definirVisitadas] = useState<Aba[]>(['Agenda']);
  function trocarAba(nome: Aba) {
    if (nome === aba) return;
    definirVisitadas(atuais => atuais.includes(nome) ? atuais : [...atuais, nome]);
    if (!reduzir) {
      deslocamento.setValue(ordemAbas.indexOf(nome) > ordemAbas.indexOf(aba) ? 12 : -12);
      opacidade.setValue(0.7);
      Animated.parallel([
        Animated.timing(deslocamento, { toValue: 0, duration: 170, useNativeDriver: true }),
        Animated.timing(opacidade, { toValue: 1, duration: 170, useNativeDriver: true })
      ]).start();
    }
    definirAba(nome);
  }
  const trocar = useRef(trocarAba);
  trocar.current = trocarAba;
  // Atalho para as abas inferiores. A alça em arraste recusa a cessão do toque e o movimento vertical continua na rolagem.
  const gesto = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, { dx, dy }) => gestoHorizontal(dx, dy, 24) && ['Agenda', 'Operacional'].includes(aba),
    onPanResponderRelease: (_, { dx, dy }) => {
      const destino = abaDoGesto(aba, dx, dy);
      if (destino) trocar.current(destino);
    }
  }), [aba]);
  const [dia, mudarDia] = useState(() => local().slice(0, 10));
  const [pilha, definirPilha] = useState<PaginaAberta[]>([]);
  const [versao, definirVersao] = useState(0);
  const [rascunho, definirRascunho] = useState<Rascunho | null>(null);
  const [erroCobranca, definirErroCobranca] = useState('');
  const [cobrando, definirCobrando] = useState(false);
  const operacaoCobranca = useRef(false);
  const sequenciaPaginas = useRef(0);
  const pagina = pilha.at(-1);

  const atualizar = useCallback(() => definirVersao(atual => atual + 1), []);
  useEffect(() => {
    const assinatura = AppState.addEventListener('change', estado => { if (estado === 'active') atualizar(); });
    return () => assinatura.remove();
  }, [atualizar]);
  const voltar = useCallback(() => definirPilha(atual => atual.slice(0, -1)), []);
  const encerrarSessao = useCallback((mensagem: string) => {
    consultaRota.current++;
    definirRotaAtiva(null);
    definirErroRota('');
    definirRotaConsultada(false);
    maximizarMapa(false);
    definirToken(null);
    definirPilha([]);
    definirAba('Agenda');
    definirVisitadas(['Agenda']);
    definirErroSessao(mensagem);
  }, []);
  const expirar = useCallback(() => {
    encerrarSessao('A sessão expirou. Entre novamente.');
    apagarSessao().catch(() => {});
  }, [encerrarSessao]);
  const requisitar: Requisitar = useCallback(<T,>(rota: string, opcoes?: Opcoes) =>
    api<T>(rota, { ...opcoes, token, expirar }), [token, expirar]);

  const restaurar = useCallback(async () => {
    definirIniciando(true);
    definirErroSessao('');
    definirSessaoPendente(false);
    let sessao: string | null = null;
    try {
      const pendente = await lerRascunho();
      if (pendente) definirRascunho(JSON.parse(pendente));
      sessao = await lerSessao();
      if (sessao) {
        await api('/auth/me', { token: sessao, expirar });
        definirToken(sessao);
      }
    } catch (erro) {
      definirErroSessao(mensagemDaFalha(erro));
      // Sem resposta do servidor, a sessão guardada continua válida e não exige digitar a senha de novo.
      definirSessaoPendente(Boolean(sessao) && !(erro instanceof ErroVisivel && erro.status === 401));
    } finally {
      definirIniciando(false);
    }
  }, [expirar]);
  useEffect(() => { void restaurar(); }, [restaurar]);

  useEffect(() => {
    const inscricao = BackHandler.addEventListener('hardwareBackPress', () => {
      if (mapaMaximizado) { maximizarMapa(false); return true; }
      if (!pagina) return false;
      voltar();
      return true;
    });
    return () => inscricao.remove();
  }, [pagina, voltar, mapaMaximizado]);

  const consultaRota = useRef(0);
  const [erroRota, definirErroRota] = useState('');
  const [rotaConsultada, definirRotaConsultada] = useState(false);
  const aplicarRota = useCallback((registro: RegistroRota | null, somenteAtual = false) => {
    definirRotaAtiva(anterior => {
      if (somenteAtual && (!anterior || anterior.persistida !== registro?.id)) return anterior;
      if (registro?.status !== 'ATIVA') return anterior?.persistida ? null : anterior;
      const mesma = anterior?.persistida === registro.id;
      if (mesma && ((anterior.revisao ?? 0) > registro.revisao ||
          (anterior.revisao === registro.revisao && anterior.modoNavegacao === (registro.modoNavegacao ?? anterior.modoNavegacao) &&
            anterior.baseValida === (registro.baseValida ?? anterior.baseValida) &&
            (anterior.enderecosInvalidos ?? []).join(',') === (registro.enderecosInvalidos ?? anterior.enderecosInvalidos ?? []).join(',')))) return anterior;
      const nova: RotaEmUso = { ...(mesma && { posicoes: anterior.posicoes }), ...registro.plano, retomada: !mesma || anterior?.retomada,
        enderecosInvalidos: registro.enderecosInvalidos ?? anterior?.enderecosInvalidos ?? [],
        persistida: registro.id, revisao: registro.revisao, baseValida: registro.baseValida ?? anterior?.baseValida,
        modoNavegacao: registro.modoNavegacao ?? anterior?.modoNavegacao };
      return nova;
    });
  }, []);
  const recarregarRota = useCallback(async (signal?: AbortSignal) => {
    const pedido = ++consultaRota.current;
    try {
      const registro = await requisitar<RegistroRota | null>('/rotas/ativa', { signal });
      if (!signal?.aborted && pedido === consultaRota.current) {
        aplicarRota(registro);
        definirErroRota('');
        definirRotaConsultada(true);
      }
    } catch (erro) {
      if (!signal?.aborted && pedido === consultaRota.current) definirErroRota(mensagemDaFalha(erro));
    }
  }, [requisitar, aplicarRota]);
  const atualizarRota = useCallback((registro: RegistroRota) => {
    consultaRota.current++;
    aplicarRota(registro, true);
    if (registro?.status === 'ATIVA' && registro.enderecosInvalidos === undefined) void recarregarRota();
  }, [aplicarRota, recarregarRota]);
  useEffect(() => {
    if (!token) return;
    const controle = new AbortController();
    const consultar = () => {
      if (AppState.currentState !== 'background') void recarregarRota(controle.signal);
    };
    consultar();
    const assinatura = AppState.addEventListener('change', estado => { if (estado === 'active') consultar(); });
    const timer = setInterval(consultar, 30000);
    return () => { controle.abort(); assinatura.remove(); clearInterval(timer); };
  }, [token, recarregarRota]);

  const calculadaEm = rotaAtiva?.calculadaEm;
  useEffect(() => {
    if (!calculadaEm) return;
    const timer = setTimeout(() => definirRotaAtiva(atual => {
      if (atual?.calculadaEm !== calculadaEm) return atual;
      const { routeToken, mapa, linha, trechos, origem, posicoes, metros, segundos, calculadaEm: _, ...plano } = atual;
      return plano;
    }), Math.max(0, calculadaEm + 120000 - Date.now()));
    return () => clearTimeout(timer);
  }, [calculadaEm]);

  async function sair() {
    // Sem internet, o servidor não recebe o cancelamento dos avisos, mas isso não pode prender a pessoa na conta.
    await desativarPush(requisitar).catch(() => {});
    await apagarSessao();
    encerrarSessao('');
  }

  async function tarefaCobranca(acao: () => Promise<void>) {
    if (operacaoCobranca.current) return;
    operacaoCobranca.current = true;
    definirCobrando(true);
    definirErroCobranca('');
    try {
      await acao();
    } catch (erro) {
      definirErroCobranca(mensagemDaFalha(erro));
    } finally {
      operacaoCobranca.current = false;
      definirCobrando(false);
    }
  }

  function cobrar(previa: PreviaCobranca, nome: string) {
    const { clienteId } = previa;
    return tarefaCobranca(async () => {
      const snapshot = await requisitar<CobrancaPreparada>('/clientes/' + clienteId + '/cobranca/preparar', { metodo: 'POST' });
      if (snapshot.mensagem !== previa.mensagem || snapshot.telefone !== previa.telefone) {
        atualizar();
        throw new ErroVisivel('Os valores ou o contato mudaram desde a prévia. Confira a nova mensagem antes de enviar.');
      }
      const pendente = { id: snapshot.id, clienteId, nome, valorTotal: snapshot.valorTotal };
      const url = whatsapp(snapshot.telefone, snapshot.mensagem);
      await salvarRascunho(pendente);
      try {
        await Linking.openURL(url);
      } catch {
        await apagarRascunho();
        throw new ErroVisivel('Não foi possível abrir o WhatsApp. Nenhuma cobrança foi confirmada. Confira o aplicativo e o telefone do cliente.');
      }
      definirRascunho(pendente);
      fecharPagina();
    });
  }

  function resolverCobranca(enviada: boolean) {
    return tarefaCobranca(async () => {
      if (!rascunho) return;
      if (enviada) await requisitar('/clientes/' + rascunho.clienteId + '/cobrancas', {
        metodo: 'POST', dados: { cobrancaId: rascunho.id }
      });
      await apagarRascunho();
      definirRascunho(null);
      if (enviada) atualizar();
    });
  }

  function abrir(tipo: TipoPagina, titulo: string, props: object = {}) {
    const id = ++sequenciaPaginas.current;
    definirPilha(atual => [...atual, { id, tipo, titulo, props }]);
  }
  const abrirRelatorio = useCallback(() => {
    const id = ++sequenciaPaginas.current;
    maximizarMapa(false);
    definirPilha(atual => [...atual, { id, tipo: 'inadimplencia', titulo: 'Inadimplência', props: {} }]);
  }, []);
  usarPush(token, requisitar, abrirRelatorio);
  function fecharPagina() {
    definirPilha(atual => atual.at(-1)?.id === pagina?.id ? atual.slice(0, -1) : atual);
  }
  const app: Contexto = {
    requisitar, versao, atualizar, abrir, voltar, rascunho, cobrando, cobrar, atualizarRota, recarregarRota,
    rotaEmAndamento: Boolean(rotaAtiva), rotaPendenteConsulta: !rotaConsultada, erroRota,
    abrirMapa: () => maximizarMapa(true),
    irPara(nome) { definirPilha([]); trocarAba(nome); },
    iniciarMapa(resultado) {
      consultaRota.current++;
      definirRotaAtiva(resultado);
      maximizarMapa(true);
      fecharPagina();
    },
    verOperacional(data) {
      abrir('operacionalDia', 'Operacional', { dia: data, mudarDia: () => {}, somenteDia: true });
    },
    concluir() { atualizar(); fecharPagina(); }
  };
  const Tela = pagina && paginas[pagina.tipo];
  const telasPrincipais: Record<Aba, ComponentType<PropsAba>> = { Agenda, Operacional, Clientes, Gestão: Gestao, Ajuda };

  if (iniciando) return <ActivityIndicator style={{ flex: 1 }} accessibilityLabel="Restaurando sessão" color={cores.marca} />;
  if (!token) return <Login erroSessao={erroSessao} restaurar={sessaoPendente ? restaurar : undefined}
    entrar={sessao => { definirErroSessao(''); definirSessaoPendente(false); definirToken(sessao); }} />;

  return <>
    <View style={{ paddingLeft: pagina ? 4 : 16, paddingRight: 4, paddingVertical: 6, gap: 8 }}>
      <View style={[estilo.linha, { flexWrap: 'nowrap', gap: pagina ? 2 : 10 }]}>
        {pagina ? <Botao titulo="Voltar" soIcone icone="voltar" tipo="discreto" onPress={voltar} /> : <Mascote tamanho={42} />}
        <Text accessibilityRole="header" style={[estilo.titulo, { flex: 1 }, pagina && { fontSize: 23, lineHeight: 28 }]}>{pagina?.titulo ?? aba}</Text>
        {!pagina && temAjuda(aba) && <Botao titulo="Ajuda desta tela" soIcone icone="ajuda" tipo="discreto"
          onPress={() => abrir('ajudaAba', 'Ajuda da aba ' + aba, { aba })} />}
        {!pagina && <Botao titulo="Configurações" soIcone icone="ajustes" tipo="discreto" onPress={() => abrir('config', 'Configurações')} />}
      </View>
      <Erro mensagem={erroCobranca} />
      {rascunho && <View style={estilo.painel}>
        <Texto>Você enviou pelo WhatsApp a cobrança de {reais(rascunho.valorTotal)} para {rascunho.nome}?</Texto>
        <View style={estilo.linha}>
          <Botao titulo="Sim, confirmei o envio" disabled={cobrando} onPress={() => resolverCobranca(true)} />
          <Botao titulo="Cancelar cobrança" tipo="leve" disabled={cobrando} onPress={() => resolverCobranca(false)} />
        </View>
      </View>}
    </View>
    <Animated.View {...gesto.panHandlers} style={{ flex: 1, display: pagina ? 'none' : 'flex', opacity: opacidade,
      transform: [{ translateX: deslocamento }] }}>
      {ordemAbas.map(nome => {
        const Principal = telasPrincipais[nome];
        return visitadas.includes(nome) && <View key={nome} style={{ flex: 1, display: nome === aba ? 'flex' : 'none' }}
          accessibilityElementsHidden={nome !== aba} importantForAccessibility={nome === aba ? 'auto' : 'no-hide-descendants'}>
          <Principal app={app} dia={dia} mudarDia={mudarDia} />
        </View>;
      })}
    </Animated.View>
    {pagina && <ScrollView key={pagina.id} style={{ flex: 1 }} contentContainerStyle={estilo.pagina} keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
        {Tela && <Tela app={app} {...pagina.props} />}
        {pagina.tipo === 'cadastro' && <Cadastro app={app} {...pagina.props as PropsCadastro} aoSalvar={fecharPagina} />}
        {pagina.tipo === 'config' && <>
          <Grupo titulo="Petshop">
            <Item icone="casa" titulo="Endereço do petshop" descricao="Ponto de partida e retorno das rotas" onPress={() => abrir('petshop', 'Endereço do petshop')} />
            <Item icone="servicos" titulo="Catálogo de serviços" descricao="Banho, tosa e o que mais a loja oferece" onPress={() => abrir('servicos', 'Catálogo de serviços')} />
          </Grupo>
          <Grupo titulo="Neste aparelho">
            <Item icone="som" titulo="Sons" ligado={preferencias.sons} onPress={() => tarefaCobranca(() => alternar('sons'))} />
            <Item icone="vibrar" titulo="Vibração" ligado={preferencias.vibracao} onPress={() => tarefaCobranca(() => alternar('vibracao'))} />
            <PreferenciaPush app={app} />
          </Grupo>
          <Grupo><Item icone="sair" titulo="Sair da sessão" onPress={() => tarefaCobranca(sair)} /></Grupo>
        </>}
      </ScrollView>}
    {!!erroRota && <View style={estilo.linha}>
      <Erro mensagem={'Não foi possível atualizar a rota ativa. ' + erroRota} />
      <Botao titulo="Atualizar rota" tipo="leve" onPress={() => recarregarRota()} />
    </View>}
    {rotaAtiva && <PainelRota key={rotaAtiva.persistida ?? 'local'} app={app} rota={rotaAtiva} maximizado={mapaMaximizado} maximizar={maximizarMapa}
      finalizar={() => { consultaRota.current++; maximizarMapa(false); definirRotaAtiva(null); atualizar(); }} />}
    {!pagina && <BarraAbas aba={aba} trocar={trocarAba} />}
  </>;
}

export default function App() {
  // Se a fonte falhar, o app segue com a do sistema em vez de ficar parado na abertura.
  const [pronta, falhou] = useFonts({ [fontes.titulo]: Gabarito_700Bold, [fontes.forte]: Gabarito_600SemiBold });
  if (!pronta && !falhou) return null;
  return <SafeAreaProvider>
    <SafeAreaView style={{ flex: 1, backgroundColor: cores.fundo }}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Feedback><Aplicacao /></Feedback>
      </KeyboardAvoidingView>
    </SafeAreaView>
  </SafeAreaProvider>;
}

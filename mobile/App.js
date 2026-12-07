import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, KeyboardAvoidingView, Image, Linking, Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Agenda, Operacional } from './src/agenda';
import { Balanco, FecharDia, Fechamentos, Gestao } from './src/gestao';
import { PainelRota, PlanejarRota, TransportesDia } from './src/rotas';
import { Ranking, Score } from './src/ranking';
import { Recorrencias, Serie, FormRecorrencia } from './src/recorrencias';
import { Animal, Clientes, Historico, Perfil, Servicos } from './src/clientes';
import { Cadastro, FormAtendimento, FormBloco, FormEntrega, FormFinanceiro, FormServico } from './src/formularios';
import { api, apagarRascunho, apagarSessao, lerRascunho, lerSessao, salvarRascunho, salvarSessao } from './src/api';
import { Botao, Campo, Erro, Texto, cores, estilo, useEnvio } from './src/ui';
import erros from './src/erros.cjs';
import formatos from './src/formatos.cjs';

const { local, reais, whatsapp } = formatos;
const marca = require('./assets/ajudapet.jpg');
const abas = ['Agenda', 'Operacional', 'Clientes', 'Gestão'];
const paginas = {
  planejarRota: PlanejarRota, transportesDia: TransportesDia,
  balanco: Balanco, fechar: FecharDia, fechamentos: Fechamentos, ranking: Ranking, score: Score,
  recorrencias: Recorrencias, serie: Serie, formRecorrencia: FormRecorrencia, operacionalDia: Operacional,
  animal: Animal, atendimento: FormAtendimento, bloco: FormBloco, entrega: FormEntrega,
  financeiro: FormFinanceiro, historico: Historico, perfil: Perfil, servico: FormServico, servicos: Servicos
};

function Login({ entrar, erroSessao }) {
  const [login, definirLogin] = useState('');
  const [senha, definirSenha] = useState('');
  const envio = useEnvio(api);
  const [tentou, definirTentou] = useState(false);
  return <ScrollView contentContainerStyle={[estilo.pagina, { justifyContent: 'center', flexGrow: 1 }]} keyboardShouldPersistTaps="handled">
    <View style={{ alignItems: 'center', gap: 8, marginBottom: 12 }}>
      <Image source={marca} accessibilityIgnoresInvertColors style={{ width: 84, height: 84, borderRadius: 20 }} />
      <Text style={estilo.titulo}>AjudaPet</Text>
      <Texto suave>Entre com a conta administrativa do petshop.</Texto>
    </View>
    <Campo erro={tentou && !login.trim() ? "Informe seu identificador." : undefined} rotulo="Identificador" value={login} onChangeText={definirLogin} autoCapitalize="none" editable={!envio.ocupado} />
    <Campo erro={tentou && !senha ? "Informe sua senha." : undefined} rotulo="Senha" value={senha} onChangeText={definirSenha} secureTextEntry editable={!envio.ocupado} />
    <Erro mensagem={envio.erro || erroSessao} />
    <Botao titulo={envio.ocupado ? 'Entrando…' : 'Entrar'} disabled={envio.ocupado} onPress={() => {
      definirTentou(true);
      if (!login.trim() || !senha) return;
      return envio.executar(async () => {
        const resultado = await api('/auth/login', { metodo: 'POST', dados: { login, senha } });
        await salvarSessao(resultado.token);
        entrar(resultado.token);
      });
    }} />
  </ScrollView>;
}

function Aplicacao() {
  const [rotaAtiva, definirRotaAtiva] = useState(null);
  const [mapaMaximizado, maximizarMapa] = useState(false);
  const [token, definirToken] = useState(null);
  const [iniciando, definirIniciando] = useState(true);
  const [erroSessao, definirErroSessao] = useState('');
  const [aba, definirAba] = useState('Agenda');
  const [dia, mudarDia] = useState(() => local().slice(0, 10));
  const [pilha, definirPilha] = useState([]);
  const [versao, definirVersao] = useState(0);
  const [rascunho, definirRascunho] = useState(null);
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
  const expirar = useCallback(() => {
    definirRotaAtiva(null);
    maximizarMapa(false);
    definirToken(null);
    definirPilha([]);
    definirErroSessao('A sessão expirou. Entre novamente.');
    apagarSessao().catch(() => {});
  }, []);
  const requisitar = useCallback((rota, opcoes) => api(rota, { ...opcoes, token, expirar }), [token, expirar]);

  useEffect(() => {
    async function restaurar() {
      definirIniciando(true);
      try {
        const [sessao, pendente] = await Promise.all([lerSessao(), lerRascunho()]);
        if (pendente) definirRascunho(JSON.parse(pendente));
        if (sessao) {
          await api('/auth/me', { token: sessao, expirar });
          definirToken(sessao);
        }
      } catch (erro) {
        definirErroSessao(erros.mensagemDaFalha(erro));
      } finally {
        definirIniciando(false);
      }
    }
    void restaurar();
  }, [expirar]);

  useEffect(() => {
    const inscricao = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!pagina) return false;
      voltar();
      return true;
    });
    return () => inscricao.remove();
  }, [pagina, voltar]);

  async function sair() {
    await apagarSessao();
    definirRotaAtiva(null);
    maximizarMapa(false);
    definirToken(null);
    definirPilha([]);
    definirErroSessao('');
  }

  async function tarefaCobranca(acao) {
    if (operacaoCobranca.current) return;
    operacaoCobranca.current = true;
    definirCobrando(true);
    definirErroCobranca('');
    try {
      await acao();
    } catch (erro) {
      definirErroCobranca(erros.mensagemDaFalha(erro));
    } finally {
      operacaoCobranca.current = false;
      definirCobrando(false);
    }
  }

  function cobrar(clienteId, nome) {
    return tarefaCobranca(async () => {
      const snapshot = await requisitar('/clientes/' + clienteId + '/cobranca/preparar', { metodo: 'POST' });
      const pendente = { id: snapshot.id, clienteId, nome, valorTotal: snapshot.valorTotal };
      const url = whatsapp(snapshot.telefone, snapshot.mensagem);
      await salvarRascunho(pendente);
      try {
        await Linking.openURL(url);
      } catch {
        await apagarRascunho();
        throw new erros.ErroVisivel('Não foi possível abrir o WhatsApp. Nenhuma cobrança foi confirmada. Confira o aplicativo e o telefone do cliente.');
      }
      definirRascunho(pendente);
    });
  }

  function resolverCobranca(enviada) {
    return tarefaCobranca(async () => {
      if (enviada) await requisitar('/clientes/' + rascunho.clienteId + '/cobrancas', {
        metodo: 'POST', dados: { cobrancaId: rascunho.id }
      });
      await apagarRascunho();
      definirRascunho(null);
      if (enviada) atualizar();
    });
  }

  function abrir(tipo, titulo, props = {}) {
    const id = ++sequenciaPaginas.current;
    definirPilha(atual => [...atual, { id, tipo, titulo, props }]);
  }
  function fecharPagina() {
    definirPilha(atual => atual.at(-1)?.id === pagina?.id ? atual.slice(0, -1) : atual);
  }
  const app = {
    requisitar, versao, atualizar, abrir, voltar, rascunho, cobrando, cobrar,
    rotaEmAndamento: Boolean(rotaAtiva),
    abrirMapa: () => maximizarMapa(true),
    iniciarMapa(resultado) {
      definirRotaAtiva(resultado);
      maximizarMapa(true);
      fecharPagina();
    },
    verOperacional(data) {
      abrir('operacionalDia', 'Operacional', { dia: data, mudarDia: () => {}, somenteDia: true });
    },
    concluir() { atualizar(); fecharPagina(); }
  };
  const Tela = paginas[pagina?.tipo];
  const TelaComDia = aba === 'Agenda' ? Agenda : Operacional;

  if (iniciando) return <ActivityIndicator style={{ flex: 1 }} accessibilityLabel="Restaurando sessão" color={cores.marca} />;
  if (!token) return <Login erroSessao={erroSessao} entrar={sessao => { definirErroSessao(''); definirToken(sessao); }} />;

  return <>
    <View style={{ paddingHorizontal: 16, paddingVertical: 9, backgroundColor: cores.cartao, gap: 8 }}>
      <View style={[estilo.linha, { justifyContent: 'space-between' }]}>
        <View style={[estilo.linha, { flex: 1 }]}>
          {!pagina && <Image source={marca} style={{ width: 32, height: 32, borderRadius: 9 }} />}
          <Text style={[estilo.titulo, { flexShrink: 1 }]}>{pagina?.titulo ?? aba}</Text>
        </View>
        {pagina ? <Botao titulo="Voltar" tipo="leve" onPress={voltar} />
          : <Botao titulo="Configurações" tipo="leve" onPress={() => abrir('config', 'Configurações')} />}
      </View>
      <Erro mensagem={erroCobranca} />
      {rascunho && <View style={estilo.painel}>
        <Texto>Você enviou pelo WhatsApp a cobrança de {reais(rascunho.valorTotal)} para {rascunho.nome}?</Texto>
        <View style={estilo.linha}>
          <Botao titulo="Sim, confirmei o envio" tipo="verde" disabled={cobrando} onPress={() => resolverCobranca(true)} />
          <Botao titulo="Cancelar cobrança" tipo="leve" disabled={cobrando} onPress={() => resolverCobranca(false)} />
        </View>
      </View>}
    </View>
    {pagina
      ? <ScrollView key={pagina.id} contentContainerStyle={estilo.pagina} keyboardShouldPersistTaps="handled">
        {Tela && <Tela app={app} {...pagina.props} />}
        {pagina.tipo === 'cadastro' && <Cadastro app={app} {...pagina.props} aoSalvar={fecharPagina} />}
        {pagina.tipo === 'config' && <>
          <Botao titulo="Catálogo de serviços" onPress={() => abrir('servicos', 'Catálogo de serviços')} />
          <Botao titulo="Sair da sessão" tipo="leve" onPress={() => tarefaCobranca(sair)} />
        </>}
      </ScrollView>
      : aba === 'Clientes' ? <Clientes app={app} /> : aba === 'Gestão' ? <Gestao app={app} /> : <TelaComDia app={app} dia={dia} mudarDia={mudarDia} />}
    {rotaAtiva && <PainelRota app={app} rota={rotaAtiva} maximizado={mapaMaximizado} maximizar={maximizarMapa}
      finalizar={() => { maximizarMapa(false); definirRotaAtiva(null); atualizar(); }} />}
    {!pagina && <View style={{ flexDirection: 'row', justifyContent: 'space-evenly', gap: 4, padding: 8, backgroundColor: cores.cartao, borderTopWidth: 1, borderColor: cores.marcaBorda }}>
      {abas.map((nome, i) => <Botao key={nome} compacto icone={['▦', '✓', '◎', '≡'][i]} titulo={nome} tipo={aba === nome ? 'primario' : 'leve'}
        selecionado={aba === nome} onPress={() => definirAba(nome)} />)}
    </View>}
  </>;
}

export default function App() {
  return <SafeAreaProvider>
    <SafeAreaView style={{ flex: 1, backgroundColor: cores.fundo }}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Aplicacao />
      </KeyboardAvoidingView>
    </SafeAreaView>
  </SafeAreaProvider>;
}

import Constants from 'expo-constants';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Image, Linking, Modal, Platform, Pressable, ScrollView, Text, TurboModuleRegistry, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { Botao, Campo, Erro, Estado, Texto, cores, estilo, useDados, useEnvio } from './ui';
import { dataHora, dataBR, local } from './formatos';
import { ErroVisivel } from './erros';
import { assinatura, segmentosGoogle } from './destinos';
import type {
  CalculoIndisponivel, Contexto, Coordenadas, Destino, Enviar, ModoNavegacao, Paginas, Parada, PetParada, Preparacao, PreviaRota, PropsTela, RegistroRota, RotaEmUso,
  SituacaoPet, TipoRota, Trajeto, TrajetoServidor, Transportes
} from './tipos';

type ModuloNavegacao = typeof import('./navegacao');
type ModoPartida = 'gps' | 'base' | 'manual';

export const navegacaoIntegrada = Boolean(Constants.expoConfig?.extra?.navegacao?.[Platform.OS] && TurboModuleRegistry.get('NavModule'));
const nomes: Record<TipoRota, string> = { retirada: 'retirada', entrega: 'entrega' };
const nomePlural: Record<TipoRota, string> = { retirada: 'retiradas', entrega: 'entregas' };

export function iconeParada(itens: Pick<PetParada, 'especie'>[]) {
  const especies = new Set(itens.map(item => item.especie ?? null));
  if (especies.size > 1) {
    const simbolos: Record<string, string> = { CAO: '🐶', GATO: '🐱', OUTRO: '🐾' };
    return { icone: [...new Set([...especies].map(especie => simbolos[especie ?? ''] ?? '🐾'))].join(''), rotulo: 'Pets de tipos diferentes' };
  }
  if (especies.has('GATO')) return { icone: itens.length === 1 ? '🐱' : '🐱🐱', rotulo: 'Gatos' };
  if (especies.has('CAO')) return { icone: itens.length === 1 ? '🐶' : '🐶🐶', rotulo: 'Cachorros' };
  return { icone: '🐾', rotulo: 'Pets' };
}

function enderecoDigitado(valor: string): string | Coordenadas | undefined {
  const entrada = valor.trim();
  const coordenadas = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(entrada);
  if (!coordenadas) return entrada || undefined;
  const [, latitude = '', longitude = ''] = coordenadas;
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (Math.abs(lat) > 85 || Math.abs(lng) > 180) throw new ErroVisivel('Confira as coordenadas copiadas do Google Maps.');
  return { lat, lng };
}

async function localizacao(): Promise<Coordenadas> {
  const permissao = await Location.requestForegroundPermissionsAsync();
  if (!permissao.granted) throw new ErroVisivel('Localização não autorizada. Informe o ponto de partida manualmente ou use a base.');
  if (!await Location.hasServicesEnabledAsync()) throw new ErroVisivel('Ative a localização do aparelho ou informe o ponto de partida.');
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  try {
    const posicao = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<never>((_, rejeitar) => {
        temporizador = setTimeout(() => rejeitar(new ErroVisivel('O aparelho demorou para localizar você. Informe o ponto de partida manualmente.')), 10000);
      })
    ]);
    return { lat: posicao.coords.latitude, lng: posicao.coords.longitude };
  } finally {
    clearTimeout(temporizador);
  }
}

export function PlanejarRota({ app, tipo }: PropsTela & Paginas['planejarRota']) {
  const [blocoId, mudarBloco] = useState<number | null>(null);
  const [selecionados, selecionar] = useState<number[]>([]);
  const [origem, mudarOrigem] = useState('');
  const [modo, mudarModo] = useState<ModoPartida>('gps');
  const [alternativos, definirAlternativos] = useState<Record<number, string>>({});
  const [editando, editar] = useState<Record<number, boolean>>({});
  const [falhas, definirFalhas] = useState<Record<number, string>>({});
  const [origemErro, erroOrigem] = useState('');
  const [baseErro, erroBase] = useState('');
  const [previa, definirPrevia] = useState<PreviaRota | null>(null);
  const rota = '/rotas/preparacao?tipo=' + tipo + (blocoId ? '&blocoId=' + blocoId : '');
  const recurso = useDados<Preparacao>(app.requisitar, rota, app.versao);
  const preparar = recurso.dados;
  const podeIntegrar = navegacaoIntegrada && preparar?.navegacao;
  const envio = useEnvio(app.requisitar);
  const clientes = preparar?.clientes ?? [];
  const limite = preparar?.maxParadas ?? 12;
  const idsValidos = selecionados.filter(id => clientes.some(item => item.id === id));
  const blocoCorreto = !blocoId || blocoId === preparar?.blocoId;
  const selecaoInicial = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!preparar || !blocoCorreto) return;
    const chave = tipo + ':' + preparar.blocoId;
    if (selecaoInicial.current === chave) {
      selecionar(anteriores => anteriores.filter(id => preparar.clientes.some(item => item.id === id)));
      return;
    }
    selecaoInicial.current = chave;
    selecionar(preparar.clientes.slice(0, preparar.maxParadas).map(c => c.id));
  }, [preparar, blocoCorreto, tipo]);

  function alternar(id: number) {
    selecionar(atuais => atuais.includes(id) ? atuais.filter(item => item !== id)
      : atuais.length < limite ? [...atuais, id] : atuais);
  }

  async function iniciar(enviar: Enviar) {
    if (!preparar || !idsValidos.length || !blocoCorreto) return;
    definirFalhas({});
    erroOrigem('');
    erroBase('');
    const partida = modo === 'gps' ? await localizacao() : modo === 'manual' ? enderecoDigitado(origem) : undefined;
    if (modo === 'manual' && !partida) throw new ErroVisivel('Informe o endereço ou as coordenadas de partida.');
    const dados = await enviar<PreviaRota | CalculoIndisponivel>('/rotas/calcular', 'POST', {
      tipo, ...(podeIntegrar && { integrada: true }), ...(tipo === 'retirada' && { blocoId: preparar.blocoId }),
      ...(partida && { origem: partida }),
      clientes: idsValidos.map(id => ({ id, endereco: enderecoDigitado(alternativos[id] ?? '') }))
    }, false, { timeout: 55000 });
    if (!dados.paradas) {
      definirFalhas(Object.fromEntries(dados.indisponiveis.map(item => [item.id, item.motivo])));
      editar(atuais => ({ ...atuais, ...Object.fromEntries(dados.indisponiveis.map(item => [item.id, true])) }));
      erroOrigem(dados.origemErro ?? '');
      erroBase(dados.baseErro ?? '');
      return;
    }
    if (dados.planoToken) definirPrevia(dados);
    else app.iniciarMapa(dados);
  }

  if (app.rotaEmAndamento) return <>
    <Texto>Já há uma rota em andamento.</Texto>
    <Botao titulo="Voltar ao mapa" onPress={app.abrirMapa} />
  </>;
  if (app.rotaPendenteConsulta) return <>
    <Texto>{app.erroRota ? 'Não foi possível consultar a rota em andamento.' : 'Consultando rota em andamento…'}</Texto>
    {!!app.erroRota && <Botao titulo="Tentar novamente" onPress={() => app.recarregarRota()} />}
  </>;
  let PreviaMapa: ModuloNavegacao['PreviaMapa'] | null = null;
  if (previa?.mapaGeral && podeIntegrar) {
    try { ({ PreviaMapa } = require('./navegacao') as ModuloNavegacao); } catch { PreviaMapa = null; }
  }
  if (previa) return <>
    {previa.mapa ? <Mapa rota={previa} /> : PreviaMapa && <PreviaMapa rota={previa} />}
    <Texto>{previa.paradas.length} paradas · {Math.round(previa.segundos / 60)} min · retorno ao petshop</Texto>
    {previa.paradas.map((parada, i) => <Texto key={parada.id}>{i + 1}. {parada.nome}</Texto>)}
    <Erro mensagem={envio.erro} />
    <Botao titulo="Confirmar rota" disabled={envio.ocupado} onPress={() => envio.executar(async enviar => {
      let registro: RegistroRota;
      try {
        registro = await enviar<RegistroRota>('/rotas', 'POST', { planoToken: previa.planoToken }, true);
      } catch (erro) {
        await app.recarregarRota();
        throw erro;
      }
      const posicoes = Object.fromEntries([...previa.paradas, { id: 'base', ponto: previa.destino }]
        .map(item => [item.id, item.ponto]));
      const { mapaGeral, planoToken, ...dadosPrevia } = previa;
      app.iniciarMapa({ ...dadosPrevia, ...registro.plano,
        mapa: previa.mapa, paradas: registro.plano.paradas.map((item, i) => ({ ...item, pino: previa.paradas[i].pino })),
        posicoes, baseValida: registro.baseValida, enderecosInvalidos: registro.enderecosInvalidos, persistida: registro.id, revisao: registro.revisao, modoNavegacao: previa.modoNavegacao });
    })} />
    <Botao titulo="Rever seleção" tipo="leve" disabled={envio.ocupado} onPress={() => definirPrevia(null)} />
  </>;
  return <Estado recurso={recurso}>
    {preparar && <>
      {preparar.baseConfirmada === false && <Erro mensagem="Confirme o endereço do petshop nas configurações antes de calcular a rota." />}
      <PendenciasMapa preparar={preparar} />
      {tipo === 'retirada' && <>
        <Text style={estilo.subtitulo}>Bloco de retirada</Text>
        {!preparar.blocos.length && <Texto suave>Não há blocos com pets aguardando retirada pelo petshop hoje.</Texto>}
        {!!preparar.blocos.length && !preparar.blocoId && <Texto suave>Escolha um bloco de hoje para planejar a retirada.</Texto>}
        <View style={estilo.linha}>{preparar.blocos.map(b => <Botao key={b.id}
          titulo={dataHora(b.inicio) + ' – ' + local(b.fim).slice(-5)}
          tipo="leve" selecionado={b.id === preparar.blocoId}
          disabled={envio.ocupado} onPress={() => { if (b.id === preparar.blocoId) return; mudarBloco(b.id); selecionar([]); definirFalhas({}); }} />)}</View>
      </>}
      {blocoCorreto && !!clientes.length && <>
        <Text style={estilo.subtitulo}>Paradas · {idsValidos.length} de {clientes.length}</Text>
        {(clientes.length > limite) && <Texto suave>Até {limite} casas por trajeto. Você pode continuar em outra rota.</Texto>}
        <View style={estilo.linha}>
          <Botao titulo={clientes.length > limite ? 'Selecionar até ' + limite : 'Selecionar todas'}
            tipo="leve" disabled={envio.ocupado} onPress={() => selecionar(clientes.slice(0, limite).map(c => c.id))} />
          <Botao titulo="Limpar seleção" tipo="leve" disabled={envio.ocupado} onPress={() => selecionar([])} />
        </View>
        {clientes.map(item => {
          const incluido = selecionados.includes(item.id);
          const { icone } = iconeParada(item.itens);
          return <View key={item.id} style={estilo.painel}>
            <Text style={estilo.subtitulo}>{icone} {item.nome}</Text>
            <Texto>{item.itens.map(pet => pet.nome).join(', ')}</Texto>
            <Texto suave>{item.endereco}</Texto>
            <Erro mensagem={falhas[item.id] ? 'Rota indisponível. ' + falhas[item.id] : undefined} />
            {editando[item.id] ? <Campo rotulo={'Endereço alternativo de ' + item.nome}
              value={alternativos[item.id] ?? ''} onChangeText={valor => definirAlternativos(atuais => ({ ...atuais, [item.id]: valor }))}
              editable={!envio.ocupado} placeholder="Rua, número, cidade, UF ou latitude, longitude" /> :
              <Botao titulo="Corrigir endereço nesta rota" tipo="leve" disabled={envio.ocupado}
                onPress={() => editar(atuais => ({ ...atuais, [item.id]: true }))} />}
            <Botao titulo={incluido ? 'Incluída ✓' : 'Incluir na rota'} selecionado={incluido}
              disabled={envio.ocupado || (!incluido && idsValidos.length >= limite)} tipo="leve"
              onPress={() => alternar(item.id)} />
          </View>;
        })}
        <Text style={estilo.subtitulo}>Ponto de partida</Text>
        <View style={estilo.linha}>
          {([['gps', 'Minha localização'], ...(preparar.temBase ? [['base', 'Petshop']] : []), ['manual', 'Digitar endereço']] as [ModoPartida, string][])
            .map(([id, titulo]) => <Botao key={id} titulo={titulo} selecionado={id === modo} tipo="leve"
              disabled={envio.ocupado} onPress={() => mudarModo(id)} />)}
        </View>
        {modo === 'manual' && <Campo rotulo="Endereço ou coordenadas de partida" value={origem} onChangeText={mudarOrigem}
          editable={!envio.ocupado} />}
        <Texto suave>O trajeto termina {preparar.temBase ? 'no petshop' : 'no ponto de partida'}.</Texto>
        <Erro mensagem={origemErro || baseErro || envio.erro} />
        <Botao titulo={envio.ocupado ? 'Calculando…' : 'Iniciar rota'} disabled={envio.ocupado || !idsValidos.length || !preparar.configurado || preparar.baseConfirmada === false}
          onPress={() => envio.executar(iniciar)} />
        {envio.ocupado && <Botao titulo="Cancelar cálculo" tipo="leve" onPress={envio.cancelar} />}
      </>}
      {!clientes.length && (tipo === 'entrega' || preparar.blocoId) &&
        <Texto suave>{tipo === 'entrega' ? 'Nenhum pet recebido aguarda devolução pelo petshop.' : 'Nenhum pet aguarda retirada neste bloco.'}</Texto>}
      <Botao titulo="Atualizar paradas" tipo="leve" disabled={envio.ocupado} onPress={recurso.recarregar} />
    </>}
  </Estado>;
}

// Diz exatamente qual parte da configuração falta, para não confundir com defeito.
export function PendenciasMapa({ preparar, noAplicativo = navegacaoIntegrada }: { preparar: Preparacao; noAplicativo?: boolean }) {
  if (!preparar.configurado) return <View style={estilo.painel}>
    <Text style={estilo.subtitulo}>O cálculo de rotas está desligado</Text>
    <Texto>Falta a chave do Google Maps no servidor: GOOGLE_MAPS_API_KEY.</Texto>
    <Texto suave>Enquanto isso, confirme retiradas e entregas no Operacional.</Texto>
  </View>;
  const faltas = [!preparar.navegacao && 'ligar MAPS_NATIVE_NAVIGATION_ENABLED no servidor',
    !noAplicativo && 'instalar uma versão do aplicativo gerada com GOOGLE_NAV_ANDROID_KEY'].filter(Boolean);
  return faltas.length ? <Texto suave>{'A rota abre no Google Maps. Para navegar aqui dentro, falta ' + faltas.join(' e ') + '.'}</Texto> : null;
}

function Mapa({ rota, mini }: { rota: Pick<RotaEmUso, 'mapa' | 'mapaErro' | 'paradas'>; mini?: boolean }) {
  const [erroImagem, definirErro] = useState(false);
  if (!rota.mapa || erroImagem) {
    return <Texto suave>{mini ? 'Mapa indisponível. Toque para ver as paradas.' :
      rota.mapaErro ?? 'Não foi possível exibir o mapa. Abra a próxima parada no Google Maps.'}</Texto>;
  }
  return <View style={{ width: '100%', aspectRatio: 560 / 360, maxWidth: 560, alignSelf: 'center', overflow: 'hidden',
    backgroundColor: cores.fundo, borderRadius: 10 }}>
    <Image accessibilityLabel="Mapa Google da rota de transporte" source={{ uri: 'data:image/png;base64,' + rota.mapa }}
      style={{ width: '100%', height: '100%' }} resizeMode="stretch" onError={() => definirErro(true)} />
    {rota.paradas.map((item, i) => item.pino && <View key={item.id} pointerEvents="none" style={{
      position: 'absolute', left: `${item.pino.x * 100}%`, top: `${item.pino.y * 100}%`,
      transform: [{ translateX: mini ? -7 : -15 }, { translateY: mini ? -7 : -15 }],
      paddingHorizontal: mini ? 2 : 4, paddingVertical: mini ? 0 : 2, backgroundColor: cores.cartao,
      borderColor: cores.marca, borderWidth: 1, borderRadius: 9
    }}>
      <Text style={{ fontSize: mini ? 8 : 12, color: cores.texto, fontWeight: '700' }}>{i + 1}{!mini && ' ' + iconeParada(item.itens).icone}</Text>
    </View>)}
  </View>;
}

interface PropsPainel {
  app: Contexto; rota: RotaEmUso; maximizado: boolean; maximizar: (aberto: boolean) => void; finalizar: () => void;
}

export function PainelRota({ app, rota, maximizado, maximizar, finalizar }: PropsPainel) {
  const integrada = Boolean(rota.persistida);
  const [modo, definirModo] = useState<ModoNavegacao | null>(null);
  const [navegando, definirNavegando] = useState(false);
  const [verLista, definirVerLista] = useState(false);
  const trajetoRecente = useRef<(TrajetoServidor & { registro: RegistroRota; partida: Coordenadas }) | null>(null);
  const [segmento, definirSegmento] = useState(0);
  const enderecosInvalidos = rota.enderecosInvalidos ?? [];
  const externa = rota.baseValida !== false && !enderecosInvalidos.length;
  const nativa = externa && integrada && navegacaoIntegrada && rota.modoNavegacao !== 'externa' && rota.modoNavegacao !== 'lista';
  const usarGps = nativa && modo !== 'externa' && modo !== 'lista';
  let Navegacao: ModuloNavegacao['Navegacao'] | null = null;
  if (usarGps) {
    try { ({ Navegacao } = require('./navegacao') as ModuloNavegacao); } catch { Navegacao = null; }
  }
  const [pulados, pular] = useState<Set<number>>(new Set());
  const ids = useMemo(() => rota.paradas.flatMap(item => item.itens.map(pet => pet.id)).join(','), [rota]);
  const recurso = useDados<SituacaoPet[]>(app.requisitar, '/rotas/situacao?ids=' + ids, app.versao);
  const envio = useEnvio(app.requisitar);
  useEffect(() => {
    if (!integrada) return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') recurso.recarregar();
    }, 30000);
    return () => clearInterval(timer);
  }, [integrada, ids]);
  const situacao = new Map(recurso.dados?.map(item => [item.id, item]));
  const retirada = rota.tipo === 'retirada';
  const pendente = (id: number): boolean => {
    const atual = situacao.get(id);
    return retirada ? atual?.statusOperacional === 'AGUARDANDO' && atual.modalidadeRetirada === 'PETSHOP'
      : atual?.statusOperacional === 'RECEBIDO' && atual.modalidadeDevolucao === 'PETSHOP';
  };
  const pulada = (item: Parada): boolean => integrada ? Boolean(item.pulada) : pulados.has(item.id);
  const ativa = (item: Parada): boolean => !pulada(item) && item.itens.some(pet => pendente(pet.id));
  const continuadas = rota.progresso?.continuadas ?? [];
  const restantes = rota.paradas.map((item, i) => ({ ...item, ordem: i + 1 }))
    .filter(item => ativa(item) && !continuadas.includes(item.id));
  const proxima = restantes[0];
  const base: Destino = { id: null, nome: rota.retorno, ponto: rota.destino,
    endereco: rota.enderecoBase ?? rota.destino.endereco };
  const fila: Destino[] = [...restantes, base];
  const chaveFila = assinatura(fila);
  const aguardando = Boolean(proxima && rota.progresso?.paradaId === proxima.id);
  useEffect(() => definirSegmento(0), [chaveFila]);
  const trocarProgresso = async (paradaId: number | null, acao: 'chegar' | 'continuar') => {
    try {
      const registro = await app.requisitar<RegistroRota>('/rotas/' + rota.persistida + '/progresso', {
        metodo: 'PATCH', dados: { revisao: rota.revisao, paradaId, acao }
      });
      app.atualizarRota(registro);
    } catch (erro) {
      await app.recarregarRota();
      throw erro;
    }
  };
  async function obterTrajeto(posicao: Coordenadas, destinos: Destino[], signal: AbortSignal): Promise<Trajeto> {
    const recente = trajetoRecente.current;
    if (recente && recente.registro.revisao === rota.revisao && Date.now() - recente.calculadaEm < 120000 &&
        Math.abs(posicao.lat - recente.partida.lat) < 0.001 && Math.abs(posicao.lng - recente.partida.lng) < 0.001 &&
        recente.paradas.join(',') === destinos.filter(item => item.id !== null).map(item => item.id).join(',')) {
      trajetoRecente.current = null;
      return recente;
    }
    const mesmaPartida = rota.origem && Math.abs(posicao.lat - rota.origem.lat) < 0.001 &&
      Math.abs(posicao.lng - rota.origem.lng) < 0.001;
    if (mesmaPartida && Date.now() - (rota.calculadaEm ?? 0) < 120000 &&
        assinatura(destinos) === assinatura([...rota.paradas, base]) && rota.routeToken) return rota;
    const trajeto = await app.requisitar<TrajetoServidor>('/rotas/' + rota.persistida + '/trajeto', {
      metodo: 'POST', dados: { revisao: rota.revisao, origem: { lat: posicao.lat, lng: posicao.lng } },
      timeout: 55000, signal
    });
    if (trajeto.paradas.join(',') !== destinos.filter(item => item.id !== null).map(item => item.id).join(',')) {
      await app.recarregarRota();
      throw new Error('As paradas mudaram. Atualize a rota.');
    }
    return trajeto;
  }
  function reotimizar() {
    return envio.executar(async enviar => {
      try {
        const partida = await localizacao();
        const trajeto = await enviar<TrajetoServidor & { registro: RegistroRota }>('/rotas/' + rota.persistida + '/reotimizar', 'POST',
          { revisao: rota.revisao, origem: partida }, false, { timeout: 55000 });
        trajetoRecente.current = { ...trajeto, partida };
        app.atualizarRota(trajeto.registro);
      } catch (erro) {
        await app.recarregarRota();
        throw erro;
      }
    });
  }
  const destinosExternos = fila.map(item => ({
    ...item, ponto: rota.posicoes?.[item.id ?? 'base'] ?? item.ponto,
    endereco: item.enderecoAlternativo ?? item.endereco
  }));
  let partes: ReturnType<typeof segmentosGoogle> = [];
  if (externa && (!Navegacao || modo === 'externa') && modo !== 'lista' && recurso.dados) {
    try { partes = segmentosGoogle(destinosExternos); } catch { partes = []; }
  }
  const trecho = Math.min(segmento, Math.max(0, partes.length - 1));
  function abrirExterno(apenasProxima: boolean) {
    return envio.executar(async () => {
      try {
        const parte = apenasProxima ? segmentosGoogle(destinosExternos.slice(0, 1))[0] : partes[trecho];
        if (!parte) throw new Error('Trecho ausente');
        await Linking.openURL(parte.url);
      } catch {
        throw new ErroVisivel('Não foi possível abrir este trecho no Google Maps. Confira o endereço ou use a lista.');
      }
    });
  }
  function encerrar(acao: 'cancelar' | 'finalizar') {
    if (!integrada) return finalizar();
    void envio.executar(async enviar => {
      await enviar('/rotas/' + rota.persistida + '/' + acao, 'POST');
      finalizar();
    });
  }
  function cancelar() {
    Alert.alert('Cancelar esta rota?', 'Retiradas e entregas já confirmadas serão mantidas. Pendências continuam no Operacional.', [
      { text: 'Continuar rota', style: 'cancel' },
      { text: 'Cancelar rota', style: 'destructive', onPress: () => encerrar('cancelar') }
    ]);
  }
  function terminar() {
    Alert.alert('Finalizar ' + nomePlural[rota.tipo] + '?',
      'Os atendimentos ainda pendentes continuam no Operacional.', [
        { text: 'Continuar rota', style: 'cancel' },
        { text: 'Finalizar rota', onPress: () => encerrar('finalizar') }
      ]);
  }

  const cheia = Boolean(Navegacao) && navegando && maximizado && !verLista && !aguardando;
  // Na chegada, a casa em que o motorista está vem primeiro. O número continua sendo o da ordem aprovada.
  const paradas = rota.paradas.map((item, i) => ({ item, i }))
    .sort((a, b) => Number(aguardando && b.item.id === proxima?.id) - Number(aguardando && a.item.id === proxima?.id));

  const detalhes = <ScrollView style={{ flex: 1 }} contentContainerStyle={estilo.pagina}>
          <View style={[estilo.linha, { justifyContent: 'space-between' }]}>
            <Text style={estilo.titulo}>Rota de {nomes[rota.tipo]}</Text>
            {navegando && <Botao titulo="Voltar ao mapa" onPress={() => definirVerLista(false)} />}
            <Botao titulo="Minimizar mapa" tipo="leve" onPress={() => maximizar(false)} />
          </View>
          {(!Navegacao || rota.mapa) && <Mapa rota={rota} />}
          {rota.segundos !== undefined && <Texto>{Math.round(rota.segundos / 60)} min · {((rota.metros ?? 0) / 1000).toFixed(1).replace('.', ',')} km · retorno: {rota.retorno}</Texto>}
          {rota.baseValida === false && <Erro mensagem="A base da rota mudou. Use a lista ou planeje uma nova rota." />}
          {!!enderecosInvalidos.length && <Erro mensagem="Um endereço mudou. Confira as paradas sinalizadas antes de voltar a navegar." />}
          <Estado recurso={recurso}>
            {recurso.dados && <>
              <View style={estilo.linha}>
                {nativa && !usarGps && <Botao titulo="Navegar no aplicativo" tipo="leve" onPress={() => definirModo('integrada')} />}
                {externa && modo !== 'externa' && <Botao titulo="Google Maps externo" tipo="leve" onPress={() => definirModo('externa')} />}
                {modo !== 'lista' && <Botao titulo="Usar lista" tipo="leve" onPress={() => definirModo('lista')} />}
              </View>
              {externa && (!Navegacao || modo === 'externa') && modo !== 'lista' && <>
                {!!partes.length && <>
                  <Texto suave>Trecho {trecho + 1} de {partes.length} · até {partes[trecho]?.destinos.at(-1)?.nome}</Texto>
                  <View style={estilo.linha}>
                    <Botao titulo="Trecho anterior" tipo="leve" disabled={trecho === 0} onPress={() => definirSegmento(trecho - 1)} />
                    <Botao titulo="Próximo trecho" tipo="leve" disabled={trecho + 1 >= partes.length} onPress={() => definirSegmento(trecho + 1)} />
                  </View>
                  <Botao titulo="Abrir este trecho no Google Maps" disabled={envio.ocupado} onPress={() => abrirExterno(false)} />
                </>}
                <Botao titulo={'Navegar só até ' + (proxima?.nome ?? rota.retorno)} tipo="leve"
                  disabled={envio.ocupado} onPress={() => abrirExterno(true)} />
              </>}
              {integrada && externa && restantes.length > 1 && !aguardando && <Botao
                titulo="Reotimizar paradas restantes" tipo="leve" disabled={envio.ocupado}
                onPress={() => Alert.alert('Reotimizar paradas restantes?',
                  'O Google Maps recalculará a ordem a partir da sua localização atual.', [
                    { text: 'Manter ordem', style: 'cancel' }, { text: 'Reotimizar', onPress: reotimizar }
                  ])} />}
              {integrada && !Navegacao && !aguardando && !rota.progresso?.base && <Botao
                titulo={'Cheguei em ' + (proxima?.nome ?? rota.retorno)} disabled={envio.ocupado}
                onPress={() => envio.executar(() => trocarProgresso(proxima?.id ?? null, 'chegar'))} />}
              {rota.progresso?.base && !proxima && <Texto>Chegada à base registrada. Finalize a rota quando concluir.</Texto>}
              {aguardando && proxima && <Botao titulo="Continuar com pendências nesta parada" tipo="leve" disabled={envio.ocupado}
                onPress={() => envio.executar(() => trocarProgresso(proxima.id, 'continuar'))} />}
              {paradas.map(({ item, i }) => <View style={estilo.painel} key={item.id}>
                <Text style={estilo.subtitulo}>{i + 1}. {iconeParada(item.itens).icone} {item.nome}</Text>
                <Texto suave>{item.ponto.endereco ?? (item.ponto.placeId ? item.endereco : item.ponto.lat + ', ' + item.ponto.lng)}</Texto>
                {enderecosInvalidos.includes(item.id) && <Erro mensagem="Endereço atualizado desde a confirmação da rota." />}
                {pulada(item) && <Texto suave>Parada pulada nesta rota</Texto>}
                {continuadas.includes(item.id) && <Texto suave>Você seguiu adiante. Pendências no Operacional</Texto>}
                {item.itens.map(pet => {
                  const status = situacao.get(pet.id);
                  const concluido = retirada ? ['RECEBIDO', 'ENTREGUE'].includes(status?.statusOperacional ?? '')
                    : status?.statusOperacional === 'ENTREGUE';
                  return <View style={estilo.linha} key={pet.id}>
                    <Texto>{pet.nome}{concluido ? retirada ? ' · Retirado' : ' · Entregue' : !pendente(pet.id) ? ' · Fora desta rota' : ''}</Texto>
                    {!pulada(item) && status && pendente(pet.id) && <Botao tipo={aguardando && item.id === proxima?.id ? 'primario' : 'leve'} disabled={envio.ocupado}
                      titulo={(retirada ? 'Confirmar retirada de ' : 'Confirmar devolução de ') + pet.nome} onPress={() => {
                        if (retirada) return envio.executar(async enviar => {
                          await enviar('/atendimentos/' + pet.id + '/status', 'PATCH', { status: 'RECEBIDO' });
                          app.atualizar();
                        });
                        maximizar(false);
                        app.abrir('entrega', 'Finalizar atendimento', { item: {
                          id: pet.id, valorPrevisto: status.valorPrevisto,
                          dadosPreco: status.dadosPreco, servicos: status.servicos,
                          animal: { id: status.animalId, nome: pet.nome, clienteId: item.id, cliente: { nome: item.nome } }
                        } });
                      }} />}
                  </View>;
                })}
                {(ativa(item) || pulada(item)) && <Botao tipo="leve" titulo={pulada(item) ? 'Reincluir nesta rota' : 'Pular parada'}
                  disabled={envio.ocupado} onPress={() => integrada ? envio.executar(async enviar => {
                    try {
                      const atual = await enviar<RegistroRota>('/rotas/' + rota.persistida + '/paradas/' + item.id, 'PATCH', {
                        revisao: rota.revisao, pulada: !pulada(item)
                      });
                      app.atualizarRota(atual);
                    } catch (erro) {
                      await app.recarregarRota();
                      throw erro;
                    }
                  }) : pular(atuais => {
                    const proximo = new Set(atuais);
                    if (proximo.has(item.id)) proximo.delete(item.id); else proximo.add(item.id);
                    return proximo;
                  })} />}
              </View>)}
            </>}
          </Estado>
          <Erro mensagem={envio.erro} />
          <Botao titulo={'Finalizar ' + nomePlural[rota.tipo]} onPress={terminar} />
          {integrada && <Botao titulo="Cancelar rota" tipo="perigo" disabled={envio.ocupado} onPress={cancelar} />}
        </ScrollView>;
  const mini = <Pressable accessibilityRole="button" accessibilityLabel="Expandir mapa da rota" onPress={() => maximizar(true)}
    style={[estilo.painel, { flexDirection: 'row', alignItems: 'center', marginHorizontal: 10, marginVertical: 5, padding: 6 }]}>
    {!integrada && <View style={{ width: 96 }}><Mapa rota={rota} mini /></View>}
    <View style={{ flex: 1 }}>
      <Text style={estilo.subtitulo}>Rota de {nomes[rota.tipo]}</Text>
      <Texto suave>{recurso.dados ? 'Rota em andamento · ' + restantes.length + ' casas restantes' : 'Consultando paradas…'}</Texto>
      <Texto suave>{proxima ? 'Próxima parada · ' + proxima.nome : 'Toque para abrir a rota'}</Texto>
    </View>
  </Pressable>;
  if (rota.persistida) return <View style={maximizado ? {
    position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 5, elevation: 8, backgroundColor: cores.fundo
  } : { backgroundColor: cores.fundo }}>
    {Navegacao && <Navegacao destinos={recurso.dados ? fila : null}
      aguardando={aguardando} chegouBase={Boolean(rota.progresso?.base && !proxima)} obterTrajeto={obterTrajeto}
      registrarChegada={id => trocarProgresso(id, 'chegar')} rotaId={rota.persistida} retomada={rota.retomada}
      posicoes={rota.posicoes} expandida={maximizado} cheia={cheia} aoNavegar={definirNavegando}
      verParadas={() => definirVerLista(true)} minimizar={() => maximizar(false)} />}
    {maximizado ? !cheia && detalhes : mini}
    {!maximizado && <View style={[estilo.linha, { paddingHorizontal: 10, paddingBottom: 6 }]}>
      <Botao titulo="Cancelar rota" tipo="leve" disabled={envio.ocupado} onPress={cancelar} />
      <Erro mensagem={envio.erro} />
    </View>}
  </View>;
  return <>
    {!maximizado && mini}
    <Modal visible={maximizado} animationType="slide" onRequestClose={() => maximizar(false)}>
      <SafeAreaView style={{ flex: 1, backgroundColor: cores.fundo }}>{detalhes}</SafeAreaView>
    </Modal>
  </>;
}

const resumo: [keyof Transportes, string][] = [
  ['retirados', 'Retirados pelo petshop'], ['entregues', 'Entregues pelo petshop'],
  ['retiradasPendentes', 'Retiradas do dia sem confirmação'], ['entregasPendentes', 'Devoluções pendentes ao corte']
];
export function TransportesDia({ app, dia }: PropsTela & Paginas['transportesDia']) {
  const recurso = useDados<Transportes>(app.requisitar, '/gestao/transportes/' + dia, app.versao);
  const { dados } = recurso;
  return <Estado recurso={recurso}>
    {dados && <>
      <Texto suave>{dataBR(dia)} · Registros do Operacional</Texto>
      {resumo.map(([chave, titulo]) => {
        const clientes = dados[chave];
        return <View key={chave} style={estilo.painel}>
          <Text style={estilo.subtitulo}>{titulo} · {clientes.reduce((total, c) => total + c.pets.length, 0)} pets</Text>
          {!clientes.length && <Texto suave>Nenhum registro.</Texto>}
          {clientes.map(cliente => <View key={cliente.id}>
            <Texto>{cliente.nome}</Texto>
            {cliente.pets.map(pet => <Texto suave key={pet.id}>{pet.nome}{pet.horario ? ' · ' + dataHora(pet.horario) : ''}</Texto>)}
          </View>)}
        </View>;
      })}
    </>}
  </Estado>;
}

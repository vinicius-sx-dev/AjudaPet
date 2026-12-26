import { useFeedback } from './feedback';
import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import {
  AccessibilityInfo, Alert, Animated, AppState, PanResponder, Platform, Pressable, ScrollView, Text, View,
  type LayoutRectangle, type ViewStyle
} from 'react-native';
import { Botao, Campo, Erro, Estado, Texto, cores, estilo, fontes, useDados, useEnvio } from './ui';
import { Icone, RostoPet } from './marca';
import { local, instante, contar, dataBR, dataHora, diaSemana, faixaHoraria, mascaraData, reais, situacao, somarDias } from './formatos';
import { datasDosAlvos, intencao, type Alvo, type Arraste, type Intencao } from './alvosAgenda';
import type { Atendimento, AtendimentoOperacional, Bloco, Conflito, Modalidade, PropsAba, Status } from './tipos';

interface Toque { x: number; y: number }
// O arraste ganha caixa e pega depois que a janela é medida.
type Origem = Arraste & { intencoes: Map<string, Intencao>; caixa?: LayoutRectangle; pega?: Toque; solto?: boolean };
type OrigemMedida = Origem & { caixa: LayoutRectangle };
type Resultado = Intencao & { alvo?: Alvo; caixa?: LayoutRectangle };
type Movimento = { dia: string; item: Atendimento; destino: number };

const estados: [Status, string][] = [['AGUARDANDO', 'Aguardando'], ['RECEBIDO', 'Recebidos'], ['ENTREGUE', 'Entregues']];
const transporte = (ida: Modalidade, volta: Modalidade): string => (ida === 'PETSHOP' ? 'A loja busca' : 'O tutor traz')
  + (volta === ida ? ' e ' : ', ') + (volta === 'PETSHOP' ? (ida === volta ? 'devolve' : 'a loja devolve') : (ida === volta ? 'retira' : 'o tutor retira'));

export function SeletorDia({ dia, mudarDia }: Omit<PropsAba, 'app'>) {
  const [entrada, setEntrada] = useState(dataBR(dia));
  const [aberto, abrir] = useState(false);
  const hoje = local().slice(0, 10);
  const [erro, setErro] = useState('');
  useEffect(() => { setEntrada(dataBR(dia)); }, [dia]);
  function escolher(valor: string) {
    try {
      const formato = valor.includes('/') ? valor.split('/').reverse().join('-') : valor;
      instante(formato + ' 12:00');
      setErro('');
      abrir(false);
      mudarDia(formato);
    } catch {
      setErro('Informe uma data válida como DD/MM/AAAA.');
    }
  }
  return <View style={{ gap: 7 }}>
    <View style={[estilo.linha, { flexWrap: 'nowrap', gap: 4 }]}>
      <Botao titulo="Dia anterior" soIcone icone="voltar" tipo="discreto" onPress={() => escolher(somarDias(dia, -1))} />
      <View style={{ flex: 1 }}>
        <Botao titulo={diaSemana(dia) + ', ' + dataBR(dia)} rotulo={'Escolher outra data. ' + diaSemana(dia) + ', ' + dataBR(dia)}
          tipo="leve" expandido={aberto} onPress={() => abrir(atual => !atual)} />
      </View>
      {dia !== hoje && <Botao titulo="Hoje" tipo="leve" onPress={() => escolher(hoje)} />}
      <Botao titulo="Dia seguinte" soIcone icone="avancar" tipo="discreto" onPress={() => escolher(somarDias(dia, 1))} />
    </View>
    {aberto && <View style={[estilo.linha, { alignItems: 'flex-end' }]}>
      <Campo rotulo="Data (DD/MM/AAAA)" value={entrada} onChangeText={setEntrada} keyboardType="number-pad" mascara={mascaraData} onSubmitEditing={() => escolher(entrada)} />
      <Botao titulo="Ir para data" tipo="leve" onPress={() => escolher(entrada)} />
    </View>}
    <Erro mensagem={erro} />
  </View>;
}

interface AcoesAlca {
  aoIniciar: (arraste: Arraste, toque: Toque) => void; aoMover: (toque: Toque) => void; aoSoltar: (toque: Toque) => void;
  cancelar: () => void; desabilitada: boolean; epoca: RefObject<number>;
}

function Alca({ rotulo, arraste, aoIniciar, aoMover, aoSoltar, cancelar, desabilitada, epoca, visual }:
  AcoesAlca & { rotulo: string; arraste: Arraste; visual: boolean }) {
  const atual = useRef({ arraste, aoIniciar, aoMover, aoSoltar, cancelar, desabilitada });
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  atual.current = { arraste, aoIniciar, aoMover, aoSoltar, cancelar, desabilitada };
  const responder = useMemo(() => {
    let ativado = false;
    let toque: Toque = { x: 0, y: 0 };
    let ultimo: Toque = toque;
    function limpar() {
      clearTimeout(espera.current);
      espera.current = undefined;
      const estavaAtivo = ativado;
      ativado = false;
      return estavaAtivo;
    }
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !atual.current.desabilitada,
      onPanResponderGrant: evento => {
        limpar();
        const { pageX: x, pageY: y } = evento.nativeEvent;
        toque = { x, y };
        ultimo = toque;
        const geracao = epoca.current;
        espera.current = setTimeout(() => {
          espera.current = undefined;
          if (atual.current.desabilitada || geracao !== epoca.current) return;
          ativado = true;
          atual.current.aoIniciar(atual.current.arraste, toque);
        }, 250);
      },
      onPanResponderStart: (_, gesto) => {
        if (gesto.numberActiveTouches > 1) {
          limpar();
          atual.current.cancelar();
        }
      },
      onPanResponderMove: (_, gesto) => {
        if (ativado) {
          ultimo = { x: gesto.moveX, y: gesto.moveY };
          atual.current.aoMover(ultimo);
        } else if (Math.hypot(gesto.dx, gesto.dy) > 8) limpar();
      },
      onPanResponderRelease: () => {
        if (limpar()) atual.current.aoSoltar(ultimo);
      },
      onPanResponderTerminationRequest: () => !ativado,
      onPanResponderTerminate: () => {
        if (limpar()) atual.current.cancelar();
      }
    });
  }, []);
  useEffect(() => () => clearTimeout(espera.current), []);
  return <View {...(visual ? {} : responder.panHandlers)} style={[estilo.botao, { flexDirection: 'row', gap: 6, paddingHorizontal: 8 }, Platform.OS === 'web' && ({ touchAction: 'none' } as ViewStyle)]}
    accessibilityLabel={rotulo} accessibilityHint="Pressione e segure para mover" accessible>
    <Icone nome="arrastar" tamanho={20} cor={cores.suave} />
    <Text style={{ color: cores.texto, fontFamily: fontes.forte, fontSize: 15 }}>Arrastar</Text>
  </View>;
}

function CartaoFlutuante({ arraste, posicao, elevacao, reduzido, children }: {
  arraste: OrigemMedida; posicao: Animated.ValueXY; elevacao: Animated.Value; reduzido: boolean; children: ReactNode;
}) {
  return <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[estilo.painel, {
      position: 'absolute', left: 0, top: 0, zIndex: 10, elevation: 10, width: arraste.caixa.width,
      minHeight: arraste.caixa.height, backgroundColor: arraste.tipo === 'bloco' ? cores.marcaClara : cores.cartao,
      borderColor: cores.marca, borderLeftWidth: arraste.tipo === 'bloco' ? 4 : 1, shadowColor: cores.texto, shadowOpacity: 0.24, shadowRadius: 10,
      shadowOffset: { width: 0, height: 5 },
      transform: [...posicao.getTranslateTransform(), { scale: reduzido ? 1 : elevacao }]
    }]}
  >{children}</Animated.View>;
}

export function CartaoAnimal({ item }: { item: Atendimento }) {
  const ambar = item.statusOperacional === 'AGUARDANDO';
  const verde = item.statusOperacional === 'ENTREGUE';
  return <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
    <RostoPet especie={item.animal.especie} tamanho={50} />
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={estilo.subtitulo}>{item.animal.nome}</Text>
      <Texto>{item.animal.cliente.nome}</Texto>
      <Texto suave>{item.servicos.map(servico => servico.nomeServicoSnapshot).join(', ')}</Texto>
      {item.ocorrencia && <Texto suave>Horário fixo{item.ocorrencia.excecao ? ', ajustado neste dia' : ''}</Texto>}
      <Text style={{
        alignSelf: 'flex-start', marginTop: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 9, overflow: 'hidden', fontSize: 14, fontFamily: fontes.forte,
        color: ambar ? cores.ambar : verde ? cores.verde : cores.azul,
        backgroundColor: ambar ? cores.ambarClaro : verde ? cores.verdeClaro : cores.azulClaro
      }}>{situacao(item)}</Text>
    </View>
    <Text style={estilo.valor}>{reais(item.valorFinal ?? item.valorPrevisto)}</Text>
  </View>;
}

export function Agenda({ app, dia, mudarDia }: PropsAba) {
  const dataAtual = local().slice(0, 10);
  const diasAdiante = Math.round((Date.parse(dia) - Date.parse(dataAtual)) / 86400000);
  const precisaSincronizar = diasAdiante >= 30 && diasAdiante <= 365;
  const [sincronizado, sincronizar] = useState<string | null>(null);
  const pronto = !precisaSincronizar || sincronizado === dia;
  const envioSync = useEnvio(app.requisitar);
  useEffect(() => {
    if (!precisaSincronizar || sincronizado === dia) return;
    void envioSync.executar(async enviar => {
      await enviar('/recorrencias/sincronizar', 'POST', { data: dia }, true);
      sincronizar(dia);
    });
  }, [dia, precisaSincronizar]);
  const recurso = useDados<Bloco[]>(app.requisitar, pronto ? '/agenda?data=' + dia : null, app.versao);
  const conflitos = useDados<Conflito[]>(app.requisitar, pronto ? '/recorrencias/conflitos?data=' + dia : null, app.versao);
  const envio = useEnvio(app.requisitar);
  const { emitir } = useFeedback();
  const [arraste, definirArraste] = useState<OrigemMedida | null>(null);
  const [hover, definirHover] = useState<Resultado | null>(null);
  const [erroArraste, definirErro] = useState('');
  const [salvando, definirSalvando] = useState(false);
  const [movimento, definirMovimento] = useState<Movimento | null>(null);
  const [reduzido, definirReduzido] = useState(false);
  const atual = useRef<Origem | null>(null);
  const destaqueAtual = useRef<Resultado | null>(null);
  const lista = useRef<ComponentRef<typeof ScrollView>>(null);
  const janela = useRef<ComponentRef<typeof View>>(null);
  const medida = useRef({ x: 0, y: 0, largura: 0, altura: 0, conteudo: 0 });
  const posicao = useRef(0);
  const posicoes = useRef<Record<string, LayoutRectangle | undefined>>({});
  const dedo = useRef<Toque | null>(null);
  const flutuante = useRef(new Animated.ValueXY()).current;
  const elevacao = useRef(new Animated.Value(1)).current;
  const acomodacao = useRef(new Animated.Value(0)).current;
  const epoca = useRef(0);
  const blocos = useMemo(() => {
    if (!pronto || !recurso.dados) return null;
    if (movimento?.dia !== dia) return recurso.dados;
    const { item, destino } = movimento;
    return recurso.dados.map(bloco => {
      if (bloco.id === destino) {
        const atendimentos = bloco.atendimentos.filter(atendimento => atendimento.id !== item.id);
        return { ...bloco, atendimentos: [...atendimentos, item] };
      }
      if (!bloco.atendimentos.some(atendimento => atendimento.id === item.id)) return bloco;
      return { ...bloco, atendimentos: bloco.atendimentos.filter(atendimento => atendimento.id !== item.id) };
    });
  }, [pronto, recurso.dados, movimento, dia]);
  const alvos = useMemo(() => blocos ? datasDosAlvos(blocos, dia) : [], [blocos, dia]);

  function destinoEm(ponto: Toque, origem: Origem): Resultado {
    const { x, y, largura, altura } = medida.current;
    const px = ponto.x - x;
    const py = ponto.y - y + posicao.current;
    if (px < 0 || px >= largura || ponto.y < y || ponto.y >= y + altura) return {};
    const alvo = alvos.find(({ id }) => {
      const caixa = posicoes.current[id];
      return caixa && px >= caixa.x && px < caixa.x + caixa.width && py >= caixa.y && py < caixa.y + caixa.height;
    });
    const caixa = alvo && posicoes.current[alvo.id];
    if (!alvo || !caixa || !blocos) return {};
    const margem = Math.min(18, caixa.height * 0.15);
    const centro = px >= caixa.x + margem && px < caixa.x + caixa.width - margem
      && py >= caixa.y + margem && py < caixa.y + caixa.height - margem;
    const chave = alvo.id + (centro ? '-centro' : '-borda');
    if (!origem.intencoes.has(chave)) {
      origem.intencoes.set(chave, intencao(origem, alvo, blocos, dia, centro));
    }
    return { alvo, caixa, ...origem.intencoes.get(chave) };
  }

  function destacar(resultado: Resultado) {
    const anterior = destaqueAtual.current;
    if (anterior?.alvo?.id === resultado.alvo?.id && anterior?.texto === resultado.texto) return;
    destaqueAtual.current = resultado;
    definirHover(resultado);
  }

  function mover(ponto: Toque) {
    const origem = atual.current;
    if (!origem || origem.solto) return;
    dedo.current = ponto;
    if (!origem.caixa || !origem.pega) return;
    const { x, y } = medida.current;
    flutuante.setValue({ x: ponto.x - x - origem.pega.x, y: ponto.y - y - origem.pega.y });
    destacar(destinoEm(ponto, origem));
  }

  function iniciar(info: Arraste, ponto: Toque) {
    if (atual.current || salvando || envio.ocupado) return;
    const caixaPai = posicoes.current[info.pai ?? info.id];
    const caixaItem = posicoes.current[info.id];
    const interno = info.pai ? posicoes.current[info.pai + '-interno'] : null;
    if (!caixaPai || !caixaItem || (info.pai && !interno)) return;
    const origem: Origem = { ...info, intencoes: new Map() };
    atual.current = origem;
    dedo.current = ponto;
    definirErro('');
    janela.current?.measure((_, __, largura, altura, x, y) => {
      if (atual.current !== origem || origem.solto) return;
      medida.current = { ...medida.current, x, y, largura, altura };
      const caixa = {
        ...caixaItem,
        x: interno ? caixaPai.x + interno.x + caixaItem.x : caixaItem.x,
        y: interno ? caixaPai.y + interno.y + caixaItem.y : caixaItem.y
      };
      origem.caixa = caixa;
      origem.pega = { x: ponto.x - x - caixa.x, y: ponto.y - y - caixa.y + posicao.current };
      elevacao.setValue(1);
      mover(dedo.current ?? ponto);
      definirArraste({ ...origem, caixa });
      if (!reduzido) Animated.timing(elevacao, { toValue: 1.03, duration: 140, useNativeDriver: true }).start();
    });
  }

  function limpar() {
    atual.current = null;
    dedo.current = null;
    destaqueAtual.current = null;
    definirArraste(null);
    definirHover(null);
  }

  function encaixar(origem: Origem, caixa: LayoutRectangle, concluir?: () => void) {
    origem.solto = true;
    dedo.current = null;
    Animated.parallel([
      Animated.timing(flutuante, {
        toValue: { x: caixa.x, y: caixa.y - posicao.current }, duration: reduzido ? 0 : 160, useNativeDriver: true
      }),
      Animated.timing(elevacao, { toValue: 1, duration: reduzido ? 0 : 160, useNativeDriver: true })
    ]).start(({ finished }) => {
      if (!finished || atual.current !== origem) return;
      limpar();
      concluir?.();
    });
  }

  function cancelar() {
    const origem = atual.current;
    if (!origem?.caixa) return limpar();
    if (origem.solto) return;
    encaixar(origem, origem.caixa);
  }

  useEffect(() => {
    let montado = true;
    AccessibilityInfo.isReduceMotionEnabled().then(ativo => { if (montado) definirReduzido(ativo); });
    const preferencia = AccessibilityInfo.addEventListener('reduceMotionChanged', definirReduzido);
    const foco = AppState.addEventListener('change', estado => {
      if (estado !== 'active') {
        epoca.current++;
        limpar();
        flutuante.stopAnimation();
      }
    });
    return () => {
      montado = false;
      preferencia.remove();
      foco.remove();
      atual.current = null;
      flutuante.stopAnimation();
      elevacao.stopAnimation();
    };
  }, [flutuante, elevacao]);

  useEffect(() => {
    limpar();
    flutuante.stopAnimation();
  }, [dia, blocos, flutuante]);

  useEffect(() => {
    if (!arraste) return;
    const timer = setInterval(() => {
      if (dedo.current === null) return;
      const { y, altura, conteudo } = medida.current;
      const distancia = dedo.current.y - y;
      const borda = Math.min(64, altura / 3);
      const delta = distancia < borda ? -Math.min(14, (borda - distancia) / 4)
        : distancia > altura - borda ? Math.min(14, (distancia - altura + borda) / 4) : 0;
      const offset = Math.max(0, Math.min(conteudo - altura, posicao.current + delta));
      if (offset === posicao.current) return;
      lista.current?.scrollTo({ y: offset, animated: false });
      posicao.current = offset;
      destacar(destinoEm(dedo.current, arraste));
    }, 20);
    return () => clearInterval(timer);
  }, [arraste, alvos, dia]);

  const destino = hover?.alvo?.id;
  useEffect(() => {
    acomodacao.setValue(0);
    const animacao = Animated.timing(acomodacao, { toValue: 1, duration: reduzido ? 0 : 150, useNativeDriver: true });
    animacao.start();
    return () => animacao.stop();
  }, [destino, hover?.acao, acomodacao, reduzido]);

  function soltar(ponto: Toque) {
    const origem = atual.current;
    if (origem?.solto) return;
    if (!origem?.caixa) return limpar();
    const resultado = destinoEm(ponto, origem);
    if (!resultado.acao) {
      definirErro(resultado.texto ?? '');
      return cancelar();
    }
    const { caixa, alvo, acao, esperados = [], adjacentes } = resultado;
    if (!caixa || !alvo) return cancelar();
    encaixar(origem, caixa, () => {
      if (!alvo.bloco) {
        const inicioLivre = local(alvo.inicio);
        if (origem.tipo === 'bloco') {
          app.abrir('bloco', 'Mover bloco', { bloco: origem.bloco, dia, arrasteInicio: inicioLivre });
        } else {
          app.abrir('atendimento', 'Mover atendimento', { item: origem.item, dia, inicioLivre, somenteMover: true });
        }
        return;
      }
      emitir('encaixe');
      definirSalvando(true);
      const { bloco } = alvo;
      const { item } = origem;
      if (item) definirMovimento({ dia, item, destino: bloco.id });
      void envio.executar(async enviar => {
        try {
          if (acao === 'troca') {
            await enviar('/agenda/blocos/troca', 'POST', {
              dia, adjacentes,
              blocos: esperados.map(({ id, inicio, fim, atendimentos }) => ({
                id, inicio, fim, atendimentos: atendimentos.map(({ id, statusOperacional }) => ({ id, statusOperacional }))
              }))
            });
          } else if (item) {
            await enviar('/atendimentos/' + item.id, 'PATCH', {
              blocoHorarioId: bloco.id, revisaoEsperada: item.updatedAt
            });
          }
          emitir('sucesso');
        } catch (erro) {
          emitir('erro');
          throw erro;
        } finally {
          try { await recurso.conciliar(); } finally {
            definirMovimento(null);
            definirSalvando(false);
          }
        }
      });
    });
  }

  function excluir(rota: string, titulo: string) {
    Alert.alert(titulo, 'Confirma a remoção?', [
      { text: 'Voltar', style: 'cancel' },
      { text: 'Remover', style: 'destructive', onPress: () => envio.executar(async enviar => {
        await enviar(rota, 'DELETE');
        app.atualizar();
      }) }
    ]);
  }

  const alca: AcoesAlca = { aoIniciar: iniciar, aoMover: mover, aoSoltar: soltar, cancelar, epoca, desabilitada: envio.ocupado || salvando };
  function conteudoAnimal(item: Atendimento, bloco: { id: number } & Partial<Bloco>, visual: boolean) {
    return <>
      <CartaoAnimal item={item} />
      {item.statusOperacional !== 'ENTREGUE' && <View style={[estilo.linha, { gap: 0, marginLeft: -8 }]}>
        <Alca rotulo="Arrastar animal" arraste={{ tipo: 'animal', id: 'animal-' + item.id, pai: 'bloco-' + bloco.id, item }}
          visual={visual} {...alca} />
        <Botao titulo="Editar" rotulo={'Editar ou mover ' + item.animal.nome} tipo="discreto" onPress={visual ? undefined : () =>
          app.abrir('atendimento', 'Editar atendimento', { dia, item, bloco: bloco as Bloco })} />
        {item.statusOperacional === 'AGUARDANDO' && <Botao titulo="Remover" rotulo={'Remover ' + item.animal.nome} tipo="perigo" disabled={envio.ocupado}
          onPress={visual ? undefined : () => excluir('/atendimentos/' + item.id, 'Remover atendimento de ' + item.animal.nome)} />}
      </View>}
    </>;
  }

  function conteudoBloco(bloco: Bloco, visual: boolean) {
    const id = 'bloco-' + bloco.id;
    const protegido = bloco.atendimentos.some(item => item.statusOperacional === 'ENTREGUE');
    return <>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <Text accessibilityRole="header" style={estilo.horario}>{faixaHoraria(bloco.inicio, bloco.fim, dia)}</Text>
        <Texto suave>{contar(bloco.atendimentos.length, 'animal', 'animais')}</Texto>
      </View>
      <View style={[estilo.linha, { gap: 0, marginLeft: -8 }]}>
        {!protegido && <>
          <Alca rotulo="Arrastar bloco" arraste={{ tipo: 'bloco', id, bloco }} visual={visual} {...alca} />
          <Botao titulo="Editar" rotulo="Editar bloco" tipo="discreto" onPress={visual ? undefined : () => app.abrir('bloco', 'Editar bloco', { dia, bloco })} />
        </>}
        <Botao titulo="Adicionar animal" tipo="discreto" onPress={visual ? undefined : () =>
          app.abrir('atendimento', 'Adicionar animal', { dia, bloco })} />
        {!bloco.atendimentos.length && <Botao titulo="Excluir bloco vazio" tipo="perigo" disabled={envio.ocupado}
          onPress={visual ? undefined : () => excluir('/agenda/blocos/' + bloco.id, 'Excluir bloco vazio')} />}
      </View>
      {bloco.atendimentos.map(item => {
        const idAnimal = 'animal-' + item.id;
        const oculto = !visual && arraste?.id === idAnimal;
        return <View key={item.id} onLayout={visual ? undefined : evento => { posicoes.current[idAnimal] = evento.nativeEvent.layout; }}
          style={[{ borderTopWidth: 1, borderColor: cores.borda, paddingTop: 12, gap: 6 }, oculto && { opacity: 0 }]}
          accessibilityElementsHidden={oculto} importantForAccessibility={oculto ? 'no-hide-descendants' : 'auto'}>
          {conteudoAnimal(item, bloco, visual)}
        </View>;
      })}
    </>;
  }

  return <View ref={janela} collapsable={false} style={{ flex: 1 }}>
    <ScrollView ref={lista} scrollEnabled={!arraste} scrollEventThrottle={16}
      onScroll={evento => {
        posicao.current = evento.nativeEvent.contentOffset.y;
        if (dedo.current && atual.current?.caixa) destacar(destinoEm(dedo.current, atual.current));
      }}
      onContentSizeChange={(_, conteudo) => { medida.current.conteudo = conteudo; }}
      keyboardShouldPersistTaps="handled">
      <View style={estilo.pagina}>
        <SeletorDia dia={dia} mudarDia={mudarDia} />
        <View style={estilo.linha}>
          <Botao titulo="Atendimento" rotulo="Novo atendimento" icone="mais" onPress={() => app.abrir('atendimento', 'Inclusão rápida', { dia })} />
          <Botao titulo="Bloco" rotulo="Novo bloco" icone="mais" tipo="leve" onPress={() => app.abrir('bloco', 'Novo bloco', { dia })} />
          <Botao titulo="Horários fixos" soIcone icone="repetir" tipo="leve" onPress={() => app.abrir('recorrencias', 'Horários fixos')} />
        </View>
        {diasAdiante > 365 && <Texto suave>Os horários fixos podem ser gerados até 365 dias à frente.</Texto>}
        {!pronto && <>
          <Texto suave>{envioSync.ocupado ? 'Sincronizando horários fixos…' : 'Sincronize os horários fixos para abrir esta data.'}</Texto>
          <Erro mensagem={envioSync.erro} />
          <Botao titulo="Sincronizar horários fixos" disabled={envioSync.ocupado} onPress={() => envioSync.executar(async enviar => {
            await enviar('/recorrencias/sincronizar', 'POST', { data: dia }, true);
            sincronizar(dia);
          })} />
        </>}
        {conflitos.dados?.map(item => <View key={item.recorrenciaId} style={estilo.painel}>
          <Texto>{item.recorrencia.animal.nome} · {item.motivo}</Texto>
          <Botao titulo="Resolver horário fixo" tipo="leve" onPress={() => app.abrir('serie', 'Horário fixo', { id: item.recorrenciaId })} />
        </View>)}
        {conflitos.erro && <View style={estilo.painel}>
          <Texto suave>Não foi possível conferir os conflitos de horários fixos.</Texto>
          <Botao titulo="Recarregar conflitos" tipo="leve" onPress={conflitos.recarregar} />
        </View>}
        <Erro mensagem={envio.erro || erroArraste} />
        {salvando && <Texto suave>Salvando agenda…</Texto>}
        <Estado recurso={recurso}>
          {alvos.map(alvo => {
            const { bloco } = alvo;
            const selecionado = destino === alvo.id && Boolean(hover?.texto);
            const valido = selecionado && Boolean(hover?.acao);
            const desce = Boolean(hover?.caixa && arraste && hover.caixa.y > arraste.caixa.y);
            const novoHorario = bloco && hover?.horarios?.[bloco.id];
            const oculto = arraste?.id === alvo.id;
            return <Animated.View key={alvo.id} onLayout={evento => { posicoes.current[alvo.id] = evento.nativeEvent.layout; }}
              style={[estilo.painel, {
                backgroundColor: selecionado ? valido ? cores.marcaClara : cores.ambarClaro : bloco ? cores.cartao : 'transparent',
                borderColor: novoHorario || valido ? cores.marca : selecionado ? cores.ambar : bloco ? cores.borda : cores.campoBorda,
                borderLeftColor: bloco ? cores.marca : cores.campoBorda, ...(!bloco && { paddingVertical: 0 }),
                borderStyle: bloco && !oculto ? 'solid' : 'dashed',
                borderLeftWidth: bloco ? 5 : 1,
                transform: valido && arraste && !reduzido ? [{ translateY: acomodacao.interpolate({
                  inputRange: [0, 1], outputRange: [0, desce ? 5 : -5]
                }) }] : []
              }]}>
              <View onLayout={evento => { posicoes.current[alvo.id + '-interno'] = evento.nativeEvent.layout; }}
                style={{ gap: 8, opacity: oculto ? 0 : 1 }} accessibilityElementsHidden={oculto}
                importantForAccessibility={oculto ? 'no-hide-descendants' : 'auto'}>
              {bloco ? conteudoBloco(bloco, false) : <>
                <Pressable accessibilityRole="button" accessibilityLabel={'Agendar em horário livre, ' + faixaHoraria(alvo.inicio, alvo.fim, dia)}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, gap: 8 }}
                  onPress={() => app.abrir('atendimento', 'Novo atendimento', { dia, inicioLivre: local(alvo.inicio) })}>
                  <Texto suave>{faixaHoraria(alvo.inicio, alvo.fim, dia)}, livre</Texto>
                  <Text style={{ color: cores.marcaPressionada, fontFamily: fontes.forte, fontSize: 16 }}>Agendar</Text>
                </Pressable>
              </>}
              </View>
            </Animated.View>;
          })}
        </Estado>
      </View>
    </ScrollView>
    {arraste && <CartaoFlutuante arraste={arraste} posicao={flutuante} elevacao={elevacao} reduzido={reduzido}>
      {arraste.tipo === 'bloco' ? conteudoBloco(arraste.bloco, true) : conteudoAnimal(arraste.item, { id: arraste.item.blocoHorarioId }, true)}
    </CartaoFlutuante>}
    {arraste && hover?.texto && <View pointerEvents="none" style={{
      position: 'absolute', left: 16, right: 16, bottom: 12, zIndex: 12, elevation: 12,
      backgroundColor: hover.acao ? cores.marcaPressionada : cores.ambarClaro,
      padding: 12, gap: 4, borderRadius: 12
    }}>
      <Text accessibilityLiveRegion="polite" style={{ fontWeight: '700', color: hover.acao ? cores.cartao : cores.ambar }}>
        {hover.texto}
      </Text>
      {hover.esperados?.map(bloco => {
        const novo = hover.horarios?.[bloco.id];
        return novo && <Text key={bloco.id} style={{ color: cores.cartao, fontVariant: ['tabular-nums'] }}>
          {local(bloco.inicio).slice(11)} → {local(novo.inicio).slice(11)}–{local(novo.fim).slice(11)}
        </Text>;
      })}
    </View>}
  </View>;
}

export function Operacional({ app, dia, mudarDia, somenteDia }: PropsAba & { somenteDia?: boolean }) {
  const recurso = useDados<AtendimentoOperacional[]>(app.requisitar, '/operacional?data=' + dia, app.versao);
  const envio = useEnvio(app.requisitar);
  const [filtro, mudarFiltro] = useState<Status | null>(null);
  const itens = recurso.dados ?? [];
  const hoje = local().slice(0, 10);
  const sobCustodia = itens.filter(item => item.statusOperacional === 'RECEBIDO').length;
  const visiveis = itens.filter(item => !filtro || item.statusOperacional === filtro);
  return <ScrollView contentContainerStyle={estilo.pagina} keyboardShouldPersistTaps="handled">
    {!somenteDia && <SeletorDia dia={dia} mudarDia={mudarDia} />}
    <View style={estilo.linha}>
      <Botao titulo="Incluir" rotulo="Incluir pet agora" icone="mais" onPress={() => app.abrir('atendimento', 'Inclusão rápida', { dia })} />
      {!somenteDia && dia === hoje && (app.rotaEmAndamento ? <Botao titulo="Voltar à rota" onPress={app.abrirMapa} /> : <>
        <Botao titulo="Buscar" rotulo="Buscar pets, rota de retirada" tipo="leve"
          onPress={() => app.abrir('planejarRota', 'Rota de retirada', { tipo: 'retirada' })} />
        <Botao titulo="Devolver" rotulo="Devolver pets, rota de entrega" tipo="leve"
          onPress={() => app.abrir('planejarRota', 'Rota de entrega', { tipo: 'entrega' })} />
      </>)}
    </View>
    <View style={[estilo.linha, { flexWrap: 'nowrap', gap: 4 }]}>
      {([[null, 'Todos'], ...estados] as [Status | null, string][]).map(([id, titulo]) => {
        const total = itens.filter(item => !id || item.statusOperacional === id).length;
        return <Botao key={titulo} compacto numero={total} titulo={titulo} rotulo={titulo + ', ' + contar(total, 'animal', 'animais')}
          selecionado={filtro === id} tipo="leve" onPress={() => mudarFiltro(id)} />;
      })}
    </View>
    {sobCustodia > 0 && <Texto>{contar(sobCustodia, 'animal', 'animais')} sob responsabilidade do petshop</Texto>}
    <Erro mensagem={envio.erro} />
    <Estado recurso={recurso} vazio={!visiveis.length && 'Nenhum animal nesta seleção.'}>
      {visiveis.map(item => {
        const aguardando = item.statusOperacional === 'AGUARDANDO';
        const recebido = item.statusOperacional === 'RECEBIDO';
        const recebidoEm = item.recebidoEm ?? '';
        const anterior = recebido && recebidoEm && local(recebidoEm).slice(0, 10) < dia;
        return <View key={item.id} style={estilo.painel}>
          <CartaoAnimal item={item} />
          {anterior && <Texto>Recebido em dia anterior · {dataHora(recebidoEm)}</Texto>}
          <Texto suave>{faixaHoraria(item.bloco.inicio, item.bloco.fim, dia)}. {transporte(item.modalidadeRetirada, item.modalidadeDevolucao)}</Texto>
          {((aguardando && item.modalidadeRetirada === 'PETSHOP') || (recebido && item.modalidadeDevolucao === 'PETSHOP')) &&
            <View style={{ flexDirection: 'row', gap: 6 }}><Icone nome="local" tamanho={20} cor={cores.suave} />
              <View style={{ flex: 1 }}><Texto>{item.animal.cliente.endereco}</Texto></View></View>}
          {item.observacoes && <Texto suave>{item.observacoes}</Texto>}
          {aguardando && <Botao titulo={item.modalidadeRetirada === 'PETSHOP' ? 'Confirmar retirada' : 'Confirmar recebimento'}
            disabled={envio.ocupado} onPress={() => envio.executar(async enviar => {
              await enviar('/atendimentos/' + item.id + '/status', 'PATCH', { status: 'RECEBIDO' });
              app.atualizar();
            })} />}
          {recebido && <>
            <Botao titulo={item.modalidadeDevolucao === 'PETSHOP' ? 'Confirmar devolução' : 'Confirmar entrega'}
              onPress={() => app.abrir('entrega', 'Finalizar atendimento', { item })} />
            <Botao titulo="Incluir outro animal" tipo="discreto" onPress={() => app.abrir('atendimento', 'Inclusão rápida', {
              dia, clienteInicial: item.animal.cliente, bloco: item.bloco
            })} />
          </>}
        </View>;
      })}
    </Estado>
    {!somenteDia && dia <= hoje && <View style={estilo.linha}>
      <Botao titulo="Transportes do dia" tipo="leve" onPress={() => app.abrir('transportesDia', 'Transportes do dia', { dia })} />
      <Botao titulo={dia === hoje ? 'Fechar o dia' : 'Fechamento retroativo'} tipo="leve"
        onPress={() => app.abrir('fechar', 'Fechamento diário', { dia })} />
    </View>}
  </ScrollView>;
}

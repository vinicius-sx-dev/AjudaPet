import { useFeedback } from './feedback';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Animated, AppState, PanResponder, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Botao, Campo, Erro, Estado, Texto, cores, estilo, useDados, useEnvio } from './ui';
import formatos from './formatos.cjs';
import alvosAgenda from './alvosAgenda.cjs';

const { datasDosAlvos, intencao } = alvosAgenda;

const { local, instante, dataBR, dataHora, reais, situacao } = formatos;
const estados = [['AGUARDANDO', 'Aguardando'], ['RECEBIDO', 'Recebidos'], ['ENTREGUE', 'Entregues']];
const transporte = valor => valor === 'PETSHOP' ? 'Petshop' : 'Proprietário';

export function SeletorDia({ dia, mudarDia }) {
  const [entrada, setEntrada] = useState(dia);
  const [erro, setErro] = useState('');
  useEffect(() => { setEntrada(dia); }, [dia]);
  function escolher(valor) {
    try {
      const formato = valor.includes('/') ? valor.split('/').reverse().join('-') : valor;
      instante(formato + ' 12:00');
      setErro('');
      mudarDia(formato);
    } catch {
      setErro('Informe uma data válida como DD/MM/AAAA ou AAAA-MM-DD.');
    }
  }
  function mover(delta) {
    const data = new Date(dia + 'T12:00:00Z');
    data.setUTCDate(data.getUTCDate() + delta);
    escolher(data.toISOString().slice(0, 10));
  }
  return <View style={{ gap: 7 }}>
    <View style={estilo.linha}>
      <Botao titulo="Dia anterior" tipo="leve" onPress={() => mover(-1)} />
      <Text style={estilo.subtitulo}>{dataBR(dia)}</Text>
      <Botao titulo="Dia seguinte" tipo="leve" onPress={() => mover(1)} />
      <Botao titulo="Hoje" tipo="leve" onPress={() => escolher(local().slice(0, 10))} />
    </View>
    <View style={[estilo.linha, { alignItems: 'flex-end' }]}>
      <Campo rotulo="Escolher data" value={entrada} onChangeText={setEntrada} onSubmitEditing={() => escolher(entrada)} />
      <Botao titulo="Ir para data" tipo="leve" onPress={() => escolher(entrada)} />
    </View>
    <Erro mensagem={erro} />
  </View>;
}

function Alca({ rotulo, arraste, aoIniciar, aoMover, aoSoltar, cancelar, desabilitada, epoca, visual }) {
  const atual = useRef({});
  const espera = useRef(null);
  atual.current = { arraste, aoIniciar, aoMover, aoSoltar, cancelar, desabilitada };
  const responder = useMemo(() => {
    let ativado = false;
    let toque;
    let ultimo;
    function limpar() {
      clearTimeout(espera.current);
      espera.current = null;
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
          espera.current = null;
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
  return <View {...(visual ? {} : responder.panHandlers)} style={[estilo.botao, { backgroundColor: cores.marcaClara }, Platform.OS === 'web' && { touchAction: 'none' }]}
    accessibilityLabel={rotulo} accessibilityHint="Pressione e segure para mover" accessible>
    <Text style={{ color: cores.marcaPressionada, fontWeight: '700' }}>↕ {rotulo}</Text>
  </View>;
}

function CartaoFlutuante({ arraste, posicao, elevacao, reduzido, children }) {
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

export function CartaoAnimal({ item }) {
  const ambar = item.statusOperacional === 'AGUARDANDO';
  const verde = item.statusOperacional === 'ENTREGUE';
  return <>
    <Text style={estilo.subtitulo}>{item.animal.nome}</Text>
    {item.ocorrencia && <Texto suave>Fixo{item.ocorrencia.excecao ? ' · ajustado' : ''}</Texto>}
    <Texto>{item.animal.cliente.nome} · {item.servicos.map(servico => servico.nomeServicoSnapshot).join(', ')}</Texto>
    <Text style={estilo.valor}>{reais(item.valorFinal ?? item.valorPrevisto)}</Text>
    <Text style={{
      alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8,
      color: ambar ? cores.ambar : verde ? cores.verde : cores.azul,
      backgroundColor: ambar ? cores.ambarClaro : verde ? cores.verdeClaro : cores.azulClaro
    }}>{situacao(item)}</Text>
  </>;
}

export function Agenda({ app, dia, mudarDia }) {
  const dataAtual = local().slice(0, 10);
  const diasAdiante = Math.round((Date.parse(dia) - Date.parse(dataAtual)) / 86400000);
  const precisaSincronizar = diasAdiante >= 30 && diasAdiante <= 365;
  const [sincronizado, sincronizar] = useState(null);
  const pronto = !precisaSincronizar || sincronizado === dia;
  const envioSync = useEnvio(app.requisitar);
  useEffect(() => {
    if (!precisaSincronizar || sincronizado === dia) return;
    void envioSync.executar(async enviar => {
      await enviar('/recorrencias/sincronizar', 'POST', { data: dia }, true);
      sincronizar(dia);
    });
  }, [dia, precisaSincronizar]);
  const recurso = useDados(app.requisitar, pronto ? '/agenda?data=' + dia : null, app.versao);
  const conflitos = useDados(app.requisitar, pronto ? '/recorrencias/conflitos?data=' + dia : null, app.versao);
  const envio = useEnvio(app.requisitar);
  const { emitir } = useFeedback();
  const [arraste, definirArraste] = useState(null);
  const [hover, definirHover] = useState(null);
  const [erroArraste, definirErro] = useState('');
  const [salvando, definirSalvando] = useState(false);
  const [movimento, definirMovimento] = useState(null);
  const [reduzido, definirReduzido] = useState(false);
  const atual = useRef(null);
  const destaqueAtual = useRef(null);
  const lista = useRef(null);
  const janela = useRef(null);
  const medida = useRef({ x: 0, y: 0, largura: 0, altura: 0, conteudo: 0 });
  const posicao = useRef(0);
  const posicoes = useRef({});
  const dedo = useRef(null);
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

  function destinoEm(ponto, origem) {
    const { x, y, largura, altura } = medida.current;
    const px = ponto.x - x;
    const py = ponto.y - y + posicao.current;
    if (px < 0 || px >= largura || ponto.y < y || ponto.y >= y + altura) return {};
    const alvo = alvos.find(({ id }) => {
      const caixa = posicoes.current[id];
      return caixa && px >= caixa.x && px < caixa.x + caixa.width && py >= caixa.y && py < caixa.y + caixa.height;
    });
    if (!alvo) return {};
    const caixa = posicoes.current[alvo.id];
    const margem = Math.min(18, caixa.height * 0.15);
    const centro = px >= caixa.x + margem && px < caixa.x + caixa.width - margem
      && py >= caixa.y + margem && py < caixa.y + caixa.height - margem;
    const chave = alvo.id + (centro ? '-centro' : '-borda');
    if (!origem.intencoes.has(chave)) {
      origem.intencoes.set(chave, intencao(origem, alvo, blocos, dia, centro));
    }
    return { alvo, caixa, ...origem.intencoes.get(chave) };
  }

  function destacar(resultado) {
    const anterior = destaqueAtual.current;
    if (anterior?.alvo?.id === resultado.alvo?.id && anterior?.texto === resultado.texto) return;
    destaqueAtual.current = resultado;
    definirHover(resultado);
  }

  function mover(ponto) {
    const origem = atual.current;
    if (!origem || origem.solto) return;
    dedo.current = ponto;
    if (!origem.caixa) return;
    const { x, y } = medida.current;
    flutuante.setValue({ x: ponto.x - x - origem.pega.x, y: ponto.y - y - origem.pega.y });
    destacar(destinoEm(ponto, origem));
  }

  function iniciar(info, ponto) {
    if (atual.current || salvando || envio.ocupado) return;
    const caixaPai = posicoes.current[info.pai ?? info.id];
    const caixaItem = posicoes.current[info.id];
    const interno = info.pai ? posicoes.current[info.pai + '-interno'] : null;
    if (!caixaPai || !caixaItem || (info.pai && !interno)) return;
    const origem = { ...info, intencoes: new Map() };
    atual.current = origem;
    dedo.current = ponto;
    definirErro('');
    janela.current?.measure((_, __, largura, altura, x, y) => {
      if (atual.current !== origem || origem.solto) return;
      medida.current = { ...medida.current, x, y, largura, altura };
      const caixa = {
        ...caixaItem,
        x: info.pai ? caixaPai.x + interno.x + caixaItem.x : caixaItem.x,
        y: info.pai ? caixaPai.y + interno.y + caixaItem.y : caixaItem.y
      };
      origem.caixa = caixa;
      origem.pega = { x: ponto.x - x - caixa.x, y: ponto.y - y - caixa.y + posicao.current };
      elevacao.setValue(1);
      mover(dedo.current);
      definirArraste(origem);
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

  function encaixar(origem, caixa, concluir) {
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

  function soltar(ponto) {
    const origem = atual.current;
    if (origem?.solto) return;
    if (!origem?.caixa) return limpar();
    const resultado = destinoEm(ponto, origem);
    if (!resultado.acao) {
      definirErro(resultado.texto ?? '');
      return cancelar();
    }
    const { caixa, alvo, acao, esperados, adjacentes } = resultado;
    encaixar(origem, caixa, () => {
      if (acao === 'livre') {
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
      if (acao !== 'troca') definirMovimento({ dia, item: origem.item, destino: alvo.bloco.id });
      void envio.executar(async enviar => {
        try {
          if (acao === 'troca') {
            await enviar('/agenda/blocos/troca', 'POST', {
              dia, adjacentes,
              blocos: esperados.map(({ id, inicio, fim, atendimentos }) => ({
                id, inicio, fim, atendimentos: atendimentos.map(({ id, statusOperacional }) => ({ id, statusOperacional }))
              }))
            });
          } else {
            await enviar('/atendimentos/' + origem.item.id, 'PATCH', {
              blocoHorarioId: alvo.bloco.id, revisaoEsperada: origem.item.updatedAt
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

  function excluir(rota, titulo) {
    Alert.alert(titulo, 'Confirma a remoção?', [
      { text: 'Voltar', style: 'cancel' },
      { text: 'Remover', style: 'destructive', onPress: () => envio.executar(async enviar => {
        await enviar(rota, 'DELETE');
        app.atualizar();
      }) }
    ]);
  }

  const alca = { aoIniciar: iniciar, aoMover: mover, aoSoltar: soltar, cancelar, epoca, desabilitada: envio.ocupado || salvando };
  function conteudoAnimal(item, bloco, visual) {
    return <>
      <CartaoAnimal item={item} />
      {item.statusOperacional !== 'ENTREGUE' && <View style={estilo.linha}>
        <Alca rotulo="Arrastar animal" arraste={{ tipo: 'animal', id: 'animal-' + item.id, pai: 'bloco-' + bloco.id, item }}
          visual={visual} {...alca} />
        <Botao titulo="Editar ou mover" tipo="leve" onPress={visual ? undefined : () =>
          app.abrir('atendimento', 'Editar atendimento', { dia, item, bloco })} />
        {item.statusOperacional === 'AGUARDANDO' && <Botao titulo="Remover" tipo="perigo" disabled={envio.ocupado}
          onPress={visual ? undefined : () => excluir('/atendimentos/' + item.id, 'Remover atendimento de ' + item.animal.nome)} />}
      </View>}
    </>;
  }

  function conteudoBloco(bloco, visual) {
    const id = 'bloco-' + bloco.id;
    const protegido = bloco.atendimentos.some(item => item.statusOperacional === 'ENTREGUE');
    return <>
      <Text style={estilo.horario}>{dataHora(bloco.inicio)} – {dataHora(bloco.fim)}</Text>
      <Texto suave>{bloco.atendimentos.length} {bloco.atendimentos.length === 1 ? 'animal' : 'animais'} · Horário planejado de serviço</Texto>
      <View style={estilo.linha}>
        {!protegido && <>
          <Alca rotulo="Arrastar bloco" arraste={{ tipo: 'bloco', id, bloco }} visual={visual} {...alca} />
          <Botao titulo="Editar bloco" tipo="leve" onPress={visual ? undefined : () => app.abrir('bloco', 'Editar bloco', { dia, bloco })} />
        </>}
        <Botao titulo="Adicionar animal" tipo="leve" onPress={visual ? undefined : () =>
          app.abrir('atendimento', 'Adicionar animal', { dia, bloco })} />
        {!bloco.atendimentos.length && <Botao titulo="Excluir bloco vazio" tipo="perigo" disabled={envio.ocupado}
          onPress={visual ? undefined : () => excluir('/agenda/blocos/' + bloco.id, 'Excluir bloco vazio')} />}
      </View>
      {bloco.atendimentos.map(item => {
        const idAnimal = 'animal-' + item.id;
        const oculto = !visual && arraste?.id === idAnimal;
        return <View key={item.id} onLayout={visual ? undefined : evento => { posicoes.current[idAnimal] = evento.nativeEvent.layout; }}
          style={[estilo.painel, oculto && { opacity: 0 }]}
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
          <Botao titulo="Novo bloco" tipo="leve" onPress={() => app.abrir('bloco', 'Novo bloco', { dia })} />
          <Botao titulo="+ Atendimento" onPress={() => app.abrir('atendimento', 'Inclusão rápida', { dia })} />
          <Botao titulo="Horários fixos" tipo="leve" onPress={() => app.abrir('recorrencias', 'Horários fixos')} />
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
            const valido = selecionado && Boolean(hover.acao);
            const novoHorario = hover?.horarios?.[bloco?.id];
            const oculto = arraste?.id === alvo.id;
            return <Animated.View key={alvo.id} onLayout={evento => { posicoes.current[alvo.id] = evento.nativeEvent.layout; }}
              style={[estilo.painel, {
                backgroundColor: selecionado ? valido ? cores.marcaClara : cores.ambarClaro : bloco ? cores.marcaClara : cores.cartao,
                borderColor: novoHorario || valido ? cores.marca : selecionado ? cores.ambar : bloco ? cores.marcaBorda : cores.campoBorda,
                borderStyle: bloco && !oculto ? 'solid' : 'dashed',
                borderLeftWidth: bloco ? 4 : 1,
                transform: valido && arraste && !reduzido ? [{ translateY: acomodacao.interpolate({
                  inputRange: [0, 1], outputRange: [0, hover.caixa.y > arraste.caixa.y ? 5 : -5]
                }) }] : []
              }]}>
              <View onLayout={evento => { posicoes.current[alvo.id + '-interno'] = evento.nativeEvent.layout; }}
                style={{ gap: 8, opacity: oculto ? 0 : 1 }} accessibilityElementsHidden={oculto}
                importantForAccessibility={oculto ? 'no-hide-descendants' : 'auto'}>
              {bloco ? conteudoBloco(bloco, false) : <>
                <Texto>Horário disponível · {dataHora(alvo.inicio)} – {dataHora(alvo.fim)}</Texto>
                <Pressable accessibilityRole="button" onPress={() => app.abrir('atendimento', 'Novo atendimento', { dia, inicioLivre: local(alvo.inicio) })}>
                  <Text style={[estilo.suave, { color: cores.marcaPressionada, paddingVertical: 12 }]}>Agendar neste intervalo</Text>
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
        const novo = hover.horarios[bloco.id];
        return <Text key={bloco.id} style={{ color: cores.cartao, fontVariant: ['tabular-nums'] }}>
          {local(bloco.inicio).slice(11)} → {local(novo.inicio).slice(11)}–{local(novo.fim).slice(11)}
        </Text>;
      })}
    </View>}
  </View>;
}

export function Operacional({ app, dia, mudarDia, somenteDia }) {
  const recurso = useDados(app.requisitar, '/operacional?data=' + dia, app.versao);
  const envio = useEnvio(app.requisitar);
  const [filtro, mudarFiltro] = useState(null);
  const itens = recurso.dados ?? [];
  const visiveis = itens.filter(item => !filtro || item.statusOperacional === filtro);
  return <ScrollView contentContainerStyle={estilo.pagina} keyboardShouldPersistTaps="handled">
    {!somenteDia && <SeletorDia dia={dia} mudarDia={mudarDia} />}
    {!somenteDia && dia === local().slice(0, 10) && <View style={estilo.linha}>
      {app.rotaEmAndamento ? <Botao titulo="Voltar à rota" onPress={app.abrirMapa} /> : <>
        <Botao titulo="Rota de retirada" onPress={() => app.abrir('planejarRota', 'Rota de retirada', { tipo: 'retirada' })} />
        <Botao titulo="Rota de entrega" tipo="leve" onPress={() => app.abrir('planejarRota', 'Rota de entrega', { tipo: 'entrega' })} />
      </>}
    </View>}
    {!somenteDia && dia <= local().slice(0, 10) && <Botao titulo="Transportes do dia" tipo="leve"
      onPress={() => app.abrir('transportesDia', 'Transportes do dia', { dia })} />}
    {dia <= local().slice(0, 10) && !somenteDia && <Botao
      titulo={dia === local().slice(0, 10) ? 'Fechar o dia' : 'Fechamento retroativo'}
      tipo="leve" onPress={() => app.abrir('fechar', 'Fechamento diário', { dia })} />}
    {recurso.dados && itens.some(item => item.statusOperacional === 'RECEBIDO') && <Texto>
      {itens.filter(item => item.statusOperacional === 'RECEBIDO').length} animais sob responsabilidade do petshop
    </Texto>}
    <Botao titulo="Inclusão rápida" onPress={() => app.abrir('atendimento', 'Inclusão rápida', { dia })} />
    <View style={estilo.linha}>
      <Botao titulo={`Todos (${itens.length})`} tipo={filtro ? 'leve' : 'primario'} onPress={() => mudarFiltro(null)} />
      {estados.map(([id, titulo]) => <Botao key={id} titulo={`${titulo} (${itens.filter(item => item.statusOperacional === id).length})`}
        tipo={filtro === id ? 'primario' : 'leve'} onPress={() => mudarFiltro(id)} />)}
    </View>
    <Erro mensagem={envio.erro} />
    <Estado recurso={recurso} vazio={!visiveis.length && 'Nenhum animal nesta seleção.'}>
      {visiveis.map(item => {
        const aguardando = item.statusOperacional === 'AGUARDANDO';
        const recebido = item.statusOperacional === 'RECEBIDO';
        const anterior = recebido && local(item.recebidoEm).slice(0, 10) < dia;
        return <View key={item.id} style={estilo.painel}>
          <CartaoAnimal item={item} />
          {anterior && <Texto>Recebido em dia anterior · {dataHora(item.recebidoEm)}</Texto>}
          <Texto suave>Serviço planejado: {dataHora(item.bloco.inicio)} – {dataHora(item.bloco.fim)}</Texto>
          <Texto>Ida: {transporte(item.modalidadeRetirada)} · Volta: {transporte(item.modalidadeDevolucao)}</Texto>
          {((aguardando && item.modalidadeRetirada === 'PETSHOP') || (recebido && item.modalidadeDevolucao === 'PETSHOP')) &&
            <Texto>Endereço: {item.animal.cliente.endereco}</Texto>}
          {item.observacoes && <Texto suave>{item.observacoes}</Texto>}
          {aguardando && <Botao titulo={item.modalidadeRetirada === 'PETSHOP' ? 'Confirmar retirada' : 'Confirmar recebimento'}
            disabled={envio.ocupado} onPress={() => envio.executar(async enviar => {
              await enviar('/atendimentos/' + item.id + '/status', 'PATCH', { status: 'RECEBIDO' });
              app.atualizar();
            })} />}
          {recebido && <View style={estilo.linha}>
            <Botao titulo={item.modalidadeDevolucao === 'PETSHOP' ? 'Confirmar devolução' : 'Confirmar entrega'} tipo="verde"
              onPress={() => app.abrir('entrega', 'Finalizar atendimento', { item })} />
            <Botao titulo="Incluir outro animal" tipo="leve" onPress={() => app.abrir('atendimento', 'Inclusão rápida', {
              dia, clienteInicial: item.animal.cliente, bloco: item.bloco
            })} />
          </View>}
        </View>;
      })}
    </Estado>
  </ScrollView>;
}

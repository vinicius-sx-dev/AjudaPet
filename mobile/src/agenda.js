import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, PanResponder, Pressable, ScrollView, Text, View } from 'react-native';
import { Botao, Campo, Erro, Estado, Texto, cores, estilo, useDados, useEnvio } from './ui';
import formatos from './formatos.cjs';
import alvosAgenda from './alvosAgenda.cjs';

const { datasDosAlvos, destinoValido } = alvosAgenda;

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

function Alca({ rotulo, arraste, aoIniciar, aoMover, aoSoltar, cancelar, desabilitada }) {
  const atual = useRef({});
  atual.current = { arraste, aoIniciar, aoMover, aoSoltar, cancelar, desabilitada };
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !atual.current.desabilitada,
    onPanResponderGrant: evento => atual.current.aoIniciar(atual.current.arraste, evento.nativeEvent.pageY),
    onPanResponderMove: (_, gesto) => atual.current.aoMover(gesto.moveY),
    onPanResponderRelease: (evento, gesto) => atual.current.aoSoltar(gesto.moveY || evento.nativeEvent.pageY, Math.abs(gesto.dy) > 8),
    onPanResponderTerminationRequest: () => false,
    onPanResponderTerminate: () => atual.current.cancelar()
  }), []);
  return <View {...responder.panHandlers} style={[estilo.botao, { backgroundColor: cores.azulClaro }]}
    accessibilityLabel={rotulo} accessible>
    <Text style={{ color: cores.azul, fontWeight: '700' }}>↕ {rotulo}</Text>
  </View>;
}

export function CartaoAnimal({ item }) {
  const ambar = item.statusOperacional === 'AGUARDANDO';
  const verde = item.statusOperacional === 'ENTREGUE';
  return <>
    <Text style={estilo.subtitulo}>{item.animal.nome}</Text>
    <Texto>{item.animal.cliente.nome} · {item.servicos.map(servico => servico.nomeServicoSnapshot).join(', ')}</Texto>
    <Texto suave>{reais(item.valorFinal ?? item.valorPrevisto)}</Texto>
    <Text style={{
      alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8,
      color: ambar ? cores.ambar : verde ? cores.verde : cores.azul,
      backgroundColor: ambar ? cores.ambarClaro : verde ? cores.verdeClaro : cores.azulClaro
    }}>{situacao(item)}</Text>
  </>;
}

export function Agenda({ app, dia, mudarDia }) {
  const recurso = useDados(app.requisitar, '/agenda?data=' + dia, app.versao);
  const envio = useEnvio(app.requisitar);
  const [arraste, definirArraste] = useState(null);
  const [hover, definirHover] = useState(null);
  const [erroArraste, definirErro] = useState('');
  const atual = useRef(null);
  const lista = useRef(null);
  const janela = useRef(null);
  const medida = useRef({ topo: 0, altura: 0, conteudo: 0 });
  const posicao = useRef(0);
  const posicoes = useRef({});
  const dedo = useRef(null);
  const alvos = useMemo(() => recurso.dados ? datasDosAlvos(recurso.dados, dia) : [], [recurso.dados, dia]);
  const alvosRef = useRef(alvos);
  alvosRef.current = alvos;

  function alvoEm(y) {
    const { topo, altura } = medida.current;
    if (y < topo || y >= topo + altura) return undefined;
    const local = y - topo + posicao.current;
    return alvosRef.current.find(alvo => {
      const caixa = posicoes.current[alvo.id];
      return caixa && caixa.y <= local && local < caixa.y + caixa.height;
    });
  }

  function mover(y) {
    if (!atual.current) return;
    dedo.current = y;
    definirHover(alvoEm(y)?.id ?? null);
  }

  function iniciar(info, y) {
    definirErro('');
    atual.current = info;
    definirArraste(info);
    janela.current?.measure((x, localY, largura, altura, pageX, topo) => {
      medida.current = { ...medida.current, altura, topo };
      mover(y);
    });
  }

  function cancelar() {
    atual.current = null;
    dedo.current = null;
    definirArraste(null);
    definirHover(null);
  }

  useEffect(() => {
    if (!arraste) return;
    const timer = setInterval(() => {
      const y = dedo.current;
      const { topo, altura, conteudo } = medida.current;
      if (y === null) return;
      const distancia = y - topo;
      const delta = distancia < 55 ? -12 : distancia > altura - 55 ? 12 : 0;
      if (!delta) return;
      const offset = Math.max(0, Math.min(conteudo - altura, posicao.current + delta));
      if (offset === posicao.current) return;
      posicao.current = offset;
      lista.current?.scrollTo({ y: offset, animated: false });
      mover(y);
    }, 32);
    return () => clearInterval(timer);
  }, [arraste]);

  function soltar(y, moveu) {
    const origem = atual.current;
    const alvo = alvoEm(y);
    cancelar();
    if (!origem || !moveu) return;
    if (!destinoValido(origem, alvo)) {
      definirErro('Destino indisponível. O cartão permaneceu na posição original.');
      return;
    }
    if (alvo.bloco) {
      envio.executar(async enviar => {
        await enviar('/atendimentos/' + origem.item.id, 'PATCH', { blocoHorarioId: alvo.bloco.id });
        app.atualizar();
      });
      return;
    }
    const inicioLivre = local(alvo.inicio);
    if (origem.tipo === 'bloco') {
      app.abrir('bloco', 'Mover bloco', { bloco: origem.bloco, dia, arrasteInicio: inicioLivre });
    } else {
      app.abrir('atendimento', 'Mover atendimento', { item: origem.item, dia, inicioLivre, somenteMover: true });
    }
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

  const alca = { aoIniciar: iniciar, aoMover: mover, aoSoltar: soltar, cancelar, desabilitada: envio.ocupado };
  return <View ref={janela} collapsable={false} style={{ flex: 1 }}>
    <ScrollView ref={lista} scrollEnabled={!arraste} scrollEventThrottle={16}
      onScroll={evento => { posicao.current = evento.nativeEvent.contentOffset.y; }}
      onContentSizeChange={(_, conteudo) => { medida.current.conteudo = conteudo; }}
      keyboardShouldPersistTaps="handled">
      <View style={estilo.pagina}>
        <SeletorDia dia={dia} mudarDia={mudarDia} />
        <View style={estilo.linha}>
          <Botao titulo="Novo bloco" tipo="leve" onPress={() => app.abrir('bloco', 'Novo bloco', { dia })} />
          <Botao titulo="Inclusão rápida" onPress={() => app.abrir('atendimento', 'Inclusão rápida', { dia })} />
        </View>
        <Erro mensagem={envio.erro || erroArraste} />
        <Estado recurso={recurso}>
          {alvos.map(alvo => {
            const { bloco } = alvo;
            const selecionado = hover === alvo.id;
            const valido = destinoValido(arraste, alvo);
            const historico = bloco?.atendimentos.some(item => item.statusOperacional === 'ENTREGUE');
            return <View key={alvo.id} onLayout={evento => { posicoes.current[alvo.id] = evento.nativeEvent.layout; }}
              style={[estilo.painel, {
                backgroundColor: selecionado ? valido ? cores.verdeClaro : cores.ambarClaro : bloco ? cores.azulClaro : cores.cartao,
                borderColor: selecionado ? valido ? cores.verde : cores.vermelho : cores.borda
              }]}>
              {bloco ? <>
                <Text style={estilo.subtitulo}>{dataHora(bloco.inicio)} – {dataHora(bloco.fim)}</Text>
                <Texto suave>{bloco.atendimentos.length} {bloco.atendimentos.length === 1 ? 'animal' : 'animais'} · Horário planejado de serviço</Texto>
                <View style={estilo.linha}>
                  {!historico && <>
                    <Alca rotulo="Arrastar bloco" arraste={{ tipo: 'bloco', id: alvo.id, bloco }} {...alca} />
                    <Botao titulo="Editar bloco" tipo="leve" onPress={() => app.abrir('bloco', 'Editar bloco', { dia, bloco })} />
                  </>}
                  <Botao titulo="Adicionar animal" tipo="leve" onPress={() => app.abrir('atendimento', 'Adicionar animal', { dia, bloco })} />
                  {!bloco.atendimentos.length && <Botao titulo="Excluir bloco vazio" tipo="perigo" disabled={envio.ocupado}
                    onPress={() => excluir('/agenda/blocos/' + bloco.id, 'Excluir bloco vazio')} />}
                </View>
                {bloco.atendimentos.map(item => <View key={item.id} style={estilo.painel}>
                  <CartaoAnimal item={item} />
                  {item.statusOperacional !== 'ENTREGUE' && <View style={estilo.linha}>
                    <Alca rotulo="Arrastar animal" arraste={{ tipo: 'animal', id: 'animal-' + item.id, item }} {...alca} />
                    <Botao titulo="Editar ou mover" tipo="leve" onPress={() => app.abrir('atendimento', 'Editar atendimento', { dia, item, bloco })} />
                    {item.statusOperacional === 'AGUARDANDO' && <Botao titulo="Remover" tipo="perigo" disabled={envio.ocupado}
                      onPress={() => excluir('/atendimentos/' + item.id, 'Remover atendimento de ' + item.animal.nome)} />}
                  </View>}
                </View>)}
              </> : <>
                <Texto>Intervalo livre · {dataHora(alvo.inicio)} – {dataHora(alvo.fim)}</Texto>
                <Pressable accessibilityRole="button" onPress={() => app.abrir('atendimento', 'Novo atendimento', { dia, inicioLivre: local(alvo.inicio) })}>
                  <Text style={[estilo.suave, { color: cores.azul, paddingVertical: 8 }]}>Agendar neste intervalo</Text>
                </Pressable>
              </>}
            </View>;
          })}
        </Estado>
      </View>
    </ScrollView>
    {arraste && <View pointerEvents="none" style={{
      position: 'absolute', left: 12, right: 12, bottom: 8, padding: 10, borderRadius: 10, backgroundColor: cores.azul
    }}>
      <Text style={{ color: 'white' }}>Movendo {arraste.tipo === 'animal' ? arraste.item.animal.nome : 'bloco'} · {hover ? destinoValido(arraste, alvos.find(alvo => alvo.id === hover)) ? 'destino válido' : 'destino indisponível' : 'arraste até o destino'}</Text>
    </View>}
  </View>;
}

export function Operacional({ app, dia, mudarDia }) {
  const recurso = useDados(app.requisitar, '/operacional?data=' + dia, app.versao);
  const envio = useEnvio(app.requisitar);
  const [filtro, mudarFiltro] = useState(null);
  const itens = recurso.dados ?? [];
  const visiveis = itens.filter(item => !filtro || item.statusOperacional === filtro);
  return <ScrollView contentContainerStyle={estilo.pagina} keyboardShouldPersistTaps="handled">
    <SeletorDia dia={dia} mudarDia={mudarDia} />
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

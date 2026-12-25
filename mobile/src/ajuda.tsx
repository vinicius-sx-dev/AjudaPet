import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import type { VideoPlayer } from 'expo-video';
import { topicoPorId, topicos, type Topico } from './ajudaConteudo';
import { Icone, Mascote, Plaquinha } from './marca';
import type { Paginas, PropsTela } from './tipos';
import { Botao, Erro, Grupo, Item, Texto, cores, estilo, fontes } from './ui';

type ModuloVideo = typeof import('expo-video');
const grupos = [
  { titulo: 'Na agenda', aba: 'Agenda' }, { titulo: 'No dia a dia da loja', aba: 'Operacional' },
  { titulo: 'Com os tutores', aba: 'Clientes' }, { titulo: 'No fim do dia e da semana', aba: 'Gestão' }
] as const;

function Topicos({ app, itens }: PropsTela & { itens: Topico[] }) {
  return <>{itens.map(topico => <Item key={topico.id} icone={topico.icone} titulo={topico.titulo}
    descricao={topico.resumo + (topico.video ? '. Vídeo de\u00a0' + topico.video.segundos + '\u00a0s' : '')}
    onPress={() => app.abrir('ajudaTopico', topico.titulo, { id: topico.id })} />)}</>;
}

export function Ajuda({ app }: PropsTela) {
  const inicio = topicoPorId('abas');
  const problemas = topicoPorId('problemas');
  return <ScrollView contentContainerStyle={estilo.pagina}>
    {inicio && <Pressable accessibilityRole="button" accessibilityLabel={inicio.titulo} accessibilityHint={inicio.resumo}
      onPress={() => app.abrir('ajudaTopico', inicio.titulo, { id: inicio.id })}
      style={({ pressed }) => [estilo.painel, { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18,
        backgroundColor: pressed ? cores.marcaBorda : cores.marcaClara, borderColor: cores.marcaBorda }]}>
      <Mascote tamanho={84} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={[estilo.titulo, { fontSize: 23, lineHeight: 27 }]}>Primeira vez aqui?</Text>
        <Texto>Conheça as abas em um minuto.</Texto>
      </View>
      <Icone nome="avancar" cor={cores.marcaPressionada} />
    </Pressable>}
    {grupos.map(({ titulo, aba }) => <Grupo key={aba} titulo={titulo}>
      <Topicos app={app} itens={topicos.filter(topico => topico.aba === aba)} />
    </Grupo>)}
    {problemas && <Grupo titulo="Se precisar"><Topicos app={app} itens={[problemas]} /></Grupo>}
  </ScrollView>;
}

export function AjudaAba({ app, aba }: PropsTela & Paginas['ajudaAba']) {
  return <>
    <Grupo><Topicos app={app} itens={topicos.filter(topico => topico.aba === aba)} /></Grupo>
    <Botao titulo="Ver toda a ajuda" tipo="discreto" onPress={() => app.irPara('Ajuda')} />
  </>;
}

const quadro = { width: '100%', maxWidth: 320, aspectRatio: 9 / 16, alignSelf: 'center', borderRadius: 18, overflow: 'hidden',
  backgroundColor: cores.tinta } as const;

function Tocador({ modulo, arquivo, falhar }: { modulo: ModuloVideo; arquivo: number; falhar: () => void }) {
  const player: VideoPlayer = modulo.useVideoPlayer(arquivo, criado => { criado.muted = true; });
  useEffect(() => {
    const escuta = player.addListener('statusChange', ({ status }) => { if (status === 'error') falhar(); });
    player.play();
    return () => escuta.remove();
  }, [player, falhar]);
  return <modulo.VideoView player={player} nativeControls contentFit="contain" style={quadro}
    accessibilityLabel="Vídeo da ajuda, sem som. O passo a passo está escrito abaixo." />;
}

function Video({ video, titulo }: { video: NonNullable<Topico['video']>; titulo: string }) {
  const [tocando, tocar] = useState<ModuloVideo | null>(null);
  const [falhou, definirFalha] = useState(false);
  function abrir() {
    // Um aparelho com versão antiga do app pode não ter o tocador nativo.
    try { tocar(require('expo-video') as ModuloVideo); } catch { definirFalha(true); }
  }
  if (falhou) return <Erro mensagem="O vídeo não abriu neste aparelho. Siga o passo a passo abaixo." />;
  if (tocando) return <Tocador modulo={tocando} arquivo={video.arquivo} falhar={() => definirFalha(true)} />;
  return <Pressable accessibilityRole="button" onPress={abrir} style={quadro}
    accessibilityLabel={'Assistir ao vídeo: ' + titulo} accessibilityHint={'Dura ' + video.segundos + ' segundos, sem som. O passo a passo está escrito abaixo.'}>
    <Image source={video.capa} style={{ width: '100%', height: '100%' }} accessibilityIgnoresInvertColors />
    <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: cores.marca }}>
      <Icone nome="play" cor={cores.cartao} />
      <Text style={{ color: cores.cartao, fontFamily: fontes.forte, fontSize: 17 }}>Assistir, {video.segundos} segundos</Text>
    </View>
  </Pressable>;
}

export function TopicoAjuda({ app, id }: PropsTela & Paginas['ajudaTopico']) {
  const topico = topicoPorId(id);
  if (!topico) return <Texto>Este assunto não está mais disponível.</Texto>;
  const { aba } = topico;
  return <>
    {topico.video && <Video video={topico.video} titulo={topico.titulo} />}
    <View style={{ gap: 18 }}>
      {topico.passos.map((passo, i) => <View key={passo.texto} style={{ gap: 12 }}>
        <View accessible accessibilityLabel={(i + 1) + ' de ' + topico.passos.length + '. ' + passo.texto} style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ width: 34 }}>
            <Plaquinha tamanho={34} />
            <Text style={{ position: 'absolute', top: 11.5, width: 34, textAlign: 'center', color: cores.cartao, fontFamily: fontes.titulo, fontSize: 17, lineHeight: 24 }}
              allowFontScaling={false}>{i + 1}</Text>
          </View>
          <View style={{ flex: 1, paddingTop: 11 }}><Texto>{passo.texto}</Texto></View>
        </View>
        {passo.imagem && <Image source={passo.imagem.arquivo} accessible accessibilityLabel={passo.imagem.descricao} accessibilityIgnoresInvertColors
          style={{ width: '100%', maxWidth: 420, height: 'auto', aspectRatio: passo.imagem.proporcao, borderRadius: 14, borderWidth: 1, borderColor: cores.borda, alignSelf: 'center' }} />}
      </View>)}
    </View>
    {topico.bomSaber && <View style={[estilo.painel, { backgroundColor: cores.ambarClaro, borderColor: cores.ambarClaro }]}>
      <Text accessibilityRole="header" style={estilo.subtitulo}>Bom saber</Text>
      {topico.bomSaber.map(dica => <Texto key={dica}>{dica}</Texto>)}
    </View>}
    {aba && <Botao titulo={'Ir para ' + aba} onPress={() => app.irPara(aba)} />}
  </>;
}

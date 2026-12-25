import { useState } from 'react';
import { Text, View } from 'react-native';
import { Paginacao } from './gestao';
import { Botao, Campo, Estado, Texto, estilo, useAtraso, useDados } from './ui';
import { contar, reais } from './formatos';
import type { Pagina, Paginas, Pontuacao, PropsTela } from './tipos';

export function Ranking({ app }: PropsTela) {
  const [busca, mudarBusca] = useState('');
  const [filtro, mudarFiltro] = useState('');
  const [pagina, mudarPagina] = useState(1);
  const termo = useAtraso(busca.trim());
  const rota = '/clientes/ranking?pagina=' + pagina + (termo ? '&busca=' + encodeURIComponent(termo) : '') +
    (filtro ? '&filtro=' + filtro : '');
  const recurso = useDados<Pagina<Pontuacao>>(app.requisitar, rota, app.versao);
  return <>
    <Campo rotulo="Buscar tutor ou animal no ranking" value={busca} onChangeText={valor => { mudarPagina(1); mudarBusca(valor); }} />
    <View style={estilo.linha}>{[['', 'Todos'], ['sem-atraso', 'Sem atraso'], ['com-atraso', 'Com atraso']].map(([valor, titulo]) =>
      <Botao key={titulo} titulo={titulo} tipo="leve" selecionado={filtro === valor}
        onPress={() => { mudarPagina(1); mudarFiltro(valor); }} />)}</View>
    <Estado recurso={recurso} vazio={recurso.dados?.total === 0 && 'Nenhum cliente encontrado.'}>
      {recurso.dados?.itens.map(item => <View key={item.id} style={estilo.painel}>
        <Text style={estilo.subtitulo}>{item.posicao}. {item.nome} · {contar(item.score, 'ponto', 'pontos')}</Text>
        <Texto>{item.visitas ? contar(item.visitas, 'visita', 'visitas') + ', ' + contar(item.servicos, 'serviço', 'serviços') : 'Sem histórico'}</Texto>
        <Texto>{reais(item.saldo)} em aberto{item.atraso ? ' · Com atraso' : ''}</Texto>
        <Botao titulo="Detalhar pontuação" tipo="leve" onPress={() => app.abrir('score', item.nome, { id: item.id })} />
      </View>)}
      <Paginacao {...{ recurso, pagina, mudarPagina }} />
    </Estado>
  </>;
}

export function Score({ app, id }: PropsTela & Paginas['score']) {
  const recurso = useDados<Pontuacao>(app.requisitar, '/clientes/' + id + '/score', app.versao);
  const item = recurso.dados;
  return <Estado recurso={recurso}>
    {item && <>
      <View style={estilo.painel}>
        <Text style={estilo.subtitulo}>{item.score} pontos · {item.posicao}º lugar</Text>
        <Texto>Visitas +{item.pontosVisitas} · Serviços +{item.pontosServicos}</Texto>
        <Texto>Bônus +{item.bonusPagamentos} · Atraso −{item.penalidadeArredondada}</Texto>
        <Texto suave>Desconto antes do arredondamento · {Number(item.penalidade).toLocaleString('pt-BR')}</Texto>
        <Texto>{item.elegiveis ? 'Pontualidade ' + item.pontuais + '/' + item.elegiveis + ' · Média de ' +
          (item.diasMedios ?? 0).toFixed(1).replace('.', ',') + ' dias para quitar em dinheiro' : 'Sem histórico suficiente de quitações em dinheiro.'}</Texto>
        {item.dadosInsuficientes && <Texto suave>Há dívidas sem datas suficientes para calcular os pontos financeiros.</Texto>}
        <Texto>{item.dividasAbertas} dívidas abertas · {item.dividasCompensadas} com compensação</Texto>
        {item.versaoFormula === 'v2' && <Texto suave>O prazo vence um mês civil após a entrega. O atraso conta a partir do dia seguinte.</Texto>}
        <Texto>Saldo {reais(item.saldo)}</Texto>
      </View>
      <Botao titulo="Abrir perfil e financeiro" onPress={() => app.abrir('perfil', item.nome, { id })} />
    </>}
  </Estado>;
}

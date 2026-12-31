import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Botao, Campo, Erro, Estado, Grupo, Item, Medida, Texto, cores, estilo, fontes, useDados, useEnvio, type Recurso } from './ui';
import { mensagemDaFalha } from './erros';
import { contar, dataHora, dataISO, mascaraData, reais, local, somarDias } from './formatos';
import type { BalancoSemanal, Contexto, Fechamento, Pagina, Paginas, PreviaFechamento, PropsTela, ResumoPeriodo } from './tipos';

const hoje = () => local().slice(0, 10);
const exibirDia = (data: string): string => data.split('-').reverse().join('/');

interface PropsPaginacao { recurso: Recurso<Pagina<unknown>>; pagina: number; mudarPagina: (pagina: number) => void }

export function Paginacao({ recurso, pagina, mudarPagina }: PropsPaginacao) {
  const { total = 0, limite = 0 } = recurso.dados ?? {};
  if (!total || total <= limite) return null;
  return <View style={estilo.linha}>
    <Botao titulo="Anterior" tipo="leve" disabled={pagina === 1} onPress={() => mudarPagina(pagina - 1)} />
    <Texto>Página {pagina} de {Math.ceil(total / limite)}</Texto>
    <Botao titulo="Próxima" tipo="leve" disabled={pagina * limite >= total} onPress={() => mudarPagina(pagina + 1)} />
  </View>;
}

export function Gestao({ app }: PropsTela) {
  const recurso = useDados<PreviaFechamento>(app.requisitar, '/gestao/fechamentos/' + hoje() + '/previa', app.versao);
  const hojeResumo = recurso.dados?.resumo;
  return <ScrollView contentContainerStyle={estilo.pagina}>
    <Estado recurso={recurso}>
      {hojeResumo && <View style={[estilo.painel, { backgroundColor: cores.tinta, borderColor: cores.tinta }]}>
        <Text accessibilityRole="header" style={[estilo.subtitulo, { color: cores.cartao }]}>Hoje na loja</Text>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {([[reais(hojeResumo.faturado), 'faturado'], [reais(hojeResumo.caixa.liquido), 'em caixa']]).map(([valor, rotulo]) =>
            <View key={rotulo} accessible style={{ flex: 1 }}>
              <Text style={{ color: cores.cartao, fontFamily: fontes.titulo, fontSize: 27 }} adjustsFontSizeToFit numberOfLines={1}>{valor}</Text>
              <Text style={{ color: cores.marcaBorda, fontSize: 15 }}>{rotulo}</Text>
            </View>)}
        </View>
        <Text style={{ color: cores.cartao, fontSize: 16, lineHeight: 23 }}>{contar(hojeResumo.entregas, 'pet entregue', 'pets entregues')}, {
          hojeResumo.pendentes.length ? contar(hojeResumo.pendentes.length, 'ainda na loja', 'ainda na loja') : 'nenhum na loja'}</Text>
      </View>}
    </Estado>
    <Grupo titulo="Dinheiro">
      <Item icone="gestao" titulo="Precificação" descricao="Custos, equipamentos e preço por hora"
        onPress={() => app.abrir('precificacao', 'Precificação')} />
      <Item icone="gestao" titulo="Balanço semanal" descricao="Faturado e caixa, dia a dia" onPress={() => app.abrir('balanco', 'Balanço semanal')} />
      <Item icone="fechamento" titulo="Fechamentos diários" descricao="Revisões salvas de cada dia" onPress={() => app.abrir('fechamentos', 'Fechamentos diários')} />
      <Item icone="atraso" titulo="Inadimplência" descricao="Quem está devendo e há quanto tempo" onPress={() => app.abrir('inadimplencia', 'Inadimplência')} />
      <Item icone="sino" titulo="Notificações de atraso" onPress={() => app.abrir('notificacoes', 'Notificações de atraso')} />
    </Grupo>
    <Grupo titulo="Clientes e agenda">
      <Item icone="posicao" titulo="Ranking" descricao="Visitas, serviços e pontualidade" onPress={() => app.abrir('ranking', 'Ranking')} />
      <Item icone="repetir" titulo="Horários fixos" descricao="Visitas que se repetem toda semana" onPress={() => app.abrir('recorrencias', 'Horários fixos')} />
    </Grupo>
  </ScrollView>;
}

function Indicadores({ resumo }: { resumo: ResumoPeriodo }) {
  return <>
    <View style={estilo.painel}>
      <Text accessibilityRole="header" style={estilo.subtitulo}>Serviços entregues</Text>
      <Medida forte rotulo="Faturado" valor={reais(resumo.faturado)} />
      <Texto suave>{contar(resumo.entregas, 'entrega', 'entregas')}, {contar(resumo.pets, 'pet', 'pets')}, {contar(resumo.clientes, 'cliente', 'clientes')}</Texto>
      <Medida rotulo="Ticket médio" valor={resumo.ticketMedio === null ? 'indisponível' : reais(resumo.ticketMedio)} />
      <Medida rotulo={'Previsto na agenda, ' + contar(resumo.previstos, 'visita', 'visitas')} valor={reais(resumo.previsao)} />
      {resumo.servicos.map(s => <View key={s.id}>
        <Medida rotulo={s.nome} valor={String(s.quantidade)} />
        {s.variantes.some(nome => nome !== s.nome) && <Texto suave>Também registrado como {s.variantes.join(', ')}</Texto>}
      </View>)}
    </View>
    <View style={estilo.painel}>
      <Text accessibilityRole="header" style={estilo.subtitulo}>Dinheiro que entrou</Text>
      <Medida forte rotulo="Entrada líquida" valor={reais(resumo.caixa.liquido)} />
      <Medida rotulo="Recebimentos" valor={reais(resumo.caixa.bruto)} />
      <Medida rotulo="Correções de registro" valor={reais(resumo.caixa.correcaoLiquida)} />
      <Medida rotulo="Recebido de dívidas antigas" valor={reais(resumo.pagamentosNovosAntigos)} />
      <Medida rotulo="Correções em dívidas antigas" valor={reais(resumo.realocacaoAntigas)} />
    </View>
    <View style={estilo.painel}>
      <Text accessibilityRole="header" style={estilo.subtitulo}>A receber</Text>
      <Medida forte rotulo="Total em aberto" valor={reais(resumo.contas.saldoGeral)} />
      <Medida rotulo="Deste período, em aberto" valor={reais(resumo.coorte.saldo)} />
      <Medida rotulo="Deste período, já pago" valor={reais(resumo.coorte.pagamentos)} />
      <Medida rotulo="Deste período, compensado" valor={reais(resumo.coorte.compensacoes)} />
      <View style={{ height: 1, backgroundColor: cores.borda }} />
      <Medida rotulo="Saldo inicial" valor={reais(resumo.contas.saldoInicial)} />
      <Medida rotulo="Novas dívidas" valor={reais(resumo.contas.novasDividas)} />
      <Medida rotulo="Ajustes" valor={reais(resumo.contas.ajustes)} />
      <Medida rotulo="Pagamentos líquidos" valor={reais(resumo.contas.pagamentosLiquidos)} />
      <Medida rotulo="Compensações líquidas" valor={reais(resumo.contas.compensacoesLiquidas)} />
    </View>
  </>;
}

function Entregas({ app, itens }: { app: Contexto; itens: ResumoPeriodo['detalhes'] }) {
  if (!itens.length) return <Texto suave>Nenhuma entrega registrada no período.</Texto>;
  return itens.map(item => <View key={item.id} style={estilo.painel}>
    <Text style={estilo.subtitulo}>{item.animal.nome} · {item.animal.cliente.nome}</Text>
    <Texto>{dataHora(item.entregueEm)} · {reais(item.valor)}</Texto>
    <Texto suave>{item.servicos.map(s => s.nomeServicoSnapshot).join(', ')}</Texto>
    <Botao titulo={'Financeiro · ' + reais(item.saldo) + ' em aberto'} tipo="leve"
      onPress={() => app.abrir('perfil', item.animal.cliente.nome, { id: item.animal.clienteId })} />
  </View>);
}

function Barra({ valor, maximo, cor }: { valor: number; maximo: number; cor: string }) {
  const largura = Math.abs(valor) / maximo * 50;
  return <View accessible={false} style={{ height: 7, borderRadius: 4, backgroundColor: cores.fundo }}>
    <View style={{ position: 'absolute', left: '50%', width: 1, height: 7, backgroundColor: cores.suave }} />
    <View style={{ position: 'absolute', left: `${valor < 0 ? 50 - largura : 50}%`,
      width: `${largura}%`, height: 7, borderRadius: 4, backgroundColor: cor }} />
  </View>;
}

export function Balanco({ app }: PropsTela) {
  const [dia, mudarDia] = useState(hoje);
  const [selecionado, selecionar] = useState<string | null>(null);
  const recurso = useDados<BalancoSemanal>(app.requisitar, '/gestao/balanco-semanal?data=' + dia, app.versao);
  const dados = recurso.dados;
  const escala = Math.max(1, ...(dados?.serie ?? []).flatMap(item => [Math.abs(Number(item.caixa.liquido)), Math.abs(Number(item.faturado))]));
  const escolher = (data: string) => { selecionar(null); if (data <= hoje()) mudarDia(data); };
  return <>
    <View style={[estilo.linha, { flexWrap: 'nowrap', gap: 4 }]}>
      <Botao titulo="Semana anterior" soIcone icone="voltar" tipo="discreto" onPress={() => escolher(somarDias(dia, -7))} />
      <Text accessibilityRole="header" style={[estilo.subtitulo, { flex: 1, textAlign: 'center' }]}>
        {dados ? exibirDia(dados.inicio).slice(0, 5) + ' a ' + exibirDia(dados.fim) : 'Semana'}</Text>
      <Botao titulo="Próxima semana" soIcone icone="avancar" tipo="discreto" disabled={!dados || somarDias(dados.inicio, 7) > hoje()}
        onPress={() => dados && escolher(somarDias(dados.inicio, 7))} />
    </View>
    {dados && somarDias(dados.inicio, 7) <= hoje() && <Botao titulo="Voltar para a semana atual" tipo="leve" onPress={() => escolher(hoje())} />}
    <Estado recurso={recurso}>
      {dados && <>
        {dados.parcial && <Texto suave>Semana em andamento, até {dataHora(dados.corte)}</Texto>}
        <Indicadores resumo={dados.resumo} />
        <View style={estilo.painel}>
          <Text style={estilo.subtitulo}>{dados.comparacao.base}</Text>
          <Texto>Faturado {reais(dados.comparacao.faturado)} · {dados.comparacao.variacaoFaturado === null
            ? 'Sem base de comparação' : dados.comparacao.variacaoFaturado + '%'}</Texto>
          <Texto>Caixa {reais(dados.comparacao.caixa)} · {dados.comparacao.variacaoCaixa === null
            ? 'Sem base de comparação' : dados.comparacao.variacaoCaixa + '%'}</Texto>
        </View>
        {dados.serie.map(item => <View key={item.data} style={estilo.painel}>
          <Text style={estilo.subtitulo}>{exibirDia(item.data)}</Text>
          <Texto>Faturado {reais(item.faturado)}</Texto>
          <Barra valor={Number(item.faturado)} maximo={escala} cor={cores.marca} />
          <Texto>Caixa líquido {reais(item.caixa.liquido)}</Texto>
          <Barra valor={Number(item.caixa.liquido)} maximo={escala} cor={cores.azul} />
          <View style={estilo.linha}>
            <Botao tipo="leve" titulo="Ver entregas" onPress={() => selecionar(selecionado === item.data ? null : item.data)} />
            <Botao tipo="leve" titulo="Fechamento do dia" onPress={() => app.abrir('fechar', 'Fechamento diário', { dia: item.data })} />
          </View>
          {selecionado === item.data && <Entregas app={app} itens={dados.resumo.detalhes.filter(d => local(d.entregueEm).slice(0, 10) === item.data)} />}
        </View>)}
      </>}
    </Estado>
  </>;
}

function ResumoDiario({ resumo, app }: { resumo: ResumoPeriodo; app: Contexto }) {
  return <>
    <View style={estilo.painel}>
      <Text style={estilo.subtitulo}>Operação</Text>
      <Texto>{resumo.recebidos} recebimentos · {resumo.retiradasPetshop} retiradas pelo petshop · {resumo.devolucoesPetshop} devoluções pelo petshop</Texto>
      <Texto>{resumo.aguardando} aguardando recebimento</Texto>
      <Texto>{resumo.pendentes.length} sob responsabilidade do petshop</Texto>
      {resumo.pendentes.map(item => <Texto key={item.id} suave>{item.animal}</Texto>)}
    </View>
    <Indicadores resumo={resumo} />
    <Entregas app={app} itens={resumo.detalhes} />
  </>;
}

export function FecharDia({ app, dia }: PropsTela & Paginas['fechar']) {
  const rota = '/gestao/fechamentos/' + dia;
  const recurso = useDados<PreviaFechamento>(app.requisitar, rota + '/previa', app.versao);
  const envio = useEnvio(app.requisitar);
  const previa = recurso.dados;
  const [salvo, salvar] = useState<Fechamento | null>(null);
  const confirmado = salvo && (!previa || salvo.hash === previa.hash) ? salvo : null;
  const revisao = confirmado ?? previa?.ultimo;
  return <>
    <Text style={estilo.subtitulo}>{exibirDia(dia)}</Text>
    <Erro mensagem={envio.erro} />
    <Estado recurso={recurso}>
      {previa && <>
        <Texto suave>{previa.retroativo ? 'Reconstrução com os registros disponíveis até o fim do dia.' : 'Prévia até ' + dataHora(previa.corteEm)}</Texto>
        {previa.desatualizado && <Texto>Há alterações após o fechamento.</Texto>}
        {revisao && <Texto>Revisão {revisao.revisao} · emitida em {dataHora(revisao.geradoEm)}</Texto>}
        {(!previa.ultimo || previa.desatualizado) && <>
          {previa.resumo.pendentes.length > 0 && <Texto>Há animais pendentes de entrega. Você pode fechar o dia com essas pendências.</Texto>}
          <Botao titulo={previa.ultimo ? 'Confirmar nova revisão' : previa.retroativo ? 'Confirmar fechamento retroativo' : 'Confirmar fechamento'}
            disabled={envio.ocupado} onPress={() => envio.executar(async enviar => {
              const registro = await enviar<Fechamento>(rota, 'POST', { hash: previa.hash, confirmar: true }, true);
              salvar(registro);
              app.atualizar();
            })} />
        </>}
        <Botao titulo="Atualizar prévia" tipo="leve" disabled={envio.ocupado} onPress={recurso.recarregar} />
        <Botao titulo="Transportes do dia" tipo="leve" onPress={() => app.abrir('transportesDia', 'Transportes do dia', { dia })} />
        <Botao titulo="Ver revisões" tipo="leve" onPress={() => app.abrir('fechamentos', 'Revisões do dia', { dia })} />
        {app.verOperacional && <Botao titulo="Abrir operacional" tipo="leve" onPress={() => app.verOperacional?.(dia)} />}
        <ResumoDiario app={app} resumo={confirmado?.resumo ?? (!previa.desatualizado ? previa.ultimo?.resumo : null) ?? previa.resumo} />
      </>}
    </Estado>
  </>;
}

export function Fechamentos({ app, dia }: PropsTela & Paginas['fechamentos']) {
  const [pagina, mudarPagina] = useState(1);
  const [inicio, mudarInicio] = useState('');
  const [fim, mudarFim] = useState('');
  const [filtro, definirFiltro] = useState('');
  const [erro, definirErro] = useState('');
  const [revisao, selecionar] = useState<Fechamento | null>(null);
  const recurso = useDados<Pagina<Fechamento>>(app.requisitar, '/gestao/fechamentos' + (dia ? '/' + dia : '') + '?pagina=' + pagina + filtro, app.versao);
  if (revisao) return <>
    <Botao titulo="Voltar às revisões" tipo="leve" onPress={() => selecionar(null)} />
    <Texto>Revisão {revisao.revisao} · {dataHora(revisao.geradoEm)} · corte {dataHora(revisao.corteEm)}</Texto>
    <ResumoDiario app={app} resumo={revisao.resumo} />
  </>;
  return <>
    {!dia && <>
      <Campo rotulo="Data inicial (DD/MM/AAAA)" value={inicio} onChangeText={mudarInicio} keyboardType="number-pad" mascara={mascaraData} />
      <Campo rotulo="Data final (DD/MM/AAAA)" value={fim} onChangeText={mudarFim} keyboardType="number-pad" mascara={mascaraData} />
      <Botao titulo="Filtrar fechamentos" tipo="leve" onPress={() => {
        mudarPagina(1);
        try {
          definirFiltro((inicio.trim() ? '&inicio=' + dataISO(inicio) : '') + (fim.trim() ? '&fim=' + dataISO(fim) : ''));
          definirErro('');
        } catch (falha) {
          definirErro(mensagemDaFalha(falha));
        }
      }} />
      <Erro mensagem={erro} />
    </>}
    <Estado recurso={recurso} vazio={recurso.dados?.total === 0 && 'Nenhum fechamento registrado.'}>
      {recurso.dados?.itens.map(item => <Botao key={item.id} tipo="leve"
        titulo={exibirDia(item.dataLocal) + ' · revisão ' + item.revisao}
        onPress={() => dia ? selecionar(item) : app.abrir('fechamentos', 'Revisões do dia', { dia: item.dataLocal })} />)}
      <Paginacao {...{ recurso, pagina, mudarPagina }} />
    </Estado>
  </>;
}

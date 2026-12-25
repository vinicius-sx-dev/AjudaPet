import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SeletorDia } from './agenda';
import { Botao, Campo, Erro, Estado, Texto, cores, estilo, useDados, useEnvio, type Recurso } from './ui';
import { mensagemDaFalha } from './erros';
import { contar, dataHora, dataISO, reais, local, somarDias } from './formatos';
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
  return <ScrollView contentContainerStyle={estilo.pagina}>
    <Estado recurso={recurso}>
      {recurso.dados && <View style={estilo.painel}>
        <Text style={estilo.subtitulo}>Hoje · {exibirDia(recurso.dados.dataLocal)}</Text>
        <Texto>{contar(recurso.dados.resumo.entregas, 'entrega', 'entregas')} · {recurso.dados.resumo.pendentes.length} aguardando devolução</Texto>
        <Texto>Faturado {reais(recurso.dados.resumo.faturado)}</Texto>
      </View>}
    </Estado>
    <Botao titulo="Inadimplência" tipo="leve" onPress={() => app.abrir('inadimplencia', 'Inadimplência')} />
    <Botao titulo="Notificações de atraso" tipo="leve" onPress={() => app.abrir('notificacoes', 'Notificações de atraso')} />
    <Botao titulo="Balanço semanal" onPress={() => app.abrir('balanco', 'Balanço semanal')} />
    <Botao titulo="Fechamentos diários" tipo="leve" onPress={() => app.abrir('fechamentos', 'Fechamentos diários')} />
    <Botao titulo="Ranking" tipo="leve" onPress={() => app.abrir('ranking', 'Ranking')} />
    <Botao titulo="Horários fixos" tipo="leve" onPress={() => app.abrir('recorrencias', 'Horários fixos')} />
  </ScrollView>;
}

function Indicadores({ resumo }: { resumo: ResumoPeriodo }) {
  return <>
    <View style={estilo.painel}>
      <Text style={estilo.subtitulo}>Serviços entregues</Text>
      <Texto>Faturado {reais(resumo.faturado)}</Texto>
      <Texto>{contar(resumo.entregas, 'entrega', 'entregas')} · {contar(resumo.pets, 'pet', 'pets')} · {contar(resumo.clientes, 'cliente', 'clientes')}</Texto>
      <Texto>Ticket médio {resumo.ticketMedio === null ? 'indisponível' : reais(resumo.ticketMedio)}</Texto>
      <Texto suave>Previsão da agenda · {resumo.previstos} visitas · {reais(resumo.previsao)}</Texto>
      {resumo.servicos.map(s => <View key={s.id}>
        <Texto>{s.nome} · {s.quantidade}</Texto>
        {s.variantes.some(nome => nome !== s.nome) && <Texto suave>Registros históricos · {s.variantes.join(', ')}</Texto>}
      </View>)}
    </View>
    <View style={estilo.painel}>
      <Text style={estilo.subtitulo}>Caixa de serviços — recebimentos registrados</Text>
      <Texto>Entradas líquidas {reais(resumo.caixa.liquido)}</Texto>
      <Texto>Recebimentos brutos {reais(resumo.caixa.bruto)}</Texto>
      <Texto>Correções de registro {reais(resumo.caixa.correcaoLiquida)}</Texto>
      <Texto>Pagamentos novos atribuídos a dívidas antigas {reais(resumo.pagamentosNovosAntigos)}</Texto>
      <Texto>Efeito de correções nas dívidas antigas {reais(resumo.realocacaoAntigas)}</Texto>
    </View>
    <View style={estilo.painel}>
      <Text style={estilo.subtitulo}>Contas a receber</Text>
      <Texto>Serviços do período · pagos {reais(resumo.coorte.pagamentos)} · compensados {reais(resumo.coorte.compensacoes)}</Texto>
      <Texto>Em aberto no período {reais(resumo.coorte.saldo)}</Texto>
      <Texto>Saldo geral ao corte {reais(resumo.contas.saldoGeral)}</Texto>
      <Texto suave>Saldo inicial {reais(resumo.contas.saldoInicial)} · Novas dívidas {reais(resumo.contas.novasDividas)}</Texto>
      <Texto suave>Ajustes {reais(resumo.contas.ajustes)} · Pagamentos líquidos {reais(resumo.contas.pagamentosLiquidos)} · Compensações líquidas {reais(resumo.contas.compensacoesLiquidas)}</Texto>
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
    <View style={estilo.linha}>
      <Botao titulo="Semana anterior" tipo="leve" onPress={() => escolher(somarDias(dia, -7))} />
      <Botao titulo="Semana atual" tipo="leve" onPress={() => escolher(hoje())} />
      <Botao titulo="Próxima semana" tipo="leve" disabled={!dados || somarDias(dados.inicio, 7) > hoje()}
        onPress={() => dados && escolher(somarDias(dados.inicio, 7))} />
    </View>
    <SeletorDia dia={dia} mudarDia={escolher} />
    <Estado recurso={recurso}>
      {dados && <>
        <Text style={estilo.subtitulo}>{exibirDia(dados.inicio)} a {exibirDia(dados.fim)}</Text>
        {dados.parcial && <Texto suave>Semana parcial · até {dataHora(dados.corte)}</Texto>}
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
      <Campo rotulo="Data inicial (DD/MM/AAAA)" value={inicio} onChangeText={mudarInicio} />
      <Campo rotulo="Data final (DD/MM/AAAA)" value={fim} onChangeText={mudarFim} />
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

import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Botao, Campo, Erro, Estado, Grupo, Item, Texto, cores, estilo, useAtraso, useDados } from './ui';
import { mensagemDaFalha } from './erros';
import { RostoPet } from './marca';
import { reais, centavos, contar, dataHora, dataISO, mascaraData, telefoneEditavel } from './formatos';
import type {
  Ajuste, AnimalComTutor, ClienteLista, ClientePerfil, Contexto, Divida, Extrato, HistoricoVisitas, Paginas, PreviaCobranca, PropsTela, Saldos, Servico,
  TipoMovimentacao
} from './tipos';

const rotulos: Record<TipoMovimentacao | Divida['statusPagamento'], string> = {
  PAGAMENTO: 'Pagamento', COMPENSACAO: 'Compensação',
  QUITADO: 'Quitado', PENDENTE: 'Pendente', PARCIALMENTE_QUITADO: 'Parcialmente quitado'
};

function SaldoLateral({ saldo }: { saldo: string }) {
  const devendo = centavos(saldo) > 0n;
  return <View style={{ alignItems: 'flex-end' }}>
    <Text style={[estilo.horario, { color: devendo ? cores.ambar : cores.verde }]}>{devendo ? reais(saldo) : 'Em dia'}</Text>
    {devendo && <Texto suave>em aberto</Texto>}
  </View>;
}

function Saldo({ cliente }: { cliente: Saldos }) {
  return <>
    <Text style={[estilo.horario, { color: centavos(cliente.saldo) > 0n ? cores.ambar : cores.verde }]}>
      {centavos(cliente.saldo) > 0n ? reais(cliente.saldo) + ' em aberto' : 'Pagamentos em dia'}
    </Text>
    <Texto suave>{centavos(cliente.saldoNaoCobrado) > 0n
      ? reais(cliente.saldoNaoCobrado) + ' ainda não cobrado'
      : centavos(cliente.saldo) > 0n ? 'Saldo em aberto já cobrado' : 'Sem dívida em aberto'}</Texto>
  </>;
}

function Cobrar({ app, cliente }: { app: Contexto; cliente: Saldos & { id: number; nome: string } }) {
  return <Botao titulo="Realizar cobrança" tipo="whatsapp"
    disabled={centavos(cliente.saldo) === 0n || app.cobrando || Boolean(app.rascunho)}
    onPress={() => app.abrir('cobranca', 'Prévia da cobrança', { clienteId: cliente.id, nome: cliente.nome })} />;
}

export function Cobranca({ app, clienteId, nome }: PropsTela & Paginas['cobranca']) {
  const recurso = useDados<PreviaCobranca>(app.requisitar, '/clientes/' + clienteId + '/cobranca', app.versao);
  const previa = recurso.dados;
  return <Estado recurso={recurso}>{previa && <>
    <Text style={estilo.subtitulo}>{nome} · {reais(previa.valorTotal)}</Text>
    <Texto suave>WhatsApp {telefoneEditavel(previa.telefone)}</Texto>
    <View style={estilo.painel}><Texto>{previa.mensagem}</Texto></View>
    <Texto suave>A cobrança só entra no histórico depois que você confirmar o envio.</Texto>
    <Botao titulo={app.cobrando ? 'Preparando…' : 'Abrir no WhatsApp'} tipo="whatsapp" disabled={app.cobrando || Boolean(app.rascunho)}
      onPress={() => app.cobrar(previa, nome)} />
  </>}</Estado>;
}

export function Clientes({ app }: PropsTela) {
  const [busca, definirBusca] = useState('');
  const recurso = useDados<ClienteLista[]>(app.requisitar, '/clientes?busca=' + encodeURIComponent(useAtraso(busca)), app.versao);
  return <ScrollView contentContainerStyle={estilo.pagina} keyboardShouldPersistTaps="handled">
    <Campo rotulo="Buscar por cliente ou animal" value={busca} onChangeText={definirBusca} />
    <View style={estilo.linha}>
      <Botao titulo="Novo cliente" icone="mais" onPress={() => app.abrir('cadastro', 'Novo cliente', { tipo: 'cliente' })} />
      <Botao titulo="Ranking" icone="posicao" tipo="leve" onPress={() => app.abrir('ranking', 'Ranking de clientes')} />
    </View>
    <Estado recurso={recurso} vazio={recurso.dados?.length === 0 && 'Nenhum cliente encontrado.'}>
      {recurso.dados?.map(cliente => <View key={cliente.id} style={estilo.painel}>
        <View style={{ flexDirection: 'row', gap: 12, justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text style={estilo.subtitulo}>{cliente.nome}</Text>
            <Texto suave>{contar(cliente._count.animais, 'animal', 'animais')}</Texto>
          </View>
          <SaldoLateral saldo={cliente.saldo} />
        </View>
        <View style={estilo.linha}>
          <Botao titulo="Abrir perfil" rotulo={'Abrir perfil de ' + cliente.nome} tipo="leve" onPress={() => app.abrir('perfil', cliente.nome, { id: cliente.id })} />
          {centavos(cliente.saldo) > 0n && <Cobrar app={app} cliente={cliente} />}
        </View>
      </View>)}
    </Estado>
  </ScrollView>;
}

function Frequencia({ historico }: { historico: HistoricoVisitas }) {
  return <>
    <Texto>{historico.mes} neste mês · {historico.ano} neste ano · {historico.total} no total</Texto>
    {Object.entries(historico.porAno).sort().reverse().map(([ano, total]) => <Texto suave key={ano}>{ano}: {total} visitas</Texto>)}
    {Object.entries(historico.porMes).sort().reverse().map(([mes, total]) => {
      const [ano, numero] = mes.split('-');
      return <Texto suave key={mes}>{numero}/{ano}: {total} visitas</Texto>;
    })}
    {!historico.visitas.length && <Texto suave>Nenhuma visita concluída neste período.</Texto>}
    {historico.visitas.map(visita => <View key={visita.id} style={estilo.painel}>
      <Texto>{dataHora(visita.entregueEm)} · {visita.animal.nome} · {reais(visita.valorFinal)}</Texto>
      <Texto suave>{visita.servicos.map(servico => servico.nomeServicoSnapshot).join(', ')}</Texto>
    </View>)}
  </>;
}

export function Historico({ app, rota }: PropsTela & Paginas['historico']) {
  const [inicio, definirInicio] = useState('');
  const [fim, definirFim] = useState('');
  const [consulta, definirConsulta] = useState('');
  const [erro, definirErro] = useState('');
  const recurso = useDados<HistoricoVisitas>(app.requisitar, rota + consulta, app.versao);
  return <>
    <View style={estilo.linha}>
      <Campo rotulo="De (DD/MM/AAAA)" value={inicio} onChangeText={definirInicio} keyboardType="number-pad" mascara={mascaraData} />
      <Campo rotulo="Até (DD/MM/AAAA)" value={fim} onChangeText={definirFim} keyboardType="number-pad" mascara={mascaraData} />
      <Botao titulo="Filtrar visitas" tipo="leve" onPress={() => {
        try {
          const filtros: string[] = [];
          if (inicio.trim()) filtros.push('inicio=' + dataISO(inicio));
          if (fim.trim()) filtros.push('fim=' + dataISO(fim));
          definirErro('');
          definirConsulta(filtros.length ? '?' + filtros.join('&') : '');
        } catch (falha) {
          definirErro(mensagemDaFalha(falha));
        }
      }} />
    </View>
    <Erro mensagem={erro} />
    <Estado recurso={recurso}>{recurso.dados && <Frequencia historico={recurso.dados} />}</Estado>
  </>;
}

function Ajustes({ ajustes }: { ajustes: Ajuste[] }) {
  return ajustes.map(ajuste => <Texto key={ajuste.id} suave>
    {dataHora(ajuste.createdAt)} · {reais(ajuste.valorAnterior)} → {reais(ajuste.valorPosterior)} · {ajuste.motivo}
  </Texto>);
}

function Financeiro({ app, clienteId }: PropsTela & { clienteId: number }) {
  const rota = '/clientes/' + clienteId;
  const recurso = useDados<Extrato>(app.requisitar, rota + '/financeiro', app.versao);
  const financeiro = recurso.dados;
  if (!financeiro) return <Estado recurso={recurso} />;

  function abrirFinanceiro(nome: string, caminho: string, metodo: 'POST' | 'PATCH',
    props?: Pick<Paginas['financeiro'], 'inicial' | 'correcao'>) {
    app.abrir('financeiro', nome, { rota: caminho, metodo, titulo: nome, ...props });
  }

  return <>
    <View style={estilo.linha}>
      <Botao titulo="Registrar pagamento" disabled={centavos(financeiro.saldo) === 0n}
        onPress={() => abrirFinanceiro('Registrar pagamento', rota + '/pagamentos', 'POST')} />
      <Botao titulo="Registrar compensação" tipo="leve" disabled={centavos(financeiro.saldo) === 0n}
        onPress={() => abrirFinanceiro('Registrar compensação', rota + '/compensacoes', 'POST')} />
    </View>
    <Texto suave>Pagamentos e compensações abatem primeiro as dívidas mais antigas.</Texto>
    <Text style={estilo.subtitulo}>Dívidas</Text>
    {!financeiro.dividas.length && <Texto suave>Nenhum atendimento finalizado.</Texto>}
    {financeiro.dividas.map(divida => <View key={divida.id} style={estilo.painel}>
      <Texto>{divida.atendimento.animal.nome} · {dataHora(divida.atendimento.entregueEm)}</Texto>
      <Texto suave>{divida.atendimento.servicos.map(servico => servico.nomeServicoSnapshot).join(', ')}</Texto>
      <Texto>{rotulos[divida.statusPagamento]} · Saldo {reais(divida.saldo)}</Texto>
      <Texto suave>Valor atual {reais(divida.valorAtual)} · Abatimentos {reais(divida.abatido)}</Texto>
      {centavos(divida.saldo) > 0n && <Texto suave>{centavos(divida.saldoNaoCobrado) > 0n ? reais(divida.saldoNaoCobrado) + ' ainda não cobrado' : 'Cobrado'}</Texto>}
      {divida.abatimentos.map(item => <Texto suave key={item.id}>
        {rotulos[item.movimentacao.tipo]} · {reais(item.valor)} · {dataHora(item.createdAt)}
      </Texto>)}
      <Ajustes ajustes={divida.ajustes} />
      <Botao titulo="Corrigir valor final" tipo="leve" onPress={() =>
        abrirFinanceiro('Corrigir valor final', '/dividas/' + divida.id, 'PATCH', { inicial: divida.valorAtual, correcao: true })} />
    </View>)}
    <Text style={estilo.subtitulo}>Movimentações</Text>
    {!financeiro.movimentacoes.length && <Texto suave>Nenhuma movimentação registrada.</Texto>}
    {financeiro.movimentacoes.map(item => <View key={item.id} style={estilo.painel}>
      <Texto>{rotulos[item.tipo]} · {reais(item.valor)} · {dataHora(item.createdAt)}</Texto>
      {item.observacoes && <Texto suave>{item.observacoes}</Texto>}
      {item.referenciaOriginalId && <Texto suave>Substitui a movimentação #{item.referenciaOriginalId}.</Texto>}
      {item.abatimentos.map(abatimento => <Texto suave key={abatimento.id}>
        Dívida #{abatimento.dividaId} · {reais(abatimento.valor)}
      </Texto>)}
      <Ajustes ajustes={item.ajustes} />
      {item.estornadaEm
        ? <Texto suave>Estornada em {dataHora(item.estornadaEm)}</Texto>
        : <Botao titulo="Corrigir ou estornar" tipo="leve" onPress={() =>
          abrirFinanceiro('Corrigir ou estornar', '/movimentacoes/' + item.id, 'PATCH', { inicial: item.valor, correcao: true })} />}
    </View>)}
    <Text style={estilo.subtitulo}>Cobranças confirmadas</Text>
    {!financeiro.cobrancas.length && <Texto suave>Nenhuma cobrança confirmada.</Texto>}
    {financeiro.cobrancas.map(cobranca => <View key={cobranca.id} style={estilo.painel}>
      <Texto>{dataHora(cobranca.confirmadaEm)} · {reais(cobranca.valorTotal)}</Texto>
      <Texto suave>{cobranca.mensagem}</Texto>
    </View>)}
  </>;
}

export function Perfil({ app, id }: PropsTela & Paginas['perfil']) {
  const rota = '/clientes/' + id;
  const recurso = useDados<ClientePerfil>(app.requisitar, rota, app.versao);
  const cliente = recurso.dados;
  return <Estado recurso={recurso}>{cliente && <>
    <View style={estilo.painel}>
      <Texto>{cliente.endereco}</Texto>
      <Texto suave>WhatsApp {telefoneEditavel(cliente.telefone)}</Texto>
      {cliente.observacoes && <Texto suave>{cliente.observacoes}</Texto>}
      <Saldo cliente={cliente} />
      <View style={estilo.linha}>
        <Botao titulo="Editar cliente" tipo="leve" onPress={() => app.abrir('cadastro', 'Editar cliente', { tipo: 'cliente', inicial: cliente })} />
        <Cobrar app={app} cliente={cliente} />
      </View>
    </View>
    <Text style={estilo.subtitulo}>Animais</Text>
    {!cliente.animais.length && <Texto suave>Nenhum animal cadastrado.</Texto>}
    {!!cliente.animais.length && <Grupo>{cliente.animais.map(animal => <Item key={animal.id} titulo={animal.nome}
      descricao={[animal.porte, animal.raca].filter(Boolean).join(', ')} figura={<RostoPet especie={animal.especie} tamanho={44} />}
      onPress={() => app.abrir('animal', animal.nome, { id: animal.id })} />)}</Grupo>}
    <Botao titulo="Cadastrar animal" icone="mais" tipo="leve" onPress={() => app.abrir('cadastro', 'Cadastrar animal', { tipo: 'animal', clienteId: id })} />
    <Botao titulo="Histórico do cliente" tipo="leve" onPress={() => app.abrir('historico', 'Histórico do cliente', { rota: rota + '/historico' })} />
    <Financeiro app={app} clienteId={id} />
  </>}</Estado>;
}

export function Animal({ app, id }: PropsTela & Paginas['animal']) {
  const rota = '/animais/' + id;
  const recurso = useDados<AnimalComTutor>(app.requisitar, rota, app.versao);
  const animal = recurso.dados;
  return <Estado recurso={recurso}>{animal && <>
    <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
      <RostoPet especie={animal.especie} tamanho={92} />
      <View style={{ flex: 1 }}>
        <Texto>Tutor: {animal.cliente.nome}</Texto>
        <Texto>Porte: {animal.porte}</Texto>
        {animal.raca && <Texto>Raça: {animal.raca}</Texto>}
      </View>
    </View>
    {animal.observacoes && <Texto suave>{animal.observacoes}</Texto>}
    <Botao titulo="Editar animal" tipo="leve" onPress={() => app.abrir('cadastro', 'Editar animal', { tipo: 'animal', inicial: animal })} />
    <Text style={estilo.subtitulo}>Visitas concluídas</Text>
    <Historico app={app} rota={rota + '/historico'} />
  </>}</Estado>;
}

export function Servicos({ app }: PropsTela) {
  const recurso = useDados<Servico[]>(app.requisitar, '/servicos', app.versao);
  return <>
    <Botao titulo="Novo serviço" onPress={() => app.abrir('servico', 'Novo serviço')} />
    <Estado recurso={recurso} vazio={recurso.dados?.length === 0 && 'Nenhum serviço cadastrado.'}>
      {recurso.dados?.map(servico => <View key={servico.id} style={estilo.painel}>
        <Texto>{servico.nome} · {servico.ativo ? 'Ativo' : 'Desativado'}</Texto>
        <Botao titulo="Editar serviço" tipo="leve" onPress={() => app.abrir('servico', 'Editar serviço', { servico })} />
      </View>)}
    </Estado>
  </>;
}

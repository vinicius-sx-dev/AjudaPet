import { useState } from 'react';
import { Text, View } from 'react-native';
import { Botao, Campo, Erro, Estado, Medida, Texto, estilo, useAtraso, useDados, useEnvio } from './ui';
import { contar, reais, dataHora } from './formatos';
import type { Alerta, Cursor, FaixaAtraso, Paginas, PropsTela, RelatorioAtraso, RelatorioDiario } from './tipos';

const filtros: [string, string][] = [['VENCIDO', 'Vencido'], ['INADIMPLENTE', '7 dias ou mais'], ['A_VENCER', 'A vencer'], ['QUITADO', 'Quitado']];
const faixas: [FaixaAtraso, string][] = [
  ['receber', 'A receber'], ['aVencer', 'A vencer'], ['vencido', 'Vencido'], ['inadimplente', '7 dias ou mais']
];
const dataBR = (data: string): string => data.slice(0, 10).split('-').reverse().join('/');

export function Inadimplencia({ app, id, data }: PropsTela & Paginas['inadimplencia']) {
  const [filtro, definirFiltro] = useState(id ? '' : 'VENCIDO');
  const [busca, definirBusca] = useState('');
  const [pagina, definirPagina] = useState(1);
  const [faixa, definirFaixa] = useState('');
  const [ordem, definirOrdem] = useState('saldo');
  const termo = useAtraso(busca.trim());
  const rota = '/gestao/inadimplencia' + (id ? '/clientes/' + id : '') + '?pagina=' + pagina +
    (data ? '&data=' + data : '') + (filtro ? '&filtro=' + filtro : '') + (faixa ? '&faixa=' + encodeURIComponent(faixa) : '') +
    '&ordem=' + ordem + (termo ? '&busca=' + encodeURIComponent(termo) : '');
  const recurso = useDados<RelatorioAtraso>(app.requisitar, rota, app.versao);
  const dados = recurso.dados;
  return <>
    {!id && <>
      <Campo rotulo="Buscar tutor ou pet" value={busca} onChangeText={valor => { definirBusca(valor); definirPagina(1); }} />
      <View style={estilo.linha}>{filtros.map(([chave, titulo]) =>
        <Botao key={chave} titulo={titulo} tipo="leve" selecionado={filtro === chave}
          onPress={() => { definirFiltro(chave); definirFaixa(''); definirPagina(1); }} />)}</View>
      {['VENCIDO', 'INADIMPLENTE'].includes(filtro) && <View style={estilo.linha}>
        {['', '1-6', '7-14', '15-30', '31+'].map(valor => <Botao key={valor} titulo={valor ? valor + ' dias' : 'Todas as faixas'}
          tipo="leve" selecionado={faixa === valor}
          onPress={() => { definirFaixa(valor); definirPagina(1); }} />)}
      </View>}
      <Botao tipo="leve" titulo={ordem === 'saldo' ? 'Ordenar por maior atraso' : 'Ordenar por maior saldo'}
        onPress={() => { definirOrdem(ordem === 'saldo' ? 'atraso' : 'saldo'); definirPagina(1); }} />
      <Botao titulo="Relatórios diários" tipo="leve" onPress={() => app.abrir('relatoriosInadimplencia', 'Relatórios diários')} />
    </>}
    <Estado recurso={recurso}>
      {dados && <>
        <View style={estilo.painel}>
          <Texto suave>Corte em {dataHora(dados.corte)}</Texto>
          {faixas.map(([chave, rotulo]) => <Medida key={chave} rotulo={rotulo} valor={reais(dados.resumo[chave].saldo)} forte={chave === 'receber'} />)}
          <Texto suave>{contar(dados.resumo.filtrado.clientes, 'cliente', 'clientes')}, {contar(dados.resumo.filtrado.atendimentos, 'atendimento', 'atendimentos')}, {contar(dados.resumo.filtrado.pets, 'pet', 'pets')}, {contar(dados.resumo.filtrado.servicos, 'serviço', 'serviços')}</Texto>
        </View>
        {!dados.itens.length && <Texto suave>Nenhuma dívida nesta seleção.</Texto>}
        {dados.itens.map(item => <View key={item.id} style={estilo.painel}>
          <Text style={estilo.subtitulo}>{item.nome}</Text>
          <Texto suave>{contar(item.atendimentos, 'atendimento', 'atendimentos')}, maior atraso de {contar(item.dias, 'dia', 'dias')}</Texto>
          <Medida rotulo="Vencido" valor={reais(item.saldoVencido)} />
          {!id && <Botao titulo="Detalhar dívidas" tipo="leve" onPress={() => app.abrir('inadimplencia', item.nome, { id: item.id, data })} />}
          {id && <>
            {item.dividas.map(divida => <View key={divida.id} style={estilo.painel}>
              <Texto>{divida.pet.nome} · {divida.servicos.join(', ')}</Texto>
              <Texto>Vencimento {dataBR(divida.vencimento)} · Saldo {reais(divida.saldo)}</Texto>
              <Texto suave>Valor {reais(divida.valor)} · Pago {reais(divida.pagamentos)} · Compensado {reais(divida.compensacoes)}</Texto>
              <Texto suave>{divida.cobrada ? 'Cobrança confirmada' : 'Sem cobrança confirmada'}</Texto>
            </View>)}
            <Botao titulo="Ver cliente" tipo="leve" onPress={() => app.abrir('perfil', item.nome, { id: item.id })} />
            {!data && Number(item.saldo) > 0 && <>
              <Botao titulo="Registrar pagamento" onPress={() => app.abrir('financeiro', 'Registrar pagamento', {
                titulo: 'Registrar pagamento', rota: '/clientes/' + item.id + '/pagamentos', metodo: 'POST'
              })} />
              <Botao titulo="Preparar cobrança" tipo="leve" disabled={app.cobrando || Boolean(app.rascunho)}
                onPress={() => app.abrir('cobranca', 'Prévia da cobrança', { clienteId: item.id, nome: item.nome })} />
            </>}
          </>}
        </View>)}
        {dados.total > 20 && <View style={estilo.linha}>
          <Botao titulo="Anterior" tipo="leve" disabled={pagina === 1} onPress={() => definirPagina(pagina - 1)} />
          <Texto>Página {pagina} de {Math.ceil(dados.total / 20)}</Texto>
          <Botao titulo="Próxima" tipo="leve" disabled={pagina * 20 >= dados.total} onPress={() => definirPagina(pagina + 1)} />
        </View>}
      </>}
    </Estado>
  </>;
}

export function RelatoriosInadimplencia({ app }: PropsTela) {
  const [cursores, definirCursores] = useState<(Cursor | null)[]>([null]);
  const [selecionado, selecionar] = useState<RelatorioDiario | null>(null);
  const detalhe = useDados<RelatorioDiario>(app.requisitar, selecionado && '/gestao/inadimplencia/relatorios/' +
    selecionado.dataLocal.slice(0, 10) + '?' + new URLSearchParams({ versao: selecionado.versaoPolitica }), app.versao);
  const cursor = cursores.at(-1);
  const query = new URLSearchParams({ formato: 'cursor',
    ...(cursor && { antes: cursor.data, versao: cursor.versao }) });
  const recurso = useDados<{ itens: RelatorioDiario[]; proximo: Cursor | null }>(app.requisitar, '/gestao/inadimplencia/relatorios?' + query, app.versao);
  const proximo = recurso.dados?.proximo;
  const salvo = detalhe.dados;
  if (selecionado) return <>
    <Botao titulo="Voltar ao histórico" tipo="leve" onPress={() => selecionar(null)} />
    <Estado recurso={detalhe}>
      {salvo && <>
        <Texto>{dataBR(salvo.dataLocal)} · Corte {dataHora(salvo.corte)}</Texto>
        {faixas.map(([chave, rotulo]) =>
          <Texto key={chave}>{rotulo} · {reais(salvo.resumo[chave].saldo)} · {salvo.resumo[chave].clientes} clientes</Texto>)}
      </>}
    </Estado>
  </>;
  return <>
    <Estado recurso={recurso} vazio={recurso.dados?.itens.length === 0 && 'Nenhum relatório diário gerado.'}>
      {recurso.dados?.itens.map(item => <View key={item.dataLocal + item.versaoPolitica} style={estilo.painel}>
        <Texto>{dataBR(item.dataLocal)} · Corte {dataHora(item.corte)}</Texto>
        <Texto>Vencido {reais(item.resumo.vencido.saldo)} · 7 dias ou mais {reais(item.resumo.inadimplente.saldo)}</Texto>
        <Botao titulo="Ver relatório" tipo="leve" onPress={() => selecionar(item)} />
      </View>)}
    </Estado>
    <Texto suave>Página {cursores.length}</Texto>
    <View style={estilo.linha}>
      <Botao titulo="Anterior" tipo="leve" disabled={!cursor}
        onPress={() => definirCursores(cursores.slice(0, -1))} />
      <Botao titulo="Próxima" tipo="leve" disabled={!proximo}
        onPress={() => proximo && definirCursores([...cursores, proximo])} />
      <Botao titulo="Atualizar" tipo="leve" onPress={recurso.recarregar} />
    </View>
  </>;
}

export function Notificacoes({ app }: PropsTela) {
  const [pagina, definirPagina] = useState(1);
  const recurso = useDados<{ itens: Alerta[]; totalNaoLidas: number }>(app.requisitar, '/notificacoes?pagina=' + pagina, app.versao);
  const envio = useEnvio(app.requisitar);
  return <>
    <Erro mensagem={envio.erro} />
    <Estado recurso={recurso} vazio={recurso.dados?.itens.length === 0 && 'Nenhum alerta nesta página.'}>
      {recurso.dados?.itens.map(item => {
        const cliente = item.divida.atendimento.animal.cliente;
        return <View key={item.id} style={estilo.painel}>
          <Texto>{cliente.nome} · Marco de {item.marco} dias</Texto>
          <Texto suave>{item.resolvidaEm ? 'Resolvido' : item.lidaEm ? 'Lido' : 'Novo'} · {dataHora(item.createdAt)}</Texto>
          <Botao titulo="Ver dívidas" tipo="leve" onPress={() => app.abrir('inadimplencia', cliente.nome, { id: cliente.id })} />
          {!item.lidaEm && <Botao titulo="Marcar como lida" tipo="leve" disabled={envio.ocupado} onPress={() => envio.executar(async enviar => {
            await enviar('/notificacoes/' + item.id + '/lida', 'PATCH');
            app.atualizar();
          })} />}
        </View>;
      })}
    </Estado>
    <View style={estilo.linha}>
      <Botao titulo="Anterior" tipo="leve" disabled={pagina === 1} onPress={() => definirPagina(pagina - 1)} />
      <Botao titulo="Próxima" tipo="leve" disabled={recurso.dados?.itens.length !== 20} onPress={() => definirPagina(pagina + 1)} />
    </View>
  </>;
}

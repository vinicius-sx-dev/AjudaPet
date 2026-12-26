import { useState, type ComponentProps } from 'react';
import { Text, View } from 'react-native';
import { Transporte } from './formularios';
import { Paginacao } from './gestao';
import { Botao, Campo, Erro, Estado, Texto, estilo, useAtraso, useDados, useEnvio } from './ui';
import type {
  AnimalResumo, Bloco, Cliente, ClienteLista, EstadoSerie, Modalidade, Ocorrencia, Pagina, Paginas, PreviaSerie, PropsTela, Serie as SerieFixa,
  SerieDetalhe, Servico
} from './tipos';
import { local, dataBR, dataHora, dataISO, dinheiro, entradaLocal, instante, mascaraData, mascaraDataHora, mascaraDinheiro, mascaraHora, reais, valorEditavel, somarDias } from './formatos';
import { ErroVisivel } from './erros';

const dias = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
type Acao = 'associar' | 'remarcar' | 'pular';
type AcaoSerie = 'pausar' | 'retomar' | 'encerrar';
const estados: Record<EstadoSerie, string> = { ATIVA: 'Ativo', PAUSADA: 'Pausado', ENCERRADA: 'Encerrado' };
const hoje = () => local().slice(0, 10);

export function Recorrencias({ app }: PropsTela) {
  const [pagina, mudarPagina] = useState(1);
  const [busca, mudarBusca] = useState('');
  const termo = useAtraso(busca.trim());
  const recurso = useDados<Pagina<SerieFixa>>(app.requisitar, '/recorrencias?pagina=' + pagina +
    (termo ? '&busca=' + encodeURIComponent(termo) : ''), app.versao);
  return <>
    <Botao titulo="Novo horário fixo" onPress={() => app.abrir('formRecorrencia', 'Novo horário fixo')} />
    <Campo rotulo="Buscar tutor ou pet" value={busca} onChangeText={texto => { mudarBusca(texto); mudarPagina(1); }} />
    <Estado recurso={recurso} vazio={recurso.dados?.total === 0 && 'Nenhum horário fixo encontrado.'}>
      {recurso.dados?.itens.map(s => <View key={s.id} style={estilo.painel}>
        <Text style={estilo.subtitulo}>{s.animal.nome} · {estados[s.estado]}</Text>
        <Texto>{s.animal.cliente.nome} · {s.diasSemana.map(d => dias[d - 1]).join(', ')}</Texto>
        <Texto>{s.horaInicio}–{s.horaFim} · {reais(s.valorPrevisto)}</Texto>
        <Botao titulo="Ver horário fixo" tipo="leve" onPress={() => app.abrir('serie', s.animal.nome, { id: s.id })} />
      </View>)}
      <Paginacao {...{ recurso, pagina, mudarPagina }} />
    </Estado>
  </>;
}

export function FormRecorrencia({ app, serie }: PropsTela & Paginas['formRecorrencia']) {
  const [busca, mudarBusca] = useState('');
  const [cliente, mudarCliente] = useState<Cliente | null>(serie?.animal.cliente ?? null);
  const [animal, mudarAnimal] = useState<AnimalResumo | null>(serie?.animal ?? null);
  const [selecao, mudarSelecao] = useState(serie?.diasSemana ?? []);
  const [inicioLocal, mudarInicio] = useState(dataBR(serie?.inicioLocal ?? hoje()));
  const [fimLocal, mudarFim] = useState(serie?.fimLocal ? dataBR(serie.fimLocal) : '');
  const [horaInicio, mudarHoraInicio] = useState(serie?.horaInicio ?? '08:00');
  const [horaFim, mudarHoraFim] = useState(serie?.horaFim ?? '09:00');
  const [valor, mudarValor] = useState(valorEditavel(serie?.valorPrevisto ?? ''));
  const [retirada, mudarRetirada] = useState<Modalidade>(serie?.modalidadeRetirada ?? 'PETSHOP');
  const [devolucao, mudarDevolucao] = useState<Modalidade>(serie?.modalidadeDevolucao ?? 'PETSHOP');
  const [observacoes, mudarObs] = useState(serie?.observacoes ?? '');
  const [servicoIds, mudarServicos] = useState(serie?.servicos.map(s => s.servicoId) ?? []);
  const [previa, definirPrevia] = useState<(PreviaSerie & { regra: object }) | null>(null);
  const termo = useAtraso(busca);
  const clientes = useDados<ClienteLista[]>(app.requisitar, cliente || previa ? null : '/clientes?busca=' + encodeURIComponent(termo), app.versao);
  const animais = useDados<AnimalResumo[]>(app.requisitar, cliente && !previa ? '/clientes/' + cliente.id + '/animais' : null, app.versao);
  const catalogo = useDados<Servico[]>(app.requisitar, previa ? null : '/servicos', app.versao);
  const envio = useEnvio(app.requisitar);
  const alternar = (lista: number[], valor: number) => lista.includes(valor) ? lista.filter(item => item !== valor) : [...lista, valor];
  const campo = (rotulo: string, value: string, onChangeText: (valor: string) => void, props?: Pick<ComponentProps<typeof Campo>, 'keyboardType' | 'mascara'>) => <Campo {...{ rotulo, value, onChangeText, ...props }} editable={!envio.ocupado} />;

  if (previa) return <>
    <Text style={estilo.subtitulo}>Prévia dos próximos horários</Text>
    <Texto>{previa.ocorrencias.length} datas na janela atual · {previa.substituir} visitas futuras a substituir · {previa.preservar} protegidas</Texto>
    {previa.ocorrencias.length === 0 && <Texto suave>Esta regra não tem datas dentro dos próximos 30 dias.</Texto>}
    {previa.ocorrencias.map(item => <View key={item.data} style={estilo.painel}>
      <Texto>{dataHora(item.inicio)} – {dataHora(item.fim)}</Texto>
      {item.preservada && <Texto suave>Atendimento preservado</Texto>}
      {item.conflito && <Erro mensagem={item.conflito} />}
    </View>)}
    {previa.ocorrencias.some(item => item.conflito) && <Texto>As datas em conflito ficarão disponíveis para resolução manual.</Texto>}
    <Erro mensagem={envio.erro} />
    <Botao titulo="Confirmar horário fixo" disabled={envio.ocupado} onPress={() => envio.executar(async enviar => {
      await enviar(serie ? '/recorrencias/' + serie.id : '/recorrencias', serie ? 'PATCH' : 'POST', {
        regra: previa.regra, hash: previa.hash, confirmar: true, ...(serie && { versao: previa.versao })
      }, true);
      app.concluir();
    })} />
    <Botao titulo="Rever dados" tipo="leve" disabled={envio.ocupado} onPress={() => definirPrevia(null)} />
  </>;

  return <>
    {cliente ? <>
      <View style={estilo.linha}>
        <Texto>{cliente.nome}</Texto>
        <Botao titulo="Trocar cliente" tipo="leve" onPress={() => { mudarCliente(null); mudarAnimal(null); }} />
      </View>
      <Estado recurso={animais} vazio={animais.dados?.length === 0 && 'Nenhum animal cadastrado.'}>
        <View style={estilo.linha}>{animais.dados?.map(pet => <Botao key={pet.id} titulo={pet.nome}
          tipo="leve" selecionado={animal?.id === pet.id} onPress={() => mudarAnimal(pet)} />)}</View>
      </Estado>
    </> : <>
      {campo('Buscar cliente ou animal', busca, mudarBusca)}
      <Estado recurso={clientes} vazio={clientes.dados?.length === 0 && 'Nenhum cliente encontrado.'}>
        <View style={estilo.linha}>{clientes.dados?.map(tutor => <Botao key={tutor.id} titulo={tutor.nome} tipo="leve"
          onPress={() => mudarCliente(tutor)} />)}</View>
      </Estado>
    </>}
    <Text style={estilo.subtitulo}>Dias da semana</Text>
    <View style={estilo.linha}>
      {dias.map((dia, i) => <Botao key={dia} titulo={dia} tipo="leve"
        selecionado={selecao.includes(i + 1)} onPress={() => mudarSelecao(alternar(selecao, i + 1))} />)}
      <Botao titulo="Todos os dias" tipo="leve" selecionado={selecao.length === 7}
        onPress={() => mudarSelecao(selecao.length === 7 ? [] : [1, 2, 3, 4, 5, 6, 7])} />
    </View>
    {campo('Data inicial (DD/MM/AAAA)', inicioLocal, mudarInicio, { keyboardType: 'number-pad', mascara: mascaraData })}
    {campo('Data final opcional (DD/MM/AAAA)', fimLocal, mudarFim, { keyboardType: 'number-pad', mascara: mascaraData })}
    {campo('Hora inicial (HH:MM)', horaInicio, mudarHoraInicio, { keyboardType: 'number-pad', mascara: mascaraHora })}
    {campo('Hora final (HH:MM)', horaFim, mudarHoraFim, { keyboardType: 'number-pad', mascara: mascaraHora })}
    {/^[0-2]\d:[0-5]\d$/.test(horaFim) && horaFim < horaInicio && <Texto suave>O horário termina no dia seguinte.</Texto>}
    <Text style={estilo.subtitulo}>Serviços</Text>
    <Estado recurso={catalogo}>
      <View style={estilo.linha}>{catalogo.dados?.filter(s => s.ativo || servicoIds.includes(s.id)).map(s => <Botao key={s.id}
        titulo={s.ativo ? s.nome : s.nome + ' (desativado)'} selecionado={servicoIds.includes(s.id)}
        tipo="leve" onPress={() => mudarServicos(alternar(servicoIds, s.id))} />)}</View>
    </Estado>
    {campo('Valor previsto (R$)', valor, mudarValor, { keyboardType: 'decimal-pad', mascara: mascaraDinheiro })}
    {campo('Observações', observacoes, mudarObs)}
    <Transporte rotulo="Quem leva o animal ao petshop?" valor={retirada} definir={mudarRetirada} ocupado={envio.ocupado} />
    <Transporte rotulo="Quem devolve ou retira o animal?" valor={devolucao} definir={mudarDevolucao} ocupado={envio.ocupado} />
    <Erro mensagem={envio.erro} />
    <Botao titulo="Gerar prévia" disabled={envio.ocupado} onPress={() => envio.executar(async enviar => {
      if (!animal || !selecao.length || !servicoIds.length) throw new ErroVisivel('Selecione o animal, os dias da semana e os serviços.');
      const regra = { animalId: animal.id, diasSemana: selecao, horaInicio: horaInicio.trim(), horaFim: horaFim.trim(),
        inicioLocal: dataISO(inicioLocal), fimLocal: fimLocal.trim() ? dataISO(fimLocal) : null, valorPrevisto: dinheiro(valor, 'valorPrevisto'),
        modalidadeRetirada: retirada, modalidadeDevolucao: devolucao, servicoIds, observacoes: observacoes.trim() };
      const resultado = await enviar<PreviaSerie>('/recorrencias/previa', 'POST', { regra, ...(serie && { serieId: serie.id }) });
      definirPrevia({ ...resultado, regra });
    })} />
  </>;
}

function Resolver({ app, serie, item, aoResolver }: PropsTela & { serie: SerieFixa; item: Ocorrencia; aoResolver: () => void }) {
  const [acao, mudarAcao] = useState<Acao | null>(null);
  const [inicio, mudarInicio] = useState(entradaLocal(item.dataOriginal + ' ' + serie.horaInicio));
  const [fim, mudarFim] = useState(entradaLocal(
    somarDias(item.dataOriginal, serie.horaFim < serie.horaInicio ? 1 : 0) + ' ' + serie.horaFim));
  const envio = useEnvio(app.requisitar);
  const agenda = useDados<Bloco[]>(app.requisitar, acao === 'associar' ? '/agenda?data=' + item.dataOriginal : null, app.versao);
  const candidatos = agenda.dados?.flatMap(b => b.atendimentos).filter(a =>
    a.animalId === serie.animalId && !a.ocorrencia && a.statusOperacional === 'AGUARDANDO');
  const confirmar = (dados: object | (() => object)) => envio.executar(async enviar => {
    const opcoes = typeof dados === 'function' ? dados() : dados;
    await enviar('/recorrencias/' + serie.id + '/ocorrencias/resolver', 'POST', { dataOriginal: item.dataOriginal, acao, ...opcoes }, true);
    aoResolver();
  });
  return <>
    <View style={estilo.linha}>{([['associar', 'Associar visita'], ['remarcar', 'Remarcar esta ocorrência'], ['pular', 'Pular data']] as [Acao, string][]).map(([valor, titulo]) =>
      <Botao key={valor} titulo={titulo} tipo="leve" selecionado={acao === valor} onPress={() => mudarAcao(valor)} />)}</View>
    {acao === 'associar' && <Estado recurso={agenda} vazio={candidatos?.length === 0 && 'Nenhuma visita manual aguardando para este pet.'}>
      {candidatos?.map(a => <Botao key={a.id} titulo={'Vincular visita #' + a.id} disabled={envio.ocupado}
        onPress={() => confirmar({ atendimentoId: a.id })} />)}
    </Estado>}
    {acao === 'remarcar' && <>
      <Campo rotulo="Novo início (DD/MM/AAAA HH:MM)" value={inicio} onChangeText={mudarInicio} keyboardType="number-pad" mascara={mascaraDataHora} />
      <Campo rotulo="Novo fim (DD/MM/AAAA HH:MM)" value={fim} onChangeText={mudarFim} keyboardType="number-pad" mascara={mascaraDataHora} />
      <Botao titulo="Confirmar novo horário" disabled={envio.ocupado}
        onPress={() => confirmar(() => ({ intervalo: { inicio: instante(inicio, 'inicio'), fim: instante(fim, 'fim') } }))} />
    </>}
    {acao === 'pular' && <Botao titulo="Confirmar que esta data será pulada" disabled={envio.ocupado} onPress={() => confirmar({})} />}
    <Erro mensagem={envio.erro} />
  </>;
}

export function Serie({ app, id }: PropsTela & Paginas['serie']) {
  const rota = '/recorrencias/' + id;
  const [pagina, mudarPagina] = useState(1);
  const recurso = useDados<SerieDetalhe>(app.requisitar, rota + '?pagina=' + pagina, app.versao);
  const envio = useEnvio(app.requisitar);
  const [acao, selecionar] = useState<AcaoSerie | null>(null);
  const [remover, definirRemover] = useState(true);
  const serie = recurso.dados;
  const rotulos = { pausar: 'Pausar', retomar: 'Retomar', encerrar: 'Encerrar' };
  return <Estado recurso={recurso}>
    {serie && <>
      <Text style={estilo.subtitulo}>{serie.animal.nome} · {estados[serie.estado]}</Text>
      <Texto>{serie.animal.cliente.nome} · {serie.diasSemana.map(d => dias[d - 1]).join(', ')} · {serie.horaInicio}–{serie.horaFim}</Texto>
      {serie.estado !== 'ENCERRADA' && <View style={estilo.linha}>
        <Botao titulo="Editar série" tipo="leve" onPress={() => app.abrir('formRecorrencia', 'Editar horário fixo', { serie })} />
        {([serie.estado === 'ATIVA' ? 'pausar' : 'retomar', 'encerrar'] as const).map(a =>
          <Botao key={a} titulo={rotulos[a]} tipo="leve" onPress={() => { selecionar(a); definirRemover(true); }} />)}
      </View>}
      {acao && <View style={estilo.painel}>
        <Texto>{acao === 'retomar' ? 'A série voltará a gerar suas próximas visitas.' : 'Escolha o que fazer com as visitas futuras ainda aguardando e sem alteração individual.'}</Texto>
        {acao !== 'retomar' && <Botao tipo="leve" titulo={remover ? 'Remover visitas elegíveis ✓' : 'Manter visitas existentes'}
          selecionado={remover} onPress={() => definirRemover(!remover)} />}
        <Botao titulo={'Confirmar ' + rotulos[acao].toLowerCase()} disabled={envio.ocupado} onPress={() => envio.executar(async enviar => {
          await enviar(rota + '/' + acao, 'POST', { versao: serie.versao, removerFuturos: acao !== 'retomar' && remover, confirmar: true }, true);
          selecionar(null);
          app.atualizar();
        })} />
        <Botao titulo="Cancelar" tipo="leve" onPress={() => selecionar(null)} />
      </View>}
      <Erro mensagem={envio.erro} />
      {!serie.ocorrencias.length && <Texto suave>Nenhuma ocorrência nesta página.</Texto>}
      {serie.ocorrencias.map(item => <View style={estilo.painel} key={item.id}>
        <Texto>{dataBR(item.dataOriginal)} · {item.estado === 'CONFLITO' ? 'Conflito' :
          item.estado === 'GERADA' ? item.excecao ? 'Ajustada individualmente' : 'Na agenda' :
          item.estado === 'IGNORADA' ? 'Pulada' : 'Aguardando geração'}</Texto>
        {item.atendimento?.bloco && <Texto suave>{dataHora(item.atendimento.bloco.inicio)}</Texto>}
        {item.motivo && <Texto suave>{item.motivo}</Texto>}
        {item.estado === 'CONFLITO' && serie.estado === 'ATIVA' &&
          <Resolver {...{ app, serie, item }} aoResolver={app.atualizar} />}
      </View>)}
      <View style={estilo.linha}>
        <Botao titulo="Ocorrências anteriores" tipo="leve" disabled={pagina === 1} onPress={() => mudarPagina(pagina - 1)} />
        <Botao titulo="Próximas ocorrências" tipo="leve" disabled={serie.ocorrencias.length < 30} onPress={() => mudarPagina(pagina + 1)} />
      </View>
    </>}
  </Estado>;
}

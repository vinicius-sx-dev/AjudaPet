import { useState, type Dispatch, type SetStateAction } from 'react';
import { Text, View } from 'react-native';
import { Botao, Campo, Erro, Estado, Texto, estilo, useAtraso, useDados, useEnvio } from './ui';
import { ErroVisivel } from './erros';
import { instante, local, dinheiro, dataHora, entradaLocal, centavos, decimal, reais } from './formatos';

import type {
  AnimalResumo, Bloco, Cliente, ClienteLista, ClientePerfil, Especie, Modalidade, Paginas, PropsCadastro, PropsTela, Servico, Teclado
} from './tipos';

type DefinicaoCampo = [nome: string, rotulo: string, teclado?: Teclado];
// O cadastro edita tutor ou animal com os mesmos campos de texto.
type Rascunho = Record<string, unknown> & { especie?: Especie | null };
type Envio = ReturnType<typeof useEnvio>;

const camposCliente: DefinicaoCampo[] = [
  ['nome', 'Nome completo'], ['telefone', 'WhatsApp com DDI e DDD', 'phone-pad'],
  ['endereco', 'Endereço de retirada'], ['observacoes', 'Observações']
];
const camposAnimal: DefinicaoCampo[] = [['nome', 'Nome'], ['porte', 'Porte'], ['raca', 'Raça'], ['observacoes', 'Observações']];

const textoDe = (dados: Rascunho, nome: string): string => String(dados[nome] ?? '');
const falhaEm = (envio: Envio | undefined, ...campos: string[]): string | undefined =>
  envio?.campo && campos.includes(envio.campo) ? envio.erro : undefined;
const falhaFora = (envio: Envio, ...campos: string[]): string | undefined =>
  envio.campo && campos.includes(envio.campo) ? undefined : envio.erro;

function Campos({ campos, valores, definir, ocupado, envio }:
  { campos: DefinicaoCampo[]; valores: Rascunho; definir: Dispatch<SetStateAction<Rascunho>>; ocupado: boolean; envio: Envio }) {
  return campos.map(([nome, rotulo, teclado]) => <Campo key={nome} erro={falhaEm(envio, nome)} rotulo={rotulo} value={textoDe(valores, nome)}
    editable={!ocupado} onChangeText={valor => definir(atual => ({ ...atual, [nome]: valor }))} keyboardType={teclado} />);
}

function recortar(dados: Rascunho, campos: DefinicaoCampo[]) {
  return Object.fromEntries(campos.map(([nome]) => [nome, dados[nome] ?? '']));
}

function animalPayload(animal: Rascunho) {
  return { ...recortar(animal, camposAnimal), raca: textoDe(animal, 'raca').trim() || null, ...(animal.especie !== undefined && { especie: animal.especie }) };
}

export function Cadastro({ app, tipo, inicial = {}, clienteId, aoSalvar, voltar }: PropsTela & PropsCadastro &
  { aoSalvar: (registro: Cliente & AnimalResumo) => void; voltar?: () => void }) {
  const [dados, definir] = useState<Rascunho>({ ...inicial });
  const envio = useEnvio(app.requisitar);
  const animal = tipo === 'animal';
  const campos = animal ? camposAnimal : camposCliente;
  const rota = animal
    ? (inicial.id ? '/animais/' + inicial.id : '/clientes/' + clienteId + '/animais')
    : '/clientes' + (inicial.id ? '/' + inicial.id : '');
  return <>
    <Campos campos={campos} valores={dados} definir={definir} ocupado={envio.ocupado} envio={envio} />
    {animal && <View style={estilo.linha}>
      <Texto>Espécie</Texto>
      {([[null, 'Não informada'], ['CAO', 'Cachorro'], ['GATO', 'Gato'], ['OUTRO', 'Outro']] as [Especie | null, string][]).map(([valor, titulo]) =>
        <Botao key={titulo} titulo={titulo} tipo={(dados.especie ?? null) === valor ? 'primario' : 'leve'}
          selecionado={(dados.especie ?? null) === valor} disabled={envio.ocupado}
          onPress={() => definir(atual => ({ ...atual, especie: valor }))} />)}
    </View>}
    <Erro mensagem={falhaFora(envio, ...campos.map(([nome]) => nome))} />
    <Botao titulo={envio.ocupado ? 'Salvando…' : 'Salvar cadastro'} disabled={envio.ocupado} onPress={() =>
      envio.executar(async enviar => {
        const registro = await enviar<Cliente & AnimalResumo>(rota, inicial.id ? 'PATCH' : 'POST', animal ? animalPayload(dados) : recortar(dados, campos), !inicial.id);
        app.atualizar();
        aoSalvar(registro);
      })
    } />
    {voltar && <Botao titulo="Voltar" tipo="leve" disabled={envio.ocupado} onPress={voltar} />}
  </>;
}

function CamposIntervalo({ inicio, fim, definirInicio, definirFim, soInicio = false, ocupado, envio }: {
  inicio: string; fim: string; definirInicio: (valor: string) => void; definirFim: (valor: string) => void;
  soInicio?: boolean; ocupado: boolean; envio: Envio;
}) {
  return <>
    <Campo erro={falhaEm(envio, 'inicio', 'novoInicio')} rotulo="Início (DD/MM/AAAA HH:MM)" value={inicio} onChangeText={definirInicio} editable={!ocupado} />
    {!soInicio && <Campo erro={falhaEm(envio, 'fim')} rotulo="Fim (DD/MM/AAAA HH:MM)" value={fim} onChangeText={definirFim} editable={!ocupado} />}
  </>;
}

export function FormBloco({ app, bloco, dia, arrasteInicio }: PropsTela & Paginas['bloco']) {
  const [inicio, definirInicio] = useState(entradaLocal(arrasteInicio ?? (bloco ? local(bloco.inicio) : dia + ' 08:00')));
  const [fim, definirFim] = useState(entradaLocal(bloco ? local(bloco.fim) : dia + ' 09:00'));
  const envio = useEnvio(app.requisitar);
  return <>
    <CamposIntervalo {...{ inicio, fim, definirInicio, definirFim }} soInicio={Boolean(arrasteInicio)} ocupado={envio.ocupado} envio={envio} />
    {arrasteInicio && <Texto suave>A duração e os atendimentos do bloco serão preservados.</Texto>}
    <Erro mensagem={falhaFora(envio, 'inicio', 'novoInicio', 'fim')} />
    <Botao titulo={envio.ocupado ? 'Salvando…' : 'Salvar bloco'} disabled={envio.ocupado} onPress={() =>
      envio.executar(async enviar => {
        await enviar('/agenda/blocos' + (bloco ? '/' + bloco.id : ''), bloco ? 'PATCH' : 'POST',
          arrasteInicio ? { novoInicio: instante(inicio, 'inicio') } : { inicio: instante(inicio, 'inicio'), fim: instante(fim, 'fim') });
        app.concluir();
      })
    } />
  </>;
}

export function Transporte({ rotulo, valor, definir, ocupado }:
  { rotulo: string; valor: Modalidade; definir: (valor: Modalidade) => void; ocupado: boolean }) {
  return <View style={{ gap: 5 }}>
    <Texto>{rotulo}</Texto>
    <View style={estilo.linha}>
      {([['PETSHOP', 'Petshop'], ['PROPRIETARIO', 'Proprietário']] as [Modalidade, string][]).map(([id, titulo]) =>
        <Botao key={id} titulo={titulo} tipo={valor === id ? 'primario' : 'leve'} selecionado={valor === id} onPress={() => definir(id)} disabled={ocupado} />
      )}
    </View>
  </View>;
}

export function FormAtendimento({ app, dia, item, bloco, clienteInicial, inicioLivre, somenteMover, recebidoInicial }:
  PropsTela & Paginas['atendimento']) {
  const [busca, definirBusca] = useState('');
  const [cliente, definirCliente] = useState<Cliente | null>(clienteInicial ?? item?.animal.cliente ?? null);
  const [animal, definirAnimal] = useState<AnimalResumo | null>(item?.animal ?? null);
  const [cadastro, definirCadastro] = useState<'cliente' | 'animal' | null>(null);
  const [blocoId, definirBloco] = useState<number | null>(inicioLivre ? null : bloco?.id ?? item?.blocoHorarioId ?? null);
  const [inicio, definirInicio] = useState(entradaLocal(inicioLivre ?? dia + ' 08:00'));
  const [fim, definirFim] = useState(entradaLocal(inicioLivre ? local(+new Date(instante(inicioLivre)) + 3600000) : dia + ' 09:00'));
  const [servicos, definirServicos] = useState(item?.servicos.map(servico => servico.servicoId) ?? []);
  const [valor, definirValor] = useState(item?.valorPrevisto ?? '');
  const [observacoes, definirObs] = useState(item?.observacoes ?? '');
  const [retirada, definirRetirada] = useState<Modalidade>(item?.modalidadeRetirada ?? 'PETSHOP');
  const [devolucao, definirDevolucao] = useState<Modalidade>(item?.modalidadeDevolucao ?? 'PETSHOP');
  const [recebido, definirRecebido] = useState(Boolean(recebidoInicial));
  const termo = useAtraso(busca);
  const clientes = useDados<ClienteLista[]>(app.requisitar, !item && !cliente && !cadastro ? '/clientes?busca=' + encodeURIComponent(termo) : null, app.versao);
  const animais = useDados<AnimalResumo[]>(app.requisitar, !item && cliente ? '/clientes/' + cliente.id + '/animais' : null, app.versao);
  const blocos = useDados<Bloco[]>(app.requisitar, '/agenda?data=' + dia, app.versao);
  const catalogo = useDados<Servico[]>(app.requisitar, somenteMover ? null : '/servicos', app.versao);
  const envio = useEnvio(app.requisitar);

  if (cadastro) {
    const fechar = () => definirCadastro(null);
    return cadastro === 'cliente'
      ? <Cadastro app={app} tipo="cliente" voltar={fechar}
        aoSalvar={registro => { definirCliente(registro); definirAnimal(null); fechar(); }} />
      : <Cadastro app={app} tipo="animal" clienteId={cliente?.id} voltar={fechar}
        aoSalvar={registro => { definirAnimal(registro); fechar(); }} />;
  }

  const ativos = catalogo.dados?.filter(servico => servico.ativo || item?.servicos.some(antigo => antigo.servicoId === servico.id));
  const ocorrencia = item?.ocorrencia;
  return <>
    {ocorrencia && <>
      <Texto suave>Somente este atendimento será alterado.</Texto>
      <Botao titulo="Abrir série para editar os futuros" tipo="leve"
        onPress={() => app.abrir('serie', 'Horário fixo', { id: ocorrencia.recorrenciaId })} />
    </>}
    {item ? <Texto>{item.animal.nome} · {item.animal.cliente.nome}</Texto> : <>
      {cliente
        ? <View style={estilo.linha}><Texto>{cliente.nome}</Texto><Botao titulo="Trocar cliente" tipo="leve" onPress={() => { definirCliente(null); definirAnimal(null); }} disabled={envio.ocupado} /></View>
        : <>
          <Campo rotulo="Buscar cliente ou animal" value={busca} onChangeText={definirBusca} />
          <Estado recurso={clientes} vazio={clientes.dados?.length === 0 && 'Nenhum cliente encontrado.'}>
            <View style={estilo.linha}>{clientes.dados?.map(registro => <Botao key={registro.id} titulo={registro.nome} tipo="leve" onPress={() => definirCliente(registro)} />)}</View>
          </Estado>
          <Botao titulo="Cadastrar cliente" tipo="leve" onPress={() => definirCadastro('cliente')} />
        </>}
      {cliente && <>
        <Texto>Animal</Texto>
        <Estado recurso={animais} vazio={animais.dados?.length === 0 && 'Nenhum animal cadastrado.'}>
          <View style={estilo.linha}>{animais.dados?.map(registro =>
            <Botao key={registro.id} titulo={registro.nome} tipo={animal?.id === registro.id ? 'primario' : 'leve'}
              selecionado={animal?.id === registro.id} onPress={() => definirAnimal(registro)} disabled={envio.ocupado} />
          )}</View>
        </Estado>
        <Botao titulo="Cadastrar animal" tipo="leve" onPress={() => definirCadastro('animal')} disabled={envio.ocupado} />
      </>}
    </>}
    <Text style={estilo.subtitulo}>Horário planejado</Text>
    <Estado recurso={blocos}>
      <View style={estilo.linha}>
        <Botao titulo="Novo intervalo" tipo={blocoId ? 'leve' : 'primario'} selecionado={!blocoId} onPress={() => definirBloco(null)} disabled={envio.ocupado} />
        {blocos.dados?.map(registro => <Botao key={registro.id} titulo={dataHora(registro.inicio) + ' – ' + dataHora(registro.fim)}
          tipo={blocoId === registro.id ? 'primario' : 'leve'} selecionado={blocoId === registro.id}
          onPress={() => definirBloco(registro.id)} disabled={envio.ocupado} />)}
      </View>
    </Estado>
    {!blocoId && <CamposIntervalo {...{ inicio, fim, definirInicio, definirFim }} ocupado={envio.ocupado} envio={envio} />}
    {!somenteMover && <>
      <Text style={estilo.subtitulo}>Serviços</Text>
      <Estado recurso={catalogo} vazio={ativos?.length === 0 && 'Cadastre ou ative um serviço nas configurações.'}>
        <View style={estilo.linha}>{ativos?.map(servico => <Botao key={servico.id}
          titulo={item?.servicos.find(antigo => antigo.servicoId === servico.id)?.nomeServicoSnapshot ?? servico.nome}
          tipo={servicos.includes(servico.id) ? 'primario' : 'leve'} selecionado={servicos.includes(servico.id)}
          onPress={() => definirServicos(atuais => atuais.includes(servico.id) ? atuais.filter(id => id !== servico.id) : [...atuais, servico.id])}
          disabled={envio.ocupado} />)}</View>
      </Estado>
      <Campo erro={falhaEm(envio, 'valorPrevisto')} rotulo="Valor previsto (R$)" value={valor} onChangeText={definirValor} keyboardType="decimal-pad" editable={!envio.ocupado} />
      <Campo rotulo="Observações" value={observacoes} onChangeText={definirObs} editable={!envio.ocupado} />
      <Transporte rotulo="Quem leva o animal ao petshop?" valor={retirada} definir={definirRetirada} ocupado={envio.ocupado} />
      <Transporte rotulo="Quem devolve ou retira o animal?" valor={devolucao} definir={definirDevolucao} ocupado={envio.ocupado} />
      {!item && <Botao titulo={recebido ? 'Já recebido ✓' : 'Ainda aguardando'} selecionado={recebido}
        tipo={recebido ? 'primario' : 'leve'} disabled={envio.ocupado} onPress={() => definirRecebido(atual => !atual)} />}
    </>}
    <Erro mensagem={falhaFora(envio, 'inicio', 'fim', 'valorPrevisto')} />
    <Botao titulo={envio.ocupado ? 'Salvando…' : somenteMover ? 'Mover atendimento' : 'Salvar atendimento'} disabled={envio.ocupado}
      onPress={() => envio.executar(async enviar => {
        if (!animal) throw new ErroVisivel('Selecione um animal.');
        const destino = blocoId ? { blocoHorarioId: blocoId } : { intervalo: { inicio: instante(inicio, 'inicio'), fim: instante(fim, 'fim') } };
        const dados = somenteMover ? destino : {
          ...destino, servicoIds: servicos, valorPrevisto: dinheiro(valor, 'valorPrevisto'),
          modalidadeRetirada: retirada, modalidadeDevolucao: devolucao, observacoes,
          ...(!item && { animalId: animal.id, clienteId: cliente?.id, statusInicial: recebido ? 'RECEBIDO' : 'AGUARDANDO' })
        };
        if (!somenteMover && !servicos.length) throw new ErroVisivel('Selecione ao menos um serviço.');
        await enviar('/atendimentos' + (item ? '/' + item.id : ''), item ? 'PATCH' : 'POST', dados, !item);
        app.concluir();
      })}
    />
  </>;
}

export function FormEntrega({ app, item }: PropsTela & Paginas['entrega']) {
  const saldo = useDados<ClientePerfil>(app.requisitar, '/clientes/' + item.animal.clienteId, app.versao);
  const [valor, definirValor] = useState(item.valorPrevisto);
  const [pagamento, definirPagamento] = useState('0,00');
  const envio = useEnvio(app.requisitar);
  const devedor = saldo.dados && centavos(saldo.dados.saldo);
  let saldoPrevisto: string | undefined;
  try {
    if (devedor !== undefined) saldoPrevisto = decimal(devedor + centavos(dinheiro(valor, 'valor')) - centavos(dinheiro(pagamento)));
  } catch {
    // Valor ainda incompleto. A validação acontece ao confirmar.
  }
  return <>
    <Texto>{item.animal.nome} · {item.animal.cliente.nome}</Texto>
    <Campo erro={falhaEm(envio, 'valorFinal')} rotulo="Valor final (R$)" value={valor} onChangeText={definirValor} keyboardType="decimal-pad" editable={!envio.ocupado} />
    <Campo erro={falhaEm(envio, 'pagamentoRecebido')} rotulo="Pagamento recebido (R$)" value={pagamento} onChangeText={definirPagamento} keyboardType="decimal-pad" editable={!envio.ocupado} />
    <Estado recurso={saldo}>{saldo.dados && <>
      <Texto>Saldo antes da entrega: {reais(saldo.dados.saldo)}</Texto>
      {saldoPrevisto && <Texto>Saldo previsto após a entrega: {reais(saldoPrevisto)}</Texto>}
      {centavos(saldo.dados.saldo) > 0n && <Texto suave>O pagamento abate as dívidas mais antigas, depois esta visita.</Texto>}
    </>}</Estado>
    <Erro mensagem={falhaFora(envio, 'valorFinal', 'pagamentoRecebido')} />
    <Botao titulo={envio.ocupado ? 'Confirmando…' : 'Confirmar entrega e registrar valores'} disabled={envio.ocupado || !saldo.dados}
      onPress={() => envio.executar(async enviar => {
        await enviar('/atendimentos/' + item.id + '/finalizar', 'POST', { valorFinal: dinheiro(valor, 'valorFinal'), pagamentoRecebido: dinheiro(pagamento, 'pagamentoRecebido') }, true);
        app.concluir();
      })}
    />
  </>;
}

export function FormFinanceiro({ app, rota, metodo, titulo, inicial = '', correcao }: PropsTela & Paginas['financeiro']) {
  const [valor, definirValor] = useState(inicial);
  const [nota, definirNota] = useState('');
  const envio = useEnvio(app.requisitar);
  return <>
    <Campo erro={falhaEm(envio, 'valor')} rotulo="Valor (R$)" value={valor} onChangeText={definirValor} keyboardType="decimal-pad" editable={!envio.ocupado} />
    <Campo erro={falhaEm(envio, 'motivo', 'observacoes')} rotulo={correcao ? 'Motivo obrigatório' : 'Observação opcional'} value={nota} onChangeText={definirNota} editable={!envio.ocupado} />
    <Erro mensagem={falhaFora(envio, 'valor', 'motivo', 'observacoes')} />
    <Botao titulo={envio.ocupado ? 'Registrando…' : titulo} disabled={envio.ocupado} onPress={() =>
      envio.executar(async enviar => {
        await enviar(rota, metodo, { valor: dinheiro(valor, 'valor'), [correcao ? 'motivo' : 'observacoes']: nota }, true);
        app.concluir();
      })
    } />
  </>;
}

export function FormServico({ app, servico }: PropsTela & Paginas['servico']) {
  const [nome, definirNome] = useState(servico?.nome ?? '');
  const [ativo, definirAtivo] = useState(servico?.ativo ?? true);
  const envio = useEnvio(app.requisitar);
  return <>
    <Campo erro={falhaEm(envio, 'nome')} rotulo="Nome do serviço" value={nome} onChangeText={definirNome} editable={!envio.ocupado} />
    <Botao titulo={ativo ? 'Ativo ✓' : 'Desativado'} tipo={ativo ? 'primario' : 'leve'} onPress={() => definirAtivo(atual => !atual)} disabled={envio.ocupado} />
    <Erro mensagem={falhaFora(envio, 'nome')} />
    <Botao titulo={envio.ocupado ? 'Salvando…' : 'Salvar serviço'} disabled={envio.ocupado} onPress={() =>
      envio.executar(async enviar => {
        await enviar('/servicos' + (servico ? '/' + servico.id : ''), servico ? 'PATCH' : 'POST', { nome, ativo });
        app.concluir();
      })
    } />
  </>;
}

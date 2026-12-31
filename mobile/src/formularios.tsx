import { useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Text, View } from 'react-native';
import { RostoPet } from './marca';
import { Botao, Campo, Erro, Estado, Grupo, Item, Medida, Texto, estilo, useAtraso, useDados, useEnvio } from './ui';
import { CamposPreco, DescontoPreco, perfilInicial, useCotacao } from './precificacao';
import { ErroVisivel } from './erros';
import { instante, local, dinheiro, dataBR, dataISO, entradaLocal, faixaHoraria, mascaraData, mascaraDinheiro, mascaraHora, mascaraTelefone, telefoneCompleto, telefoneEditavel, contar, somarDias, valorEditavel, centavos, decimal, reais } from './formatos';

import type {
  AnimalResumo, DadosPreco, PerfilPreco, Bloco, Cliente, ClienteLista, ClientePerfil, Especie, Modalidade, Paginas, PropsCadastro, PropsTela, Servico, Teclado
} from './tipos';

type DefinicaoCampo = [nome: string, rotulo: string, teclado?: Teclado, mascara?: (valor: string, anterior: string) => string];
// O cadastro edita tutor ou animal com os mesmos campos de texto.
type Rascunho = Record<string, unknown> & { especie?: Especie | null };
type Envio = ReturnType<typeof useEnvio>;

const camposCliente: DefinicaoCampo[] = [
  ['nome', 'Nome completo'], ['telefone', 'WhatsApp com DDD', 'phone-pad', mascaraTelefone],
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
  return campos.map(([nome, rotulo, teclado, mascara]) => <Campo key={nome} erro={falhaEm(envio, nome)} rotulo={rotulo} value={textoDe(valores, nome)}
    editable={!ocupado} onChangeText={valor => definir(atual => ({ ...atual, [nome]: valor }))} keyboardType={teclado} mascara={mascara} />);
}

function recortar(dados: Rascunho, campos: DefinicaoCampo[]) {
  return Object.fromEntries(campos.map(([nome]) => [nome, dados[nome] ?? '']));
}

function animalPayload(animal: Rascunho) {
  return { ...recortar(animal, camposAnimal), raca: textoDe(animal, 'raca').trim() || null, ...(animal.especie !== undefined && { especie: animal.especie }) };
}

export function Cadastro({ app, tipo, inicial = {}, clienteId, aoSalvar, voltar }: PropsTela & PropsCadastro &
  { aoSalvar: (registro: Cliente & AnimalResumo) => void; voltar?: () => void }) {
  const [dados, definir] = useState<Rascunho>(() => ({ ...inicial, ...(tipo !== 'animal' && { telefone: telefoneEditavel(textoDe({ ...inicial }, 'telefone')) }) }));
  const envio = useEnvio(app.requisitar);
  const animal = tipo === 'animal';
  const [perfilPreco, mudarPerfilPreco] = useState<PerfilPreco | null>(
    tipo === 'animal' ? (inicial as AnimalResumo).perfilPreco ?? null : null
  );
  const [combinado, mudarCombinado] = useState(() => valorEditavel((inicial as AnimalResumo).precoCombinado ?? ''));
  const campos = animal ? camposAnimal : camposCliente;
  const rota = animal
    ? (inicial.id ? '/animais/' + inicial.id : '/clientes/' + clienteId + '/animais')
    : '/clientes' + (inicial.id ? '/' + inicial.id : '');
  return <>
    <Campos campos={campos} valores={dados} definir={definir} ocupado={envio.ocupado} envio={envio} />
    {animal && <View style={estilo.linha}>
      <Texto>Espécie</Texto>
      {([[null, 'Não informada'], ['CAO', 'Cachorro'], ['GATO', 'Gato'], ['OUTRO', 'Outro']] as [Especie | null, string][]).map(([valor, titulo]) =>
        <Botao key={titulo} titulo={titulo} tipo="leve"
          selecionado={(dados.especie ?? null) === valor} disabled={envio.ocupado}
          onPress={() => definir(atual => ({ ...atual, especie: valor }))} />)}
    </View>}
    {animal && dados.especie !== 'GATO' && dados.especie !== 'OUTRO' && <Grupo titulo="Precificação do cachorro">
      {perfilPreco ? <CamposPreco dados={perfilPreco} mudar={mudarPerfilPreco} />
        : <Botao titulo="Configurar dados habituais" tipo="leve"
          onPress={() => mudarPerfilPreco(perfilInicial({ porte: textoDe(dados, 'porte') }))} />}
      <Campo rotulo="Preço combinado (R$, opcional)" value={combinado} onChangeText={mudarCombinado}
        keyboardType="decimal-pad" mascara={mascaraDinheiro} />
    </Grupo>}
    <Erro mensagem={falhaFora(envio, ...campos.map(([nome]) => nome))} />
    <Botao titulo={envio.ocupado ? 'Salvando…' : 'Salvar cadastro'} disabled={envio.ocupado} onPress={() =>
      envio.executar(async enviar => {
        const registro = await enviar<Cliente & AnimalResumo>(rota, inicial.id ? 'PATCH' : 'POST', animal ? {
          ...animalPayload(dados),
          ...(dados.especie !== 'GATO' && dados.especie !== 'OUTRO' && {
            ...(perfilPreco && { perfilPreco }),
            ...((combinado.trim() || (inicial as AnimalResumo).precoCombinado != null) && {
              precoCombinado: combinado.trim() ? dinheiro(combinado) : null
            })
          })
        }
          : { ...recortar(dados, campos), telefone: telefoneCompleto(textoDe(dados, 'telefone')) }, !inicial.id);
        app.atualizar();
        aoSalvar(registro);
      })
    } />
    {voltar && <Botao titulo="Voltar" tipo="leve" disabled={envio.ocupado} onPress={voltar} />}
  </>;
}

const horaCompleta = (hora: string): boolean => /^\d{2}:\d{2}$/.test(hora);
const minutos = (hora: string): number => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));
const comoHora = (total: number): string => String(Math.floor(total / 60) % 24).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');

function diaSeguinte(dia: string): string {
  try { return dataBR(somarDias(dataISO(dia), 1)); } catch { return dia; }
}

// Dia, início e fim separados. O fim acompanha o início para manter a duração e passa para o dia seguinte se for menor.
function CamposIntervalo({ inicio, fim, definirInicio, definirFim, soInicio = false, ocupado, envio }: {
  inicio: string; fim: string; definirInicio: (valor: string) => void; definirFim: (valor: string) => void;
  soInicio?: boolean; ocupado: boolean; envio: Envio;
}) {
  const [dia = '', de = ''] = inicio.split(' ');
  const [, ate = ''] = fim.split(' ');
  const viraODia = horaCompleta(de) && horaCompleta(ate) && ate < de;
  function mudar(novoDia: string, novoDe: string, novoAte: string) {
    definirInicio(novoDia + ' ' + novoDe);
    definirFim((horaCompleta(novoDe) && horaCompleta(novoAte) && novoAte < novoDe ? diaSeguinte(novoDia) : novoDia) + ' ' + novoAte);
  }
  function mudarInicio(valor: string) {
    const novo = mascaraHora(valor);
    // Durante a digitação o campo fica incompleto, então a duração vem do último horário válido.
    if (horaCompleta(novo) && horaCompleta(ate)) {
      const mantida = duracao.current ?? 60;
      mudar(dia, novo, comoHora(minutos(novo) + mantida));
    } else mudar(dia, novo, ate);
  }
  const duracao = useRef<number | undefined>(undefined);
  if (horaCompleta(de) && horaCompleta(ate)) duracao.current = (minutos(ate) - minutos(de) + 1440) % 1440;
  return <>
    <Campo rotulo="Dia" value={dia} keyboardType="number-pad" onChangeText={valor => mudar(mascaraData(valor), de, ate)} editable={!ocupado}
      placeholder="DD/MM/AAAA" />
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ flex: 1 }}><Campo rotulo="Início" value={de} keyboardType="number-pad" onChangeText={mudarInicio} editable={!ocupado}
        placeholder="HH:MM" selectTextOnFocus /></View>
      {!soInicio && <View style={{ flex: 1 }}><Campo rotulo="Fim" value={ate} keyboardType="number-pad"
        onChangeText={valor => mudar(dia, de, mascaraHora(valor))} editable={!ocupado} placeholder="HH:MM" selectTextOnFocus /></View>}
    </View>
    {!soInicio && viraODia && <Texto suave>Termina no dia seguinte.</Texto>}
    <Erro mensagem={falhaEm(envio, 'inicio', 'novoInicio', 'fim')} />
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
        <Botao key={id} titulo={titulo} tipo="leve" selecionado={valor === id} onPress={() => definir(id)} disabled={ocupado} />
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
  const [valor, definirValor] = useState(valorEditavel(item?.valorPrevisto ?? ''));
  const [edicaoPreco, mudarPreco] = useState<DadosPreco | null>(item?.dadosPreco ?? null);
  const [valorManual, mudarManual] = useState(item ? item.dadosPreco?.manual ?? !item.dadosPreco : false);
  const [salvarPerfil, mudarSalvarPerfil] = useState(false);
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

  const aceitaPreco = !somenteMover && animal && animal.especie !== 'GATO' && animal.especie !== 'OUTRO';
  const dadosPreco = aceitaPreco ? edicaoPreco ?? (!item && (animal.perfilPreco || animal.precoCombinado)
    ? { ...perfilInicial(animal), desconto: 0 } : null) : null;
  const { cotacao, erro: erroCotacao, carregando } = useCotacao(app, dadosPreco ? animal?.id : undefined, servicos, dadosPreco);
  const valorEmUso = !valorManual && cotacao ? valorEditavel(cotacao.sugerido) : valor;
  function escolherAnimal(registro: AnimalResumo | null) {
    definirAnimal(registro);
    mudarPreco(null);
    mudarManual(false);
    mudarSalvarPerfil(false);
    definirValor('');
  }

  if (cadastro) {
    const fechar = () => definirCadastro(null);
    return cadastro === 'cliente'
      ? <Cadastro app={app} tipo="cliente" voltar={fechar}
        aoSalvar={registro => { definirCliente(registro); escolherAnimal(null); fechar(); }} />
      : <Cadastro app={app} tipo="animal" clienteId={cliente?.id} voltar={fechar}
        aoSalvar={registro => { escolherAnimal(registro); fechar(); }} />;
  }

  const ativos = catalogo.dados?.filter(servico => servico.ativo || item?.servicos.some(antigo => antigo.servicoId === servico.id));
  const ocorrencia = item?.ocorrencia;
  return <>
    {ocorrencia && <>
      <Texto suave>Somente este atendimento será alterado.</Texto>
      <Botao titulo="Abrir série para editar os futuros" tipo="leve"
        onPress={() => app.abrir('serie', 'Horário fixo', { id: ocorrencia.recorrenciaId })} />
    </>}
    {item ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <RostoPet especie={item.animal.especie} tamanho={50} />
      <View style={{ flex: 1 }}><Text style={estilo.subtitulo}>{item.animal.nome}</Text><Texto suave>{item.animal.cliente.nome}</Texto></View>
    </View> : <>
      {cliente
        ? <View style={[estilo.linha, { justifyContent: 'space-between' }]}><Text style={estilo.subtitulo}>{cliente.nome}</Text><Botao titulo="Trocar cliente" tipo="discreto" onPress={() => { definirCliente(null); escolherAnimal(null); }} disabled={envio.ocupado} /></View>
        : <>
          <Campo rotulo="Buscar cliente ou animal" value={busca} onChangeText={definirBusca} />
          <Estado recurso={clientes} vazio={clientes.dados?.length === 0 && 'Nenhum cliente encontrado.'}>
            <Grupo>{clientes.dados?.slice(0, 6).map(registro => <Item key={registro.id} titulo={registro.nome} icone="clientes"
              descricao={contar(registro._count?.animais ?? 0, 'animal', 'animais')} onPress={() => definirCliente(registro)} />)}</Grupo>
            {(clientes.dados?.length ?? 0) > 6 && <Texto suave>Mostrando 6 de {clientes.dados?.length}. Digite o nome do tutor ou do pet para achar os outros.</Texto>}
          </Estado>
          <Botao titulo="Cadastrar cliente" icone="mais" tipo="leve" onPress={() => definirCadastro('cliente')} />
        </>}
      {cliente && <>
        <Text style={estilo.subtitulo}>Animal</Text>
        <Estado recurso={animais} vazio={animais.dados?.length === 0 && 'Nenhum animal cadastrado.'}>
          <View style={estilo.linha}>{animais.dados?.map(registro =>
            <Botao key={registro.id} titulo={registro.nome} tipo="leve"
              selecionado={animal?.id === registro.id} onPress={() => escolherAnimal(registro)} disabled={envio.ocupado} />
          )}</View>
        </Estado>
        <Botao titulo="Cadastrar animal" icone="mais" tipo="discreto" onPress={() => definirCadastro('animal')} disabled={envio.ocupado} />
      </>}
    </>}
    <Text style={estilo.subtitulo}>Horário planejado</Text>
    <Estado recurso={blocos}>
      <View style={estilo.linha}>
        <Botao titulo="Novo intervalo" tipo={blocoId ? 'leve' : 'primario'} selecionado={!blocoId} onPress={() => definirBloco(null)} disabled={envio.ocupado} />
        {blocos.dados?.map(registro => <Botao key={registro.id} titulo={faixaHoraria(registro.inicio, registro.fim, dia)}
          tipo="leve" selecionado={blocoId === registro.id}
          onPress={() => definirBloco(registro.id)} disabled={envio.ocupado} />)}
      </View>
    </Estado>
    {!blocoId && <CamposIntervalo {...{ inicio, fim, definirInicio, definirFim }} ocupado={envio.ocupado} envio={envio} />}
    {!somenteMover && <>
      <Text style={estilo.subtitulo}>Serviços</Text>
      <Estado recurso={catalogo} vazio={ativos?.length === 0 && 'Cadastre ou ative um serviço nas configurações.'}>
        <View style={estilo.linha}>{ativos?.map(servico => <Botao key={servico.id}
          titulo={item?.servicos.find(antigo => antigo.servicoId === servico.id)?.nomeServicoSnapshot ?? servico.nome}
          tipo="leve" selecionado={servicos.includes(servico.id)}
          onPress={() => definirServicos(atuais => atuais.includes(servico.id) ? atuais.filter(id => id !== servico.id) : [...atuais, servico.id])}
          disabled={envio.ocupado} />)}</View>
      </Estado>
      {aceitaPreco && (dadosPreco ? <Grupo titulo="Precificação deste atendimento">
        <CamposPreco dados={dadosPreco} mudar={perfil => mudarPreco({ ...dadosPreco, ...perfil })} />
        {!animal.precoCombinado && <DescontoPreco valor={dadosPreco.desconto}
          mudar={desconto => mudarPreco({ ...dadosPreco, desconto })} />}
        {carregando && <Texto suave>Atualizando a estimativa…</Texto>}
        <Erro mensagem={erroCotacao} />
        {cotacao && <>
          <Texto>{cotacao.combinado ? 'Preço combinado' : 'Preço sugerido'}: {reais(cotacao.sugerido)}
            {cotacao.minutos !== null && ` · ${cotacao.minutos} min`}</Texto>
          {valorManual && <Botao titulo="Usar este valor" tipo="leve" onPress={() => mudarManual(false)} />}
        </>}
        <Botao titulo={salvarPerfil ? 'Salvar como padrão ✓' : 'Salvar como padrão do cão'} tipo="leve"
          selecionado={salvarPerfil} onPress={() => mudarSalvarPerfil(atual => !atual)} />
      </Grupo> : <Botao titulo="Calcular preço do atendimento" tipo="leve" onPress={() => {
        mudarPreco({ ...perfilInicial(animal), desconto: 0 });
        mudarManual(false);
      }} />)}
      <Campo erro={falhaEm(envio, 'valorPrevisto')} rotulo="Valor previsto (R$)" value={valorEmUso} onChangeText={texto => { definirValor(texto); mudarManual(true); }}
        keyboardType="decimal-pad" mascara={mascaraDinheiro} editable={!envio.ocupado} />
      <Campo rotulo="Observações" value={observacoes} onChangeText={definirObs} editable={!envio.ocupado} />
      <Transporte rotulo="Quem leva o animal ao petshop?" valor={retirada} definir={definirRetirada} ocupado={envio.ocupado} />
      <Transporte rotulo="Quem devolve ou retira o animal?" valor={devolucao} definir={definirDevolucao} ocupado={envio.ocupado} />
      {!item && <Botao titulo={recebido ? 'Já recebido ✓' : 'Ainda aguardando'} selecionado={recebido}
        tipo="leve" disabled={envio.ocupado} onPress={() => definirRecebido(atual => !atual)} />}
    </>}
    <Erro mensagem={falhaFora(envio, 'inicio', 'fim', 'valorPrevisto')} />
    <Botao titulo={envio.ocupado ? 'Salvando…' : somenteMover ? 'Mover atendimento' : 'Salvar atendimento'} disabled={envio.ocupado}
      onPress={() => envio.executar(async enviar => {
        if (!animal) throw new ErroVisivel('Selecione um animal.');
        const destino = blocoId ? { blocoHorarioId: blocoId } : { intervalo: { inicio: instante(inicio, 'inicio'), fim: instante(fim, 'fim') } };
        if (dadosPreco && !valorManual && !cotacao) throw new ErroVisivel('Aguarde o cálculo ou informe o valor manualmente.');
        const dados = somenteMover ? destino : {
          ...destino, servicoIds: servicos, valorPrevisto: dinheiro(valorEmUso, 'valorPrevisto'),
          ...(dadosPreco && { dadosPreco: { ...dadosPreco, manual: valorManual }, salvarPerfilPreco: salvarPerfil }),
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
  const [valor, definirValor] = useState(valorEditavel(item.valorPrevisto));
  const [pagamento, definirPagamento] = useState('0,00');
  const envio = useEnvio(app.requisitar);
  const [manual, mudarManual] = useState(false);
  const dadosPreco = item.dadosPreco && !item.dadosPreco.manual ? item.dadosPreco : null;
  const { cotacao, erro, carregando } = useCotacao(app, item.animal.id, item.servicos?.map(servico => servico.servicoId) ?? [], dadosPreco);
  const valorEmUso = !manual && cotacao ? valorEditavel(cotacao.sugerido) : valor;
  const devedor = saldo.dados && centavos(saldo.dados.saldo);
  let saldoPrevisto: string | undefined;
  try {
    if (devedor !== undefined) saldoPrevisto = decimal(devedor + centavos(dinheiro(valorEmUso, 'valor')) - centavos(dinheiro(pagamento)));
  } catch {
    // Valor ainda incompleto. A validação acontece ao confirmar.
  }
  return <>
    <Text style={estilo.subtitulo}>{item.animal.nome}, de {item.animal.cliente.nome}</Text>
    {carregando && <Texto suave>Atualizando a estimativa…</Texto>}
    {erro && <>
      <Erro mensagem={erro} />
      {!manual && <Botao titulo="Manter valor previsto" tipo="leve" onPress={() => mudarManual(true)} />}
    </>}
    {cotacao && cotacao.sugerido !== item.valorPrevisto &&
      <Texto suave>Valor atualizado pelos custos atuais. Previsto anteriormente: {reais(item.valorPrevisto)}.</Texto>}
    <Campo erro={falhaEm(envio, 'valorFinal')} rotulo="Valor final (R$)" value={valorEmUso} onChangeText={texto => { definirValor(texto); mudarManual(true); }} keyboardType="decimal-pad" mascara={mascaraDinheiro} editable={!envio.ocupado} />
    <Campo erro={falhaEm(envio, 'pagamentoRecebido')} rotulo="Pagamento recebido (R$)" value={pagamento} onChangeText={definirPagamento} keyboardType="decimal-pad" mascara={mascaraDinheiro} editable={!envio.ocupado} />
    <Estado recurso={saldo}>{saldo.dados && <>
      <View style={estilo.painel}>
        <Medida rotulo="Devia antes" valor={reais(saldo.dados.saldo)} />
        {saldoPrevisto && <Medida forte rotulo="Fica devendo" valor={reais(saldoPrevisto)} />}
      </View>
      {centavos(saldo.dados.saldo) > 0n && <Texto suave>O pagamento abate as dívidas mais antigas, depois esta visita.</Texto>}
    </>}</Estado>
    <Erro mensagem={falhaFora(envio, 'valorFinal', 'pagamentoRecebido')} />
    <Botao titulo={envio.ocupado ? 'Confirmando…' : 'Confirmar entrega e registrar valores'} disabled={envio.ocupado || !saldo.dados || (!manual && (carregando || Boolean(erro)))}
      onPress={() => envio.executar(async enviar => {
        await enviar('/atendimentos/' + item.id + '/finalizar', 'POST', { valorFinal: dinheiro(valorEmUso, 'valorFinal'), pagamentoRecebido: dinheiro(pagamento, 'pagamentoRecebido') }, true);
        app.concluir();
      })}
    />
  </>;
}

export function FormFinanceiro({ app, rota, metodo, titulo, inicial = '', correcao }: PropsTela & Paginas['financeiro']) {
  const [valor, definirValor] = useState(valorEditavel(inicial));
  const [nota, definirNota] = useState('');
  const envio = useEnvio(app.requisitar);
  return <>
    <Campo erro={falhaEm(envio, 'valor')} rotulo="Valor (R$)" value={valor} onChangeText={definirValor} keyboardType="decimal-pad" mascara={mascaraDinheiro} editable={!envio.ocupado} />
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
    <Botao titulo={ativo ? 'Ativo ✓' : 'Desativado'} selecionado={ativo} tipo="leve" onPress={() => definirAtivo(atual => !atual)} disabled={envio.ocupado} />
    <Erro mensagem={falhaFora(envio, 'nome')} />
    <Botao titulo={envio.ocupado ? 'Salvando…' : 'Salvar serviço'} disabled={envio.ocupado} onPress={() =>
      envio.executar(async enviar => {
        await enviar('/servicos' + (servico ? '/' + servico.id : ''), servico ? 'PATCH' : 'POST', { nome, ativo });
        app.concluir();
      })
    } />
  </>;
}

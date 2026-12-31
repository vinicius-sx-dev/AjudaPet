// Contrato da API (docs/API.md) visto pelo aplicativo. Valores monetários chegam como texto com duas casas.
import type { ComponentProps } from 'react';
import type { TextInput } from 'react-native';
import type { Aba } from './gestos';

export type Valor = string;
export type Instante = string;
export type Status = 'AGUARDANDO' | 'RECEBIDO' | 'ENTREGUE';
export type Modalidade = 'PETSHOP' | 'PROPRIETARIO';
export type Especie = 'CAO' | 'GATO' | 'OUTRO';
export type TipoRota = 'retirada' | 'entrega';
export type Teclado = ComponentProps<typeof TextInput>['keyboardType'];

export interface Opcoes {
  token?: string | null; metodo?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; dados?: unknown; chave?: string;
  expirar?: () => void; signal?: AbortSignal; timeout?: number; aoRepetir?: () => void;
}
// O chamador declara o formato esperado da rota. A API é quem valida os dados.
export type Requisitar = <T = unknown>(rota: string, opcoes?: Opcoes) => Promise<T>;
export type Enviar = <T = unknown>(rota: string, metodo: NonNullable<Opcoes['metodo']>, dados?: unknown,
  idempotente?: boolean, opcoes?: Opcoes) => Promise<T>;

export interface Cliente { id: number; nome: string; telefone: string; endereco: string; observacoes?: string | null }
export interface Saldos { saldo: Valor; saldoNaoCobrado: Valor }
export interface ClienteLista extends Cliente, Saldos { _count: { animais: number } }
export interface PerfilPreco {
  porte: 'P' | 'M' | 'G'; lavagens: number; minutos: number | null; comportamento: string; adicional: number;
}
export interface DadosPreco extends PerfilPreco { desconto: number; manual?: boolean }
export interface AnimalResumo {
  perfilPreco?: PerfilPreco | null; precoCombinado?: Valor | null;
  id: number; clienteId: number; nome: string; porte: string; raca?: string | null; especie?: Especie | null; observacoes?: string | null;
}
export interface AnimalComTutor extends AnimalResumo { cliente: Cliente }
export interface ClientePerfil extends Cliente, Saldos { animais: AnimalResumo[] }
export interface Servico { id: number; nome: string; ativo: boolean }
export interface ServicoFeito { servicoId: number; nomeServicoSnapshot: string }
export interface Intervalo { inicio: Instante; fim: Instante }
export interface BlocoResumo extends Intervalo { id: number }

export interface Atendimento {
  id: number; animalId: number; blocoHorarioId: number; statusOperacional: Status;
  dadosPreco?: DadosPreco | null;
  valorPrevisto: Valor; valorFinal?: Valor | null; modalidadeRetirada: Modalidade; modalidadeDevolucao: Modalidade;
  observacoes?: string | null; recebidoEm?: Instante | null; entregueEm?: Instante | null; updatedAt: Instante;
  animal: AnimalComTutor; servicos: ServicoFeito[];
  ocorrencia?: { recorrenciaId: number; dataOriginal: string; excecao: boolean } | null;
}
export interface AtendimentoOperacional extends Atendimento { bloco: BlocoResumo }
export interface Bloco extends BlocoResumo { atendimentos: Atendimento[] }
export interface Conflito { motivo: string; recorrenciaId: number; recorrencia: { animal: { nome: string } } }

export interface VisitaEntregue extends Atendimento { entregueEm: Instante; valorFinal: Valor }
export interface HistoricoVisitas {
  mes: number; ano: number; total: number; porAno: Record<string, number>; porMes: Record<string, number>; visitas: VisitaEntregue[];
}

export type TipoMovimentacao = 'PAGAMENTO' | 'COMPENSACAO';
export interface Ajuste { id: number; createdAt: Instante; valorAnterior: Valor; valorPosterior: Valor; motivo: string }
export interface Divida extends Saldos {
  id: number; atendimento: VisitaEntregue; valorAtual: Valor; abatido: Valor;
  statusPagamento: 'QUITADO' | 'PENDENTE' | 'PARCIALMENTE_QUITADO';
  abatimentos: { id: number; valor: Valor; createdAt: Instante; movimentacao: { tipo: TipoMovimentacao } }[]; ajustes: Ajuste[];
}
export interface Movimentacao {
  id: number; tipo: TipoMovimentacao; valor: Valor; createdAt: Instante; observacoes?: string | null; estornadaEm?: Instante | null;
  referenciaOriginalId?: number | null; abatimentos: { id: number; dividaId: number; valor: Valor }[]; ajustes: Ajuste[];
}
export interface Extrato extends Saldos {
  dividas: Divida[]; movimentacoes: Movimentacao[];
  cobrancas: { id: number; confirmadaEm: Instante; valorTotal: Valor; mensagem: string }[];
}
export interface PreviaCobranca { clienteId: number; telefone: string; valorTotal: Valor; mensagem: string }
export interface CobrancaPreparada extends PreviaCobranca { id: number }
export interface Rascunho { id: number; clienteId: number; nome: string; valorTotal: Valor }

export interface Endereco {
  nome: string; logradouro: string; numero: string; complemento?: string; bairro?: string; municipio: string; uf: string;
  cep: string; raioKm: number; municipiosVizinhos: string[];
}
export interface ConfiguracaoBase { atual: { endereco: Endereco; placeId: string; revisao: number } | null; sugestao: string | null }

export interface Coordenadas { lat: number; lng: number }
export interface Ponto extends Partial<Coordenadas> { placeId?: string; endereco?: string }
export interface PetParada { id: number; nome: string; especie?: Especie | null; valorPrevisto?: Valor }
export interface Candidato { id: number; nome: string; endereco: string; itens: PetParada[] }
export interface Parada extends Candidato { ponto: Ponto; enderecoAlternativo?: string; pulada?: boolean; pino?: { x: number; y: number } }
export interface Trecho { endLocation?: { latLng?: { latitude: number; longitude: number } } }
export interface Trajeto { segundos?: number; metros?: number; routeToken?: string; trechos?: Trecho[]; calculadaEm?: number; paradas?: unknown[] }
export interface TrajetoServidor extends Trajeto { paradas: number[]; calculadaEm: number; revisao?: number }
export type ModoNavegacao = 'integrada' | 'externa' | 'lista';
export interface Preparacao {
  blocos: BlocoResumo[]; blocoId: number | null; clientes: Candidato[]; configurado: boolean; temBase: boolean; maxParadas: number;
  navegacao?: boolean; baseConfirmada?: boolean;
}
export interface PlanoRota {
  tipo: TipoRota; paradas: Parada[]; destino: Ponto; retorno: string; enderecoBase?: string; blocoId?: number | null;
  progresso?: { paradaId: number | null; base: boolean; continuadas: number[] };
}
export interface RegistroRota {
  id: number; status: 'ATIVA' | 'CONCLUIDA' | 'CANCELADA'; revisao: number; plano: PlanoRota;
  baseValida?: boolean; enderecosInvalidos?: number[]; modoNavegacao?: ModoNavegacao;
}
export interface PreviaRota extends PlanoRota {
  origem?: Coordenadas; metros: number; segundos: number; mapa?: string; mapaErro?: string; linha?: string; trechos?: Trecho[];
  routeToken?: string; calculadaEm: number; planoToken?: string; modoNavegacao?: ModoNavegacao;
  mapaGeral?: { centro: Coordenadas; zoom: number; pontos: Coordenadas[] };
}
export interface CalculoIndisponivel {
  paradas?: undefined; indisponiveis: { id: number; motivo: string }[]; origemErro?: string; baseErro?: string;
}
// Rota em uso no aplicativo. Sem "persistida", ela existe só neste aparelho.
export interface RotaEmUso extends PlanoRota, Partial<Pick<PreviaRota,
  'origem' | 'metros' | 'segundos' | 'mapa' | 'mapaErro' | 'linha' | 'trechos' | 'routeToken' | 'calculadaEm'>> {
  persistida?: number; revisao?: number; retomada?: boolean; baseValida?: boolean; enderecosInvalidos?: number[];
  modoNavegacao?: ModoNavegacao; posicoes?: Record<string, Ponto>;
}
export interface SituacaoPet {
  id: number; statusOperacional: Status; valorPrevisto: Valor; modalidadeRetirada: Modalidade; modalidadeDevolucao: Modalidade;
  animalId?: number; dadosPreco?: DadosPreco | null; servicos?: Pick<ServicoFeito, 'servicoId'>[];
}
export interface Destino extends Partial<Omit<Parada, 'id' | 'ponto'>> { id: number | null; nome: string; ponto: Ponto; ordem?: number }
type GrupoTransporte = { id: number; nome: string; pets: { id: number; nome: string; horario?: Instante | null }[] };
export type Transportes = Record<'retirados' | 'entregues' | 'retiradasPendentes' | 'entregasPendentes', GrupoTransporte[]>;

export interface Pagina<T> { itens: T[]; total: number; pagina: number; limite: number }
export interface ResumoPeriodo {
  previstos: number; entregas: number; recebidos: number; retiradasPetshop: number; devolucoesPetshop: number; aguardando: number;
  pendentes: { id: number; animal: string; clienteId: number }[]; pets: number; clientes: number;
  servicos: { id: number; nome: string; quantidade: number; variantes: string[] }[];
  faturado: Valor; previsao: Valor; ticketMedio: Valor | null;
  caixa: { bruto: Valor; correcaoLiquida: Valor; liquido: Valor };
  coorte: { pagamentos: Valor; compensacoes: Valor; saldo: Valor }; pagamentosNovosAntigos: Valor; realocacaoAntigas: Valor;
  contas: { saldoInicial: Valor; novasDividas: Valor; ajustes: Valor; pagamentosLiquidos: Valor; compensacoesLiquidas: Valor; saldoGeral: Valor };
  detalhes: { id: number; entregueEm: Instante; valor: Valor; saldo: Valor; servicos: ServicoFeito[];
    animal: { id: number; nome: string; clienteId: number; cliente: { nome: string } } }[];
}
export interface Fechamento { id: number; dataLocal: string; revisao: number; geradoEm: Instante; corteEm: Instante; hash: string; resumo: ResumoPeriodo }
export interface PreviaFechamento {
  dataLocal: string; corteEm: Instante; resumo: ResumoPeriodo; hash: string; retroativo: boolean; ultimo?: Fechamento | null; desatualizado?: boolean;
}
export interface BalancoSemanal {
  inicio: string; fim: string; corte: Instante; parcial: boolean; resumo: ResumoPeriodo;
  serie: { data: string; faturado: Valor; caixa: ResumoPeriodo['caixa']; entregas: number }[];
  comparacao: { base: string; faturado: Valor; caixa: Valor; variacaoFaturado: number | null; variacaoCaixa: number | null };
}
export interface Pontuacao {
  id: number; nome: string; posicao: number; score: number; visitas: number; servicos: number; saldo: Valor; atraso: boolean;
  pontosVisitas: number; pontosServicos: number; bonusPagamentos: number; penalidade: string; penalidadeArredondada: number;
  elegiveis: number; pontuais: number; diasMedios: number | null; dadosInsuficientes: boolean;
  dividasAbertas: number; dividasCompensadas: number; versaoFormula?: string;
}

interface ResumoAtraso { saldo: Valor; clientes: number; pets: number; atendimentos: number; servicos: number }
export type FaixaAtraso = 'receber' | 'aVencer' | 'vencido' | 'inadimplente';
export interface RelatorioAtraso {
  corte: Instante; total: number; resumo: Record<FaixaAtraso | 'filtrado', ResumoAtraso>;
  itens: { id: number; nome: string; saldo: Valor; saldoVencido: Valor; dias: number; atendimentos: number;
    dividas: { id: number; pet: { nome: string }; servicos: string[]; vencimento: string; saldo: Valor; valor: Valor;
      pagamentos: Valor; compensacoes: Valor; cobrada: boolean }[] }[];
}
export interface RelatorioDiario { dataLocal: string; versaoPolitica: string; corte: Instante; resumo: Record<FaixaAtraso, ResumoAtraso> }
export interface Cursor { data: string; versao: string }
export interface Alerta {
  id: number; marco: number; createdAt: Instante; lidaEm?: Instante | null; resolvidaEm?: Instante | null;
  divida: { atendimento: { animal: { cliente: { id: number; nome: string } } } };
}

export type EstadoSerie = 'ATIVA' | 'PAUSADA' | 'ENCERRADA';
export interface Serie {
  id: number; animalId: number; animal: AnimalComTutor; diasSemana: number[]; horaInicio: string; horaFim: string; inicioLocal: string;
  fimLocal?: string | null; estado: EstadoSerie; versao: number; valorPrevisto: Valor; modalidadeRetirada: Modalidade;
  modalidadeDevolucao: Modalidade; observacoes?: string | null; servicos: { servicoId: number }[];
}
export interface Ocorrencia {
  id: number; dataOriginal: string; estado: 'PENDENTE' | 'GERADA' | 'IGNORADA' | 'CONFLITO'; excecao: boolean; motivo?: string | null;
  atendimento?: { bloco: Intervalo } | null;
}
export interface SerieDetalhe extends Serie { ocorrencias: Ocorrencia[] }
export interface PreviaSerie {
  hash: string; substituir: number; preservar: number; versao: number | null;
  ocorrencias: (Intervalo & { data: string; preservada?: boolean; conflito?: string })[];
}

// Atendimento mínimo que a tela de entrega precisa, vindo da agenda ou do painel de rota.
export interface ItemEntrega {
  id: number; valorPrevisto: Valor; dadosPreco?: DadosPreco | null;
  servicos?: Pick<ServicoFeito, 'servicoId'>[];
  animal: { id?: number; nome: string; clienteId: number; cliente: { nome: string } };
}

// Telas empilháveis e os dados que cada uma exige.
export interface Paginas {
  precificacao: {}; petshop: {}; notificacoes: {}; relatoriosInadimplencia: {}; balanco: {}; ranking: {}; recorrencias: {}; servicos: {}; config: {};
  inadimplencia: { id?: number; data?: string };
  planejarRota: { tipo: TipoRota };
  transportesDia: { dia: string };
  fechar: { dia: string };
  fechamentos: { dia?: string };
  score: { id: number };
  serie: { id: number };
  formRecorrencia: { serie?: Serie };
  operacionalDia: { dia: string; mudarDia: (dia: string) => void; somenteDia: boolean };
  animal: { id: number };
  atendimento: { dia: string; item?: Atendimento; bloco?: BlocoResumo; clienteInicial?: Cliente; inicioLivre?: string;
    somenteMover?: boolean; recebidoInicial?: boolean };
  bloco: { dia: string; bloco?: BlocoResumo; arrasteInicio?: string };
  entrega: { item: ItemEntrega };
  financeiro: { rota: string; metodo: 'POST' | 'PATCH'; titulo: string; inicial?: string; correcao?: boolean };
  historico: { rota: string };
  perfil: { id: number };
  servico: { servico?: Servico };
  ajudaTopico: { id: string };
  ajudaAba: { aba: Aba };
  cobranca: { clienteId: number; nome: string };
  cadastro: PropsCadastro;
}
export type PropsCadastro =
  | { tipo: 'cliente'; inicial?: Partial<Cliente>; clienteId?: undefined }
  | { tipo: 'animal'; inicial?: Partial<AnimalResumo>; clienteId?: number };

type Argumentos<P> = {} extends P ? [props?: P] : [props: P];
export type Abrir = <T extends keyof Paginas>(tipo: T, titulo: string, ...props: Argumentos<Paginas[T]>) => void;

export interface Contexto {
  requisitar: Requisitar; versao: number; atualizar: () => void; abrir: Abrir; voltar: () => void; concluir: () => void;
  rascunho: Rascunho | null; cobrando: boolean; cobrar: (previa: PreviaCobranca, nome: string) => Promise<void>;
  atualizarRota: (registro: RegistroRota) => void; recarregarRota: (signal?: AbortSignal) => Promise<void>;
  rotaEmAndamento: boolean; rotaPendenteConsulta: boolean; erroRota: string;
  abrirMapa: () => void; irPara: (aba: Aba) => void; iniciarMapa: (rota: RotaEmUso) => void; verOperacional?: (dia: string) => void;
}
export interface PropsTela { app: Contexto }
export interface PropsAba extends PropsTela { dia: string; mudarDia: (dia: string) => void }

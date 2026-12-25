const inesperado = 'Não foi possível concluir esta ação agora. Tente novamente. Se o problema continuar, fale com o suporte.';

interface DadosErro { status?: number; campo?: string; requestId?: string }
export interface RespostaErro { codigo?: string; mensagem?: string; requestId?: string; detalhes?: { campo?: string; tipo?: string } }

class ErroVisivel extends Error {
  status?: number;
  campo?: string;
  requestId?: string;
  constructor(mensagem: string, dados?: DadosErro) {
    super(mensagem);
    Object.assign(this, dados);
  }
}

function mensagemDaFalha(erro: unknown): string {
  return erro instanceof ErroVisivel ? erro.message : inesperado;
}

const codigos: Record<string, string> = {
  AGENDA_ATUALIZADA: 'A agenda foi atualizada. Confira os horários e tente mover novamente.',
  BLOCO_PROTEGIDO: 'Um dos horários contém um atendimento finalizado e não pode ser movido.',
  TROCA_SEM_ESPACO: 'Um dos blocos não cabe no espaço disponível. Ajuste os horários antes de trocar.'
};

// A API V3 usa CONFLITO e ENTRADA_INVALIDA para causas distintas. Aceitamos aqui
// apenas mensagens conhecidas desse contrato; qualquer outra recebe o texto por status.
const mensagensV3: Record<string, string> = {
  'O intervalo se sobrepõe a um bloco da agenda.': 'Esse horário já está ocupado. Escolha outro intervalo ou adicione o animal ao bloco existente.',
  'O bloco contém atendimento entregue.': codigos.BLOCO_PROTEGIDO,
  'Este animal já está no bloco selecionado.': 'Este animal já está neste horário.',
  'Remova ou mova os atendimentos antes de excluir o bloco.': 'Remova ou mova os atendimentos antes de excluir o bloco.',
  'Selecione serviços ativos no catálogo.': 'Escolha serviços ativos no catálogo.',
  'O animal pertence a outro cliente.': 'Escolha um animal cadastrado para este cliente.',
  'Atendimento entregue só admite correção financeira.': 'Este atendimento está finalizado e permite apenas corrigir valores.',
  'Só é possível remover um animal que ainda está aguardando.': 'Só é possível remover animais que ainda estão aguardando.',
  'O atendimento já foi entregue.': 'Este animal já foi entregue.',
  'O valor da movimentação deve ser positivo.': 'Informe um valor maior que R$ 0,00.',
  'O valor informado supera o saldo devedor.': 'O valor informado é maior que a dívida restante do cliente. Confira o valor.',
  'Confirme o recebimento antes da entrega. Uma entrega concluída não pode ser repetida com outra chave.': 'Confira a situação do atendimento. Só é possível entregar um animal recebido e ainda não entregue.',
  'O novo valor é menor que os abatimentos efetivos. Corrija a movimentação primeiro.': 'Este atendimento já possui pagamentos ou compensações. Corrija esses registros antes de reduzir o valor.',
  'A movimentação já foi estornada.': 'Este registro já foi estornado. Atualize a tela para conferir.',
  'O cliente não tem saldo a cobrar.': 'Este cliente não possui valores pendentes para cobrar.',
  'O fim do período deve ser igual ou posterior ao início.': 'A data final deve ser igual ou posterior à inicial.',
  'Os dados mudaram. Abra uma nova prévia antes de fechar o dia.': 'Os dados mudaram. Atualize a prévia antes de fechar o dia.',
  'A série ou a agenda mudou. Gere uma nova prévia.': 'A série ou a agenda mudou. Volte e gere uma nova prévia.',
  'Selecione um atendimento compatível que esteja aguardando.': 'Escolha uma visita que esteja aguardando, com o mesmo horário e serviços da série.',
  'O animal já está neste bloco.': 'Este animal já está no horário escolhido.',
  'O intervalo se sobrepõe a outro bloco.': 'O intervalo se sobrepõe a outro bloco da agenda.',
  'A série usa um serviço desativado.': 'Edite a série e selecione serviços ativos.',
  'Escolha hoje ou uma data anterior.': 'Escolha hoje ou uma data anterior.',
  'Há paradas que mudaram desde a seleção. Atualize a lista de clientes.': 'Há paradas que mudaram. Atualize a lista de clientes.',
  'Data inválida.': 'Informe uma data válida.'
};

const campos: Record<string, string> = {
  nome: 'o nome', telefone: 'o WhatsApp com DDI e DDD', endereco: 'o endereço', porte: 'o porte',
  raca: 'a raça', motivo: 'o motivo da correção', observacoes: 'as observações', login: 'o identificador',
  senha: 'a senha', inicio: 'a data e hora de início', fim: 'a data e hora de término',
  novoInicio: 'a nova data e hora de início', valor: 'o valor', valorFinal: 'o valor final',
  valorPrevisto: 'o valor previsto', pagamentoRecebido: 'o pagamento recebido', servicoIds: 'os serviços',
  animalId: 'o animal', blocoHorarioId: 'o horário'
};

function erroHttp(status: number, rota: string, token?: string | null, resposta?: RespostaErro): ErroVisivel {
  let mensagem = inesperado;
  let campo: string | undefined;
  const mensagensMapas: Record<string, string> = {
    MAPAS_SEM_CONFIGURACAO: 'O Google Maps ainda não foi configurado neste servidor.',
    MAPAS_INDISPONIVEL: 'O Google Maps está indisponível. Tente novamente em instantes.',
    MAPAS_LIMITE: 'O limite de uso do Google Maps foi atingido. Os fluxos operacionais continuam disponíveis.',
    MAPAS_SEM_ROTA: 'Não há um trajeto de carro para essas paradas. Revise os endereços ou desmarque uma parada.',
    MAPAS_MUITOS_PETS: 'Divida os atendimentos em rotas menores, com até 250 pets.'
  };
  const codigo = resposta?.codigo ?? '';
  if (Object.hasOwn(mensagensMapas, codigo)) {
    mensagem = mensagensMapas[codigo];
  } else if (status === 401) {
    mensagem = token ? 'Sua sessão expirou. Entre novamente para continuar.' : 'Usuário ou senha incorretos. Confira os dados e tente novamente.';
  } else if (status === 403) {
    mensagem = 'Sua conta não tem acesso a esta ação.';
  } else if (status === 404) {
    mensagem = 'Este registro não está mais disponível. Atualize a tela e tente novamente.';
  } else if (status === 409 || status === 422) {
    const { mensagem: original = '', detalhes } = resposta ?? {};
    campo = detalhes?.campo;
    if (detalhes?.tipo === 'custom' && original.endsWith('O fim deve ser posterior ao início.')) {
      campo = 'fim';
      mensagem = 'O horário de término precisa ser depois do horário de início.';
    } else if (Object.hasOwn(codigos, codigo)) {
      mensagem = codigos[codigo];
    } else if (Object.hasOwn(mensagensV3, original)) {
      mensagem = mensagensV3[original];
    } else if (status === 422 && campo && Object.hasOwn(campos, campo)) {
      mensagem = detalhes?.tipo === 'too_small' ? `Informe ${campos[campo]}.` : `Confira ${campos[campo]} e tente novamente.`;
    } else if (status === 422) {
      mensagem = 'Confira os dados informados e tente novamente.';
    } else {
      mensagem = rota.startsWith('/agenda') ? codigos.AGENDA_ATUALIZADA : 'Os dados atuais impedem esta alteração. Atualize a tela e confira os registros.';
    }
  } else if (status === 429) {
    mensagem = 'Houve muitas tentativas. Aguarde alguns minutos e tente novamente.';
  } else if (status === 400 || status === 413) {
    mensagem = 'Confira os dados informados e tente novamente.';
  }
  return new ErroVisivel(mensagem, { status, campo, requestId: resposta?.requestId });
}

export { ErroVisivel, mensagemDaFalha, erroHttp };

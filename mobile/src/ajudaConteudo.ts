import type { ImageSourcePropType } from 'react-native';
import type { Aba } from './gestos';
import type { NomeIcone } from './marca';

export interface Passo { texto: string; imagem?: { arquivo: ImageSourcePropType; proporcao: number; descricao: string } }
export interface Topico {
  id: string; titulo: string; resumo: string; icone: NomeIcone; aba?: Aba;
  video?: { arquivo: number; capa: ImageSourcePropType; segundos: number };
  passos: Passo[]; bomSaber?: string[];
}

// Vídeos e imagens são gravados do próprio app com dados fictícios. Veja docs/AJUDA.md para refazer.
export const topicos: Topico[] = [
  {
    id: 'abas', titulo: 'Conheça o AjudaPet', resumo: 'O que fica em cada aba', icone: 'ajuda',
    passos: [
      { texto: 'As cinco abas ficam embaixo, presas na coleira. A plaquinha mostra onde você está.',
        imagem: { arquivo: require('../assets/ajuda/abas.jpg'), proporcao: 720 / 142, descricao: 'Barra inferior com as abas Agenda, Operacional, Clientes, Gestão e Ajuda. A plaquinha está na Agenda.' } },
      { texto: 'Agenda é o plano do dia: horários, blocos e quem deve vir.' },
      { texto: 'Operacional é o que está acontecendo: quem chegou, quem falta entregar e as rotas.' },
      { texto: 'Clientes guarda tutores, animais, dívidas e cobranças.' },
      { texto: 'Gestão mostra o dinheiro do dia, o balanço da semana e o fechamento.' },
      { texto: 'Botão magenta faz algo acontecer. Botão preto é o que já está escolhido.',
        imagem: { arquivo: require('../assets/ajuda/cores.jpg'), proporcao: 720 / 300, descricao: 'Botão Inclusão rápida em magenta e filtro Todos em preto, no Operacional.' } }
    ],
    bomSaber: ['Deslize para o lado para ir da Agenda ao Operacional e voltar.', 'O ponto de interrogação no topo abre a ajuda da tela em que você está.']
  },
  {
    id: 'agendar', titulo: 'Agendar um atendimento', resumo: 'Do horário livre ao bloco pronto', icone: 'agenda', aba: 'Agenda',
    video: { arquivo: require('../assets/ajuda/agendar.mp4'), capa: require('../assets/ajuda/agendar.jpg'), segundos: 24 },
    passos: [
      { texto: 'Na Agenda, escolha o dia pelas setas ou toque na data. Depois toque em Agendar no horário livre.' },
      { texto: 'Busque pelo nome do tutor ou do pet, toque no tutor e depois no animal.' },
      { texto: 'Confira o início e o fim. Digite só os números: 1300 vira 13:00.' },
      { texto: 'Marque os serviços e informe o valor previsto. Você pode mudar o valor na entrega.' },
      { texto: 'Diga quem leva e quem devolve. Isso define se o pet entra nas rotas da loja.' },
      { texto: 'Toque em Salvar atendimento.' }
    ],
    bomSaber: ['Vários pets cabem no mesmo bloco. Use Adicionar animal dentro dele.', 'Se o pet já chegou, ligue Já recebido antes de salvar.']
  },
  {
    id: 'mover', titulo: 'Mudar um horário', resumo: 'Arrastar ou editar', icone: 'arrastar', aba: 'Agenda',
    video: { arquivo: require('../assets/ajuda/mover.mp4'), capa: require('../assets/ajuda/mover.jpg'), segundos: 14 },
    passos: [
      { texto: 'Segure Arrastar no pet até o cartão levantar.' },
      { texto: 'Leve até outro bloco ou horário livre. Uma faixa embaixo diz o que vai acontecer.' },
      { texto: 'Solte para confirmar. Fora de um destino válido, tudo volta ao lugar.' },
      { texto: 'Prefere não arrastar? Toque em Editar e escolha o horário na lista.' }
    ],
    bomSaber: ['Para trocar dois blocos de lugar, solte um no centro do outro.', 'Bloco com pet já entregue não se move, para preservar o histórico.']
  },
  {
    id: 'entregar', titulo: 'Receber e entregar um pet', resumo: 'Da chegada ao pagamento', icone: 'operacional', aba: 'Operacional',
    video: { arquivo: require('../assets/ajuda/entregar.mp4'), capa: require('../assets/ajuda/entregar.jpg'), segundos: 18 },
    passos: [
      { texto: 'No Operacional, toque em Confirmar retirada ou Confirmar recebimento quando o pet estiver com você.' },
      { texto: 'Na hora de entregar, toque em Confirmar devolução ou Confirmar entrega.' },
      { texto: 'Ajuste o valor final, se mudou, e informe quanto o tutor pagou agora. Pode ser zero.' },
      { texto: 'Confira Fica devendo e confirme.',
        imagem: { arquivo: require('../assets/ajuda/devendo.jpg'), proporcao: 720 / 640, descricao: 'Tela de entrega com valor final de 80 reais, pagamento de 50 e o quadro que mostra quanto o tutor devia e quanto fica devendo.' } }
    ],
    bomSaber: ['O pagamento quita primeiro as dívidas mais antigas.', 'Pet que dormiu na loja continua aparecendo no Operacional até a entrega.']
  },
  {
    id: 'rota', titulo: 'Buscar e devolver com rota', resumo: 'Uma parada por casa', icone: 'van', aba: 'Operacional',
    video: { arquivo: require('../assets/ajuda/rota.mp4'), capa: require('../assets/ajuda/rota.jpg'), segundos: 27 },
    passos: [
      { texto: 'Toque em Buscar para retiradas ou em Devolver para entregas.' },
      { texto: 'Confira as casas incluídas e o ponto de partida. Toque em Iniciar rota e confirme a ordem.' },
      { texto: 'Toque em Iniciar navegação e siga o mapa. Ao chegar, a casa aparece com os pets para confirmar.' },
      { texto: 'Se a rota abrir no Google Maps, volte ao AjudaPet na chegada e toque em Cheguei.' },
      { texto: 'Confirme cada pet, um por um. Só passa para a loja quem você confirmar.' },
      { texto: 'Se um pet não veio, toque em Continuar com pendências. Ele segue aguardando no Operacional.' }
    ],
    bomSaber: ['Minimize o mapa para usar o resto do app. A rota continua no rodapé.', 'Antes da primeira rota, confirme o endereço do petshop nas Configurações.']
  },
  {
    id: 'cobrar', titulo: 'Cobrar pelo WhatsApp', resumo: 'Mensagem pronta com o que falta pagar', icone: 'mensagem', aba: 'Clientes',
    video: { arquivo: require('../assets/ajuda/cobrar.mp4'), capa: require('../assets/ajuda/cobrar.jpg'), segundos: 15 },
    passos: [
      { texto: 'Em Clientes, toque em Realizar cobrança no tutor que está devendo.' },
      { texto: 'Leia a mensagem. Ela lista cada atendimento em aberto e o total.' },
      { texto: 'Toque em Abrir no WhatsApp e envie por lá.' },
      { texto: 'De volta ao AjudaPet, diga se enviou. Só assim a cobrança entra no histórico.' }
    ],
    bomSaber: ['Cobrar não muda o saldo. O saldo só baixa quando você registra o pagamento.']
  },
  {
    id: 'pagamento', titulo: 'Registrar um pagamento', resumo: 'Quando o tutor paga depois', icone: 'dinheiro', aba: 'Clientes',
    video: { arquivo: require('../assets/ajuda/pagamento.mp4'), capa: require('../assets/ajuda/pagamento.jpg'), segundos: 11 },
    passos: [
      { texto: 'Em Clientes, abra o perfil do tutor e desça até Registrar pagamento.' },
      { texto: 'Informe o valor recebido e confirme. O saldo baixa na hora.' },
      { texto: 'Se errou, use Corrigir ou estornar na lista de movimentações e escreva o motivo.' }
    ],
    bomSaber: ['Compensação abate a dívida sem contar como dinheiro em caixa. Use para descontos e acertos.',
      'Se a internet cair no meio, confira o saldo antes de repetir. Um envio repetido em seguida não lança em dobro.']
  },
  {
    id: 'fixos', titulo: 'Criar um horário fixo', resumo: 'Para quem vem toda semana', icone: 'repetir', aba: 'Gestão',
    passos: [
      { texto: 'Em Gestão, abra Horários fixos e toque em Novo horário fixo.' },
      { texto: 'Escolha o tutor, o pet, os dias da semana, o horário e os serviços.',
        imagem: { arquivo: require('../assets/ajuda/fixos.jpg'), proporcao: 720 / 600, descricao: 'Formulário de horário fixo com terça e quinta escolhidas em preto.' } },
      { texto: 'Toque em Gerar prévia. O app mostra as próximas datas e avisa onde já há outro atendimento.' },
      { texto: 'Confirme. As visitas aparecem na Agenda sozinhas.' }
    ],
    bomSaber: ['Mudar uma visita na Agenda vale só para aquele dia. Para mudar todas, edite o horário fixo.']
  },
  {
    id: 'fechar', titulo: 'Fechar o dia', resumo: 'Guarde o retrato do caixa', icone: 'fechamento', aba: 'Gestão',
    passos: [
      { texto: 'No fim do Operacional, toque em Fechar o dia.' },
      { texto: 'Confira o faturado, o dinheiro que entrou e quem ainda está na loja.',
        imagem: { arquivo: require('../assets/ajuda/fechar.jpg'), proporcao: 720 / 700, descricao: 'Prévia do fechamento com faturado, ticket médio e dinheiro que entrou no dia.' } },
      { texto: 'Toque em Confirmar fechamento. O resumo fica salvo.' },
      { texto: 'Se algo mudar depois, o app avisa e você confirma uma nova revisão. A anterior continua guardada.' }
    ],
    bomSaber: ['Faturado é o valor dos serviços entregues hoje. O que entrou em caixa pode incluir dívidas antigas.']
  },
  {
    id: 'problemas', titulo: 'Quando algo não funciona', resumo: 'Internet, sessão e rota', icone: 'atraso',
    passos: [
      { texto: 'Aviso de dados desatualizados: você está vendo a última informação recebida. Toque em Atualizar agora quando a internet voltar.' },
      { texto: 'Não recebemos a confirmação: veja se a mudança aparece na tela antes de tentar de novo.' },
      { texto: 'Sessão expirada: entre de novo com a senha. O login vale por 12 horas.' },
      { texto: 'O mapa não calcula a rota: confirme retiradas e entregas direto no Operacional. Nada depende do mapa.' },
      { texto: 'Alguém mudou em outro aparelho: o app recarrega a versão atual. Confira e repita a ação, se ainda precisar.' }
    ]
  }
];

export const topicoPorId = (id: string): Topico | undefined => topicos.find(topico => topico.id === id);
export const temAjuda = (aba: Aba): boolean => topicos.some(topico => topico.aba === aba);

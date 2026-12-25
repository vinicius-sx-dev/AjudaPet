# Regras do AjudaPet MVP V3

## Cadastros e acesso

O aplicativo atende a um único petshop e uma única conta administrativa. A API valida JWT com validade de 12 horas e o aplicativo guarda a sessão no SecureStore. Um cliente tem nome, WhatsApp internacional, endereço e observações. Pode ter múltiplos animais reutilizados nos atendimentos. O vínculo do animal com o cliente é imutável, preservando a atribuição das visitas e dívidas. A busca trabalha com nome do cliente ou animal.

Banho, Tosa e Tosa higiênica são os serviços iniciais. É possível criar, editar ou desativar serviços. Cada atendimento aceita um ou mais serviços e possui um único valor manual. O atendimento guarda o nome de cada serviço na inclusão. Serviços desativados já associados continuam visíveis no histórico.

## Agenda e operação

Blocos planejados aceitam vários animais de qualquer cliente. A agenda opera em São Paulo e armazena instantes em UTC. Um bloco pode atravessar datas e o filtro diário retorna as interseções. Fins de semana e qualquer horário estão disponíveis. A sobreposição usa `inicio < outroFim && fim > outroInicio`. Intervalos consecutivos são válidos. Não existe limite comercial de duração ou capacidade.

Use as alças na agenda para mover o animal para um bloco existente ou abrir o formulário em um intervalo livre. O arraste de bloco inteiro mantém sua duração. O ajuste manual permite mudar início e fim. O aplicativo recarrega após confirmação da API. A exclusão exige confirmação e vale para animais aguardando e blocos vazios. O histórico entregue impede mover o respectivo atendimento e o seu bloco.

Ida e volta são independentes. A agenda acompanha planejamento e o operacional mostra a responsabilidade física nos estados aguardando, recebido e entregue. Confirmar retirada ou recebimento registra o instante real. O recebimento pode ocorrer antes do bloco. Um animal recebido em dia anterior continua visível no operacional de hoje. A inclusão rápida reutiliza o cliente ou cadastra outro, permite criar o animal no mesmo fluxo e pode iniciar em recebido. O encerramento acontece exclusivamente pela entrega financeira.

## Financeiro e cobrança

Uma entrega gera uma dívida, inclusive para visita de valor zero. O valor pode ser ajustado na entrega. O pagamento informado na mesma operação abate as dívidas do cliente da mais antiga à mais nova, inclusive a nova. Pagamento e compensação exigem valor positivo, limitado pelo saldo. Os valores individuais são `Decimal(12,2)` e os somatórios usam Prisma Decimal.

A correção de dívida atualiza também o valor final e exige motivo. O novo preço precisa cobrir os abatimentos efetivos. A correção de movimentação registra o estorno e, se positiva, cria outra movimentação com nova alocação FIFO. O valor zero estorna integralmente. As linhas e abatimentos originais são mantidos para auditoria.

A preparação da cobrança guarda texto, número, valor total e valor por dívida. A conversa abre via `wa.me`. A confirmação explícita vincula o snapshot original ao histórico e aceita repetição sem criar novo registro. O saldo coberto de cada dívida é derivado das cobranças confirmadas. Abatimentos e reduções de valor limitam a cobertura ao saldo remanescente, mantendo o texto e valores originais separados. Um aumento ou estorno posterior deixa descoberta a parte que voltou a ser exigível.

A frequência considera apenas atendimentos entregues, contados pela data efetiva de entrega em São Paulo. Compõem a frequência os atendimentos com vários serviços, gratuitos e pendentes de pagamento. O histórico permite filtrar a lista por datas e mantém contadores globais, mensais e anuais.

## Implementação

| Regra | Código |
| --- | --- |
| Segurança, rotas e validação | `backend/src/app.ts`, `backend/src/validacao.ts` |
| Blocos, atendimento e operacional | `backend/src/agenda.ts` |
| FIFO, correção e snapshots | `backend/src/financeiro.ts` |
| Cadastros, busca e frequência | `backend/src/cadastros.ts` |
| Transação e repetição segura | `backend/src/db.ts` |
| Telas de agenda e acompanhamento | `mobile/src/agenda.tsx` |
| Formulários e atalhos de cadastro | `mobile/src/formularios.tsx` |
| Clientes, catálogo, visitas e financeiro | `mobile/src/clientes.tsx` |
| Sessão e retorno do WhatsApp | `mobile/App.tsx`, `mobile/src/api.ts` |

As mutações usam uma transação interativa Prisma com `ReadCommitted` e bloqueiam a linha fixa do administrador com `SELECT ... FOR UPDATE` antes de consultar ou alterar os dados relevantes. Assim duas instâncias da API compartilham a mesma serialização no MySQL. A unicidade de atendimento por animal/bloco e dívida por atendimento também existe no schema. Nas operações com chave, o resultado e a assinatura do payload são persistidos na mesma transação. Uma falha reverte o registro do resultado junto com o restante.

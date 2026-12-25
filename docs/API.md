# API REST AjudaPet

Base local `http://localhost:4000`. Envie `Content-Type: application/json` em corpos JSON e `Authorization: Bearer <token>` nas rotas autenticadas. Valores monetários são strings com duas casas, como `"75.00"`. Instantes enviados à API exigem offset explícito. Respostas usam UTC. Datas de filtro representam o dia civil de São Paulo.

Respostas 200 e 201 usam `{"dados": ...}`. Exclusões retornam 204. Erros incluem código estável, mensagem e identificador da requisição, também disponível em `X-Request-Id`.

```json
{
  "erro": {
    "codigo": "CONFLITO",
    "mensagem": "O intervalo se sobrepõe a um bloco da agenda.",
    "requestId": "31a10929-78c9-4d12-a2ba-d224e17fc109",
    "detalhes": {
      "id": 4,
      "inicio": "2026-12-03T11:00:00.000Z",
      "fim": "2026-12-03T12:20:00.000Z"
    }
  }
}
```

Validação retorna 422, JSON malformado retorna 400, sessão inválida retorna 401, recurso inexistente retorna 404, conflitos de negócio retornam 409 e limite de tentativas de login retorna 429. Falhas inesperadas retornam 500 com identificador para correlação nos logs.

Envie `Idempotency-Key` (UUID recomendado, 16 a 80 caracteres alfanuméricos, hífen ou sublinhado) nas rotas marcadas como **chave**. Reenvie a mesma chave e o mesmo corpo ao repetir uma operação sem resposta. A mesma chave e outro corpo ou rota causam 409. O mobile retém a chave no SecureStore enquanto não obtém a confirmação. A API marca com `Idempotency-Replayed: true` a resposta que veio de uma operação já registrada. O mobile guarda a chave por até 15 minutos sem confirmação e a descarta em recusas 4xx, para que uma nova operação igual não seja confundida com a repetição da anterior. A confirmação de cobrança é idempotente pelo ID do snapshot. A confirmação de recebimento pode ser repetida enquanto o atendimento estiver recebido.

| Método e rota | Corpo e resultado |
| --- | --- |
| GET `/health` | Testa a conexão com MySQL, sem autenticação. |
| POST `/auth/login` | `login`, `senha`; retorna `token` e `login`. |
| GET `/auth/me` | Sessão autenticada; retorna `login`. |
| GET `/clientes?busca=nome` | Lista com quantidade de animais, saldo e saldo não cobrado. |
| POST `/clientes` **chave** | `nome`, `telefone`, `endereco`, `observacoes?`; retorna o cadastro. |
| GET / PATCH `/clientes/:id` | Perfil com animais e resumo, ou edição parcial dos campos de cadastro. |
| GET / POST `/clientes/:id/animais` | Lista ou cadastra com `nome`, `porte`, `raca?`, `observacoes?`. POST exige **chave**. |
| GET / PATCH `/animais/:id` | Detalhes ou edição parcial dos campos de cadastro. |
| GET `/animais/:id/historico`, `/clientes/:id/historico` | `inicio?`, `fim?` como AAAA-MM-DD, ambos inclusivos; retorna `mes`, `ano`, `total`, `porAno`, `porMes`, `visitas`. |
| GET / POST `/servicos` | Lista ou cria com `nome` e `ativo?`. |
| PATCH `/servicos/:id` | Edita nome ou ativa/desativa. |
| GET `/agenda?data=AAAA-MM-DD` | Lista blocos que intersectam o dia com os atendimentos. |
| POST `/agenda/blocos` | `inicio`, `fim`. |
| POST `/agenda/blocos/troca` | `dia` (AAAA-MM-DD), `adjacentes` e os dois `blocos` com `id`, `inicio`, `fim` e seus `atendimentos` (somente `id` e `statusOperacional`). Retorna os dois blocos atualizados em ordem cronológica. |
| PATCH / DELETE `/agenda/blocos/:id` | Altera `inicio` e `fim` ou move com `novoInicio` mantendo duração. DELETE exige bloco vazio. |
| POST `/atendimentos` **chave** | Cria atendimento, com destino existente ou intervalo novo. |
| PATCH / DELETE `/atendimentos/:id` | Atualiza campos editáveis ou move para destino existente/novo. DELETE exige atendimento aguardando. |
| GET `/operacional?data=AAAA-MM-DD` | Animais do dia e, na data atual, todos os recebidos ainda não entregues, inclusive de dias anteriores ou agendados para depois. |
| PATCH `/atendimentos/:id/status` | `{"status":"RECEBIDO"}`. |
| POST `/atendimentos/:id/finalizar` **chave** | `valorFinal`, `pagamentoRecebido?`; retorna atendimento, dívida, pagamento, saldo anterior e novo saldo. |
| GET `/clientes/:id/financeiro` | Dívidas, abatimentos efetivos, movimentações, ajustes, cobranças e saldo agregado. |
| POST `/clientes/:id/pagamentos`, `/clientes/:id/compensacoes` **chave** | `valor` e `observacoes?`; retorna a movimentação com abatimentos FIFO. |
| PATCH `/dividas/:id` **chave** | `valor`, `motivo`; sincroniza a dívida e o valor final do atendimento. |
| PATCH `/movimentacoes/:id` **chave** | `valor`, `motivo`; estorna a original e retorna a substituta se o valor for positivo. |
| GET `/clientes/:id/cobranca` | Prévia sem gravação. |
| POST `/clientes/:id/cobranca/preparar` | Sem corpo; cria snapshot com ID, número, mensagem, itens e valor. |
| POST `/clientes/:id/cobrancas` | `{"cobrancaId":12}`; confirma o envio informado pelo administrador. |
| GET `/clientes/:id/cobrancas` | Lista somente cobranças confirmadas. |

Os filtros diários sem `data` usam o dia atual. Os endpoints de cadastro aceitam atualizações parciais por PATCH. A criação exige os campos obrigatórios. Campo opcional aparece com `?` na tabela.

Exemplo de criação com bloco existente:

```json
{
  "animalId": 12,
  "blocoHorarioId": 4,
  "servicoIds": [1, 3],
  "valorPrevisto": "75.00",
  "modalidadeRetirada": "PETSHOP",
  "modalidadeDevolucao": "PROPRIETARIO",
  "observacoes": "Animal recebido com outro pet",
  "statusInicial": "RECEBIDO"
}
```

Para um bloco novo, substitua `blocoHorarioId` por `"intervalo":{"inicio":"2026-12-03T08:00:00-03:00","fim":"2026-12-03T09:20:00-03:00"}`. Os serviços escolhidos devem estar ativos na criação. `clienteId` é opcional e, se enviado, deve corresponder ao proprietário do animal. `statusInicial` aceita `AGUARDANDO` (padrão) ou `RECEBIDO`. Na edição, podem ser enviados valor previsto, observações, modalidades, serviços e um destino. O endpoint de edição não modifica o animal nem os campos operacionais.

Exemplo de confirmação de entrega:

```json
{"valorFinal":"80.00","pagamentoRecebido":"30.00"}
```

### Troca de horários

A API compara o estado enviado com a agenda atual sob o mesmo bloqueio das outras mutações. Horários adjacentes preservam a janela original e a folga. Horários separados trocam de início, preservando as durações e os demais blocos. O retorno 409 usa `AGENDA_ATUALIZADA` para uma prévia desatualizada, `BLOCO_PROTEGIDO` para atendimento entregue e `TROCA_SEM_ESPACO` quando a configuração final não cabe. Consulte a agenda novamente após uma falha de comunicação ou conflito.

## Gestão e horários fixos

As rotas abaixo exigem JWT. Datas são AAAA-MM-DD e usam São Paulo. Paginação começa em 1. Métodos marcados com **chave** exigem a mesma chave em tentativas após falha de rede.

| Método e rota | Requisição e resposta |
| --- | --- |
| GET `/clientes/ranking` | `busca?`, `filtro?` (`com-atraso` ou `sem-atraso`), `pagina?`, `limite?` (até 100). A posição é calculada antes dos filtros. |
| GET `/clientes/:id/score` | Pontos, componentes, visitas, serviços, dívidas abertas/compensadas, taxa de pontualidade de 0 a 1, denominador, média de dias, versão e corte do cálculo. |
| GET `/gestao/balanco-semanal?data=` | Semana da data informada, resumo, série diária, detalhes por atendimento e comparação com a semana anterior completa. |
| GET `/gestao/fechamentos?inicio=&fim=&pagina=` | Metadados das revisões, ordenadas por data e revisão decrescentes. |
| GET `/gestao/fechamentos/:data/previa` | Resumo, corte, hash, última revisão e indicador de desatualização. |
| GET `/gestao/fechamentos/:data?pagina=` | Revisões persistidas com resumo completo. |
| POST `/gestao/fechamentos/:data` **chave** | `{hash, confirmar: true}`. Hash divergente retorna 409. Mesmo conteúdo retorna a última revisão. |
| GET `/recorrencias` | `busca?`, `estado?`, `pagina?`, `limite?`. |
| GET `/recorrencias/:id?pagina=` | Série e até 30 ocorrências futuras por página. |
| GET `/recorrencias/conflitos?data=` | Conflitos abertos na data. |
| POST `/recorrencias/previa` | `{regra, serieId?}`. Retorna próximos horários, conflitos, impactos, versão e hash. |
| POST `/recorrencias` **chave** | `{regra, hash, confirmar: true}`. |
| PATCH `/recorrencias/:id` **chave** | Mesmo corpo da criação mais `versao`. |
| POST `/recorrencias/:id/pausar`, `/retomar`, `/encerrar` **chave** | `{versao, removerFuturos, confirmar: true}`. |
| POST `/recorrencias/sincronizar` **chave** | `{data}`. Aceita hoje e até 365 dias de antecedência. Considera também a véspera futura quando o horário passa da meia-noite. |
| POST `/recorrencias/:id/ocorrencias/resolver` **chave** | `{dataOriginal, acao}`. Ação `associar` exige `atendimentoId`, `remarcar` exige `intervalo` e `pular` dispensa outros campos. |

O objeto `regra` contém `animalId`, `diasSemana` ISO (1 a 7), `horaInicio`, `horaFim` (HH:MM), `inicioLocal`, `fimLocal` opcional, `servicoIds`, `valorPrevisto`, `modalidadeRetirada`, `modalidadeDevolucao` e `observacoes` opcionais. A data final é inclusiva. Hora final anterior à inicial termina no dia seguinte. Agenda e operacional seguem retornando listas nos formatos anteriores e incluem o vínculo `ocorrencia` quando presente.

## Transporte pelo petshop

Todas as rotas exigem JWT. O cálculo envia endereços selecionados e coordenadas de partida ao Google. O resultado mantém os dados do mapa apenas durante a rota na memória do aplicativo.

| Método e rota | Corpo e resultado |
| --- | --- |
| GET `/rotas/preparacao?tipo=retirada&blocoId=` | Blocos de hoje com retiradas, bloco atual selecionado se elegível e paradas agrupadas por cliente. `blocoId` é opcional na consulta. |
| GET `/rotas/preparacao?tipo=entrega` | Clientes com pets recebidos e modalidade de devolução PETSHOP, inclusive de outros blocos ou dias. |
| POST `/rotas/calcular` | `{tipo, blocoId?, origem?, clientes:[{id, endereco?}]}`. Partida e endereço alternativo aceitam texto ou objeto `{lat,lng}`. Na retirada, `blocoId` é obrigatório e o bloco precisa cruzar o dia corrente. São aceitas até 12 casas/250 pets. A resposta traz paradas ordenadas, destino final, distância, duração e uma prévia de mapa quando disponível, ou uma lista `indisponiveis` e possíveis erros na origem/base. Uma falha de imagem mantém a sequência e retorna `mapaErro`. |
| GET `/rotas/situacao?ids=1,2` | Estado operacional, modalidades e valor previsto dos atendimentos informados. |
| GET `/gestao/transportes/:data` | Clientes e pets retirados, entregues e pendentes ao corte comercial. Atualiza com os registros do Operacional. |

`especie` no cadastro de animal aceita `CAO`, `GATO`, `OUTRO` ou `null`. Cadastros anteriores preservam seus dados e usam o marcador genérico até receberem a espécie.

## Rotas V2.1

`GET /rotas/preparacao` retorna `baseConfirmada` e `navegacao`. O cálculo é autenticado e requer base validada. `POST /rotas/calcular` aceita `integrada` como preferência e retorna `modoNavegacao` e `planoToken` na prévia bem-sucedida. O modo externo pode receber mapa estático ou erro de imagem com lista utilizável.

`POST /rotas` cria a rota ativa com `planoToken` e `Idempotency-Key`. `GET /rotas/ativa` e `GET /rotas/:id` retornam o registro com `baseValida`, `enderecosInvalidos`, `modoNavegacao` e plano canônico. Planos V2 são lidos com progresso inicial implícito. O progresso e a ordem são representados no JSON existente.

| Operação | Corpo e efeito |
|---|---|
| `PATCH /rotas/:id/paradas/:parada` | `{ revisao, pulada }`. Altera a inclusão da casa e incrementa a revisão quando muda o estado. |
| `PATCH /rotas/:id/progresso` | `{ revisao, paradaId, acao }`, com `chegar` ou `continuar`. Use `null` para chegada à base. Continuar remove a casa da orientação atual e mantém pendências operacionais. |
| `POST /rotas/:id/trajeto` | `{ revisao, origem: { lat, lng } }`. Mantém a ordem e devolve estimativa atual, IDs e token quando disponível. Zero casas gera retorno direto à base. |
| `POST /rotas/:id/reotimizar` | Mesmo corpo. Reordena as pendências elegíveis e retorna o registro canônico após confirmar revisão, base e pendências. |
| `POST /rotas/:id/finalizar` e `/cancelar` | Encerra com revisão incrementada. Repete a operação no mesmo estado de forma idempotente. |

Mudanças de plano concorrentes retornam 409 para conciliação. Cálculos têm códigos distintos para endereço inválido, indisponibilidade, cota e prazo. A confirmação dos pets usa os endpoints normais de atendimento.

## Consultas financeiras V2.1

`GET /gestao/inadimplencia/relatorios?formato=cursor&limite=20` retorna `{ itens, proximo }`. Consulte a próxima página com `antes=<proximo.data>&versao=<proximo.versao>`. A ordem é decrescente por data civil e versão. `proximo=null` identifica a última página, inclusive com exatamente 20 itens. O contrato antigo de array continua disponível com `pagina`. O detalhe `/relatorios/:data` aceita versão opcional e retorna o snapshot gravado.

Ranking, lista e detalhe da inadimplência e apuração do snapshot diário usam `RepeatableRead` e um corte por consulta. O relatório diário mantém o primeiro snapshot confirmado para a chave de data e política. O worker, ao iniciar depois das 9h, consulta o corte das 9h do dia local corrente.

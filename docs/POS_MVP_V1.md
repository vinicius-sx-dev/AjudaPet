# Expansão pós-MVP V1

Branch de desenvolvimento baseada em `main` no commit `f46223b02b4cf75f0d732ac72efd84ea863dfe3b`. O commit executado na Northflank não foi confirmado. A configuração e o banco de produção não participaram da validação.

## Ranking e pontualidade

A fórmula v1 usa 10 pontos por visita entregue, 2 por linha de serviço e bônus de 8/4/1 para quitação integral em dinheiro em até 24 horas, 7 dias ou 15 dias, respectivamente. A carência é administrativa. Depois dos 7 dias completos, cada marco diário acumula a fração do valor ainda em aberto, até 30 pontos por dívida. A soma das penalidades é arredondada half-up. Pagamentos parciais reduzem a penalidade futura. Compensações reduzem o saldo e a penalidade futura, mas eliminam a elegibilidade ao bônus por quitação em dinheiro enquanto forem efetivas. A cadeia vigente determina o bônus. O histórico de estornos e ajustes altera a penalidade a partir do registro de cada evento. Visitas gratuitas contam na operação e no ranking.

A posição é ordinal por pontos, visitas, nome e ID. Ranking e detalhe calculam todos os clientes para preservar a posição global. A busca por tutor ou pet e a paginação são aplicadas depois da ordenação. O saldo e a pontuação são calculados a cada consulta. As leituras combinadas usam snapshots RepeatableRead. Dimensionamento e cache continuam condicionados à medição com o volume real do petshop.

## Balanço e fechamento

A semana comercial começa na segunda. Os períodos usam São Paulo e fronteiras `[início, corte)`, com corte limitado ao instante atual. O faturamento segue a entrega e o preço reconstruído com os ajustes registrados antes do corte. A previsão usa os registros de agenda disponíveis. O sistema não reconstrói blocos movidos, agendamentos removidos ou horários individuais de execução.

Caixa de serviços soma PAGAMENTO na criação e ajusta pelo estorno e pela substituição no momento do registro da correção. COMPENSACAO reduz dívida. O saldo final é saldo inicial + novas dívidas + ajustes de valor − pagamentos líquidos alocados − compensações líquidas alocadas. Abatimentos atribuem valores às dívidas sem criar uma segunda entrada. Os montantes são calculados com Decimal. Caixa registrado exclui despesas, produtos, saldo inicial em dinheiro e outros fluxos externos ao módulo.

| Cenário | Caixa registrado | Resultado por dívida |
| --- | --- | --- |
| Entrega R$ 100, pagamento R$ 60 e compensação R$ 10 | R$ 60 | R$ 30 em aberto |
| Dívida antiga R$ 80, entrega R$ 100, pagamento R$ 120 | R$ 120 | R$ 80 para a antiga e R$ 40 para a atual, que conserva R$ 60 em aberto |
| R$ 100 pagos na semana A, corrigidos para R$ 80 na semana B | +R$ 100 em A e −R$ 20 em B | R$ 80 registrados ao término de B |

O fechamento é uma confirmação do administrador a qualquer hora do dia comercial. A emissão retroativa usa o fim do dia; a emissão no dia usa os dados até o momento consultado. O hash representa o conteúdo sem a hora de emissão. Confirmação concorrente de conteúdo idêntico retorna a mesma revisão. Nova revisão guarda outro snapshot, conservando a anterior. Pendências de devolução são informativas e a confirmação não muda agenda ou financeiro.

## Horários fixos

Dias ISO múltiplos ou todos os dias, janela móvel de 30 dias e sincronização solicitada para datas distantes até 365 dias. A rotina consulta o banco no startup e a cada 15 minutos, processa séries em páginas e serializa gravações pela linha de administrador. Para desativar exclusivamente a rotina periódica e de startup, configure `RECORRENCIAS_WORKER=0`. A API de sincronização fica disponível para uso explícito. A criação exige prévia e confirmação. Blocos de intervalo exato são compartilháveis, sobreposição parcial e duplicidade do pet geram conflitos. A ocorrência conserva sua data original após remanejamento ou remoção. Pausa, encerramento e revisão podem retirar as ocorrências futuras sem modificação individual ainda aguardando, preservando as recebidas e entregues. A série gera visitas reais e cada visita usa a finalização normal do MVP.

## Migração e reversão

Execute `npm ci`, `npx prisma generate` e `npx prisma migrate deploy` no ambiente aprovado. Aplique as migrações aditivas primeiro sobre cópia restaurada do backup e confira contagens e saldos. O backend modifica o formato anterior apenas com campos adicionais. Valide o APK anterior antes de distribuir o novo APK SDK 58 apontando para a API aprovada. Para retornar ao binário anterior, preserve as tabelas novas e controle a geração com a opção de ambiente. Visitas já geradas continuam como registros da agenda e precisam de avaliação antes de eventual remoção. Nenhum passo exige reset do banco.

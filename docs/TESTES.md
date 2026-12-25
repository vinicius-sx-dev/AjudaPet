# Verificação do AjudaPet MVP V3

As suites utilizaram dados fictícios em Linux, Node 24.22.3, npm 11.19.1, Prisma 6.19.3, Express 5.2.1, MySQL Community 8.4.13 e Expo SDK 54.0.38. O banco de integração foi separado do banco usado para conferir a migração de instalação. MySQL foi executado localmente em TCP. O backend e o mobile foram instalados por seus lockfiles.

| Comando | Resultado |
| --- | --- |
| `npm ci` em backend e mobile | Aprovado nos dois projetos |
| `npx prisma generate` | Aprovado |
| `npx prisma migrate deploy` | Aprovado em schema novo |
| `npm run seed` duas vezes | Aprovado; conta e catálogo iniciais preservados |
| `npm test` no backend | 50 aprovados |
| `npm run test:integration` | 14 grupos aprovados contra MySQL, com migração real |
| `npm test` no mobile | 5 testes de utilitários e 40 testes Jest aprovados |
| `npx expo install --check` | Dependências compatíveis com o SDK |
| `npx expo export --platform all --max-workers 2` | Bundles Android e iOS exportados |

O npm apresentou avisos de depreciação de algumas dependências transitivas do Expo e de configuração de proxy do ambiente. Os avisos não impediram a instalação ou a exportação.

## Matriz de aceite

| ID | Resultado | Evidência |
| --- | --- | --- |
| AUTH-01 | Aprovado | Login válido e inválido, token malformado, ausente e expirado, log sem campos sensíveis. |
| CAD-01 | Aprovado | Dois animais, busca, edição, serviço desativado, snapshot preservado e proprietário protegido. |
| AG-01, AG-02, AG-03 | Aprovado | Blocos consecutivos e rejeição de três padrões de sobreposição, com HTTP 409 e intervalo conflitante. |
| AG-04, AG-05, AG-06 | Aprovado | Criação concorrente, agrupamento de proprietários distintos, duplicidade sequencial e concorrente. |
| AG-07 | Aprovado na API e nas regras de alvos do mobile | Move para bloco existente ou intervalo novo, preservando dados. Gesto físico pendente. |
| AG-08 | Aprovado na API | Preserva duração e atendimentos ao mover o bloco. Gesto físico pendente. |
| AG-09 | Aprovado na API e nas regras de alvos do mobile | Destino ocupado é rejeitado e posição persistida é preservada. Gesto físico pendente. |
| AG-10, AG-11, AG-12 | Aprovado | Meia-noite, fim de semana, ausência de mudança automática de status, exclusão de bloco vazio e proteção do histórico. |
| OP-01 | Aprovado na API e teste de formatação | Modalidades e rótulos avaliados nas quatro combinações. |
| OP-02, OP-03, OP-04, OP-05 | Aprovado na API | Recebimento antecipado, inclusão já recebida, pendência anterior, finalização fora de ordem rejeitada. |
| FIN-01, FIN-02, FIN-03 | Aprovado | Dívida só na entrega, preço final alterado e criação única sob repetição simultânea. |
| FIN-04, FIN-05 | Aprovado | Falha injetada dentro da transação e pagamento excedente reverteram todos os efeitos. Atendimento gratuito gera dívida zerada. |
| FIN-06, FIN-07, FIN-08 | Aprovado | FIFO entre três dívidas, pagamento na entrega aplicado também às antigas, compensação distinta. |
| FIN-09, FIN-10, FIN-11 | Aprovado | Valores inválidos, pagamentos concorrentes acima do saldo e chave reutilizada. |
| FIN-12, FIN-13, FIN-14 | Aprovado | Limite de correção, estorno e reaplicação auditada, precisão de 0,10 + 0,20. |
| WA-01, WA-02 | Aprovado na API e teste de URL | A mensagem exclui dívidas quitadas e codifica acentos, espaços, quebra de linha, & e #. |
| WA-03 | Aprovado na API, abertura nativa não executada | Rascunhos sem confirmação ficam fora do histórico. Tratamento de abertura implementado. |
| WA-04, WA-05, WA-06, WA-07 | Aprovado na API | Confirmação idempotente, snapshot protegido contra novas dívidas/aumentos e saldo zero rejeitado. |
| HIS-01, HIS-02, HIS-03 | Aprovado | Visitas com múltiplos serviços e preço zero, exclusão de não entregues, virada local do ano e mês. |
| APP-01 | Parcial | Dados lidos depois de fechar/reabrir o servidor HTTP e reconectar Prisma. Reinício do mobile com SecureStore pendente. |
| APP-02 | Aprovado no cliente HTTP e na API | Falha de rede, 401 e 409 exercitados de forma automatizada. Interação nativa pendente. |
| APP-03 | Não executado em dispositivo ou emulador | Sem dispositivo, Android SDK/ADB, emulador Android ou simulador iOS disponíveis no ambiente. |

O cenário de integração de Mariana, Thor, Luna e Carlos comprovou operação antecipada, inclusão rápida, entrega com FIFO e saldo de R$ 50 após compensação, sem reflexo da entrega de Rex no saldo de Mariana. A suíte de cobrança confirmou snapshots separados com dados fictícios. Nenhuma conversa real foi aberta.

A exportação do Expo valida que o código JavaScript empacota para Android e iOS. A instalação em aparelho, o gesto de arraste, os testes visuais e o retorno real do WhatsApp permanecem pendentes de verificação nativa.

## Ampliação da suíte em 03/12/2026

Os testes unitários do backend usam `node:test` e substitutos controlados do cliente Prisma. A suíte HTTP de integração exercita o Express e o MySQL reais. Os testes do mobile utilizam Jest, jest-expo e React Native Testing Library, com módulos nativos de armazenamento e Linking controlados pelos testes.

| Camada | Resultado efetivo | Principais verificações |
| --- | --- | --- |
| Backend unitário e HTTP com banco substituído | 50 aprovados | Conflitos, movimentos, estados, proteção de histórico, FIFO, precisão, ajustes, cobertura de cobrança, frequência, validação, idempotência e tratamento de erros. |
| Mobile utilitários | 5 aprovados | Valores, datas, transporte, URL do WhatsApp, alvos de arraste e cliente HTTP. |
| Mobile componentes, hooks e sessão | 40 aprovados | Cadastros, inclusão rápida, remanejamento manual, entrega, correção, perfil, catálogo, filtros, carregamento, retry, dupla submissão, token, rascunho restaurado e retorno do WhatsApp. |
| API integrada ao MySQL 8.4.13 | 14 grupos aprovados | Casos de negócio da matriz, erros JSON, limite de corpo, JWT, campos protegidos, rate limit, isolamento de clientes e rajadas concorrentes. |

Na rajada de pagamentos, um cliente com saldo de R$ 100 recebeu 12 requisições simultâneas de R$ 10. A API aceitou exatamente 10 e rejeitou 2 com conflito. Trinta consultas financeiras em paralelo retornaram saldo zero e dez movimentações, com a soma dos abatimentos de cada movimentação igual ao valor registrado. Esse cenário verifica consistência sob concorrência. Ele não mede capacidade de produção.

A cobertura unitária do backend registrou 94,92% das linhas e 93,25% dos ramos nos módulos instrumentados de `src`. Agenda, cadastros, persistência e financeiro atingiram 100% de linhas nesse relatório. Os processos de entrada `server.js` e `prisma/seed.js` ficam fora desse relatório unitário. O seed também é executado duas vezes na bateria de integração.

O relatório Jest do mobile registrou 80,33% das linhas e 75,71% dos ramos, considerando `App.js` e todos os módulos de `src`. A lógica de arraste, os formatos, o armazenamento, as requisições HTTP e os hooks são exercitados automaticamente. A execução física do gesto touch, a rolagem durante o arraste e o comportamento do sistema operacional em aparelho continuam exigindo verificação nativa.

### Comandos para regressão

```powershell
# Na pasta backend
npm ci
npx prisma generate
npm test
npm run test:coverage
# Exige TEST_DATABASE_URL apontando para MySQL local exclusivo terminado em _test.
npm run test:integration

# Na pasta mobile
npm ci
npm test
npm run test:coverage
```

O relatório de cobertura do backend aparece no terminal. O mobile grava também `coverage/lcov-report/index.html`, `coverage/lcov.info` e `coverage/coverage-summary.json`. Os arquivos de cobertura são gerados localmente e ignorados pelo Git.

Para adicionar regressões, use `backend/tests/*.test.js` nas regras isoladas, `backend/tests/api.integration.js` no contrato HTTP/MySQL e `mobile/tests/*.test.jsx` nos componentes e hooks. Os testes `*.test.cjs` existentes verificam utilitários pelo Node. O estado dos mocks é limpo entre testes. Não use banco real de clientes na execução da integração, que exige um banco de testes novo e aplica migrações aditivas.

A ampliação alterou testes, dependências de desenvolvimento e comandos de verificação. Nenhuma alteração funcional foi necessária nas regras da aplicação durante esta bateria.

## Expansão pós-MVP V1

| Verificação | Resultado |
| --- | --- |
| Linha de base em `f46223b` | 50 testes backend e 49 mobile aprovados. O runner inicialmente parou por ausência do MySQL de teste. |
| `npm test` no backend | 56 aprovados. |
| `npm run test:integration` no MySQL 8.4.11 local descartável | 26 grupos aprovados, incluindo as regressões do MVP. |
| Migrações | Aplicadas em banco vazio e sobre o schema anterior com registros sintéticos. Foram preservados 1 atendimento, 1 movimentação e saldo de R$ 54,83 na amostra. |
| `npm run test:coverage` no backend | 71,18% de linhas no conjunto unitário. Os fluxos HTTP/MySQL foram medidos separadamente pela integração. |
| `npm test` no mobile | 9 utilitários e 43 testes de componentes aprovados. |
| `npm run test:coverage` no mobile | 43 testes de componentes aprovados. |
| Expo SDK 58 | Exportação Android e iOS concluída. `expo install --check` online expirou e a checagem offline reportou dependências atualizadas com validação limitada. |
| Android físico, APK antigo e evidências visuais | Pendentes. Ambiente sem SDK Android, emulador ou dispositivo. |
| Northflank | SHA e migrações em produção pendentes de confirmação pelo responsável. |

A segunda execução completa de integração corrigiu duas fixtures históricas que misturavam campos de relação de formas incompatíveis com Prisma. Sempre use uma base local nova terminada em `_test` para cada execução de `npm run test:integration`. O runner aplica `migrate deploy` e mantém os dados de teste para inspeção.

| Casos | Evidência e limites |
| --- | --- |
| SCORE-01 a 06 | Limites, inatividade, pagamento parcial, visita grátis, compensação e estorno em unidade. Score e posição global validados por HTTP. Empates e volume real ainda pedem cobertura específica. |
| REP-01 a 07 | Caixa negativo por correção, FIFO por coorte, diferenças por data efetiva e reconciliação por corte. Massa extensa e EXPLAIN sobre dados representativos pendentes. |
| FEC-01 a 04 | Confirmação manual em horários representativos de todo o dia, oito chamadas concorrentes, hash vencido, revisão imutável e pendências. Fluxo de confirmação explícita e 409 testados no mobile. |
| REC-01 a 07 | Calendário, ocorrência real, conflitos, associação, remoção, edição de série, pausa, retomada e entrega cobertos em regras ou MySQL. Reinício do gerador com falhas injetadas, catálogo desativado, drag específico de recorrências e ações no Android ainda pedem casos próprios. |
| SEC-01 e MIG-01 | JWT, validação, concorrência e migrações em dados sintéticos exercitados. Instalação do APK anterior ainda pendente. |

### Validação manual em Android

1. Instale o app Expo SDK 58 com a API de teste. Confirme sessão restaurada, quatro abas, botão Voltar do Android e telas em um aparelho pequeno e outro maior.
2. Na Agenda, crie uma visita, mova com a alça e repita pela ação manual. No Operacional, receba e entregue. Confira saldo, ranking e balanço, incluindo a atualização ao voltar de segundo plano.
3. Abra Fechar o dia em qualquer horário e visualize a prévia. Verifique que sair da tela preserva o histórico. Volte, confirme, altere um dado e confirme uma nova revisão.
4. Crie uma série em múltiplos dias sobre um bloco exato e um horário parcialmente ocupado. Resolva o conflito, mova uma ocorrência e edite a série. Confira que a alteração individual foi preservada.
5. Simule sessão expirada, perda de conexão e retorno do WhatsApp. Confirme o rascunho apenas após o envio no WhatsApp.

## Rotas pelo Google Maps

- Backend: `npm test` passou com 60 testes. Casos novos cobrem endereço parcial/ambíguo, endereço alternativo, ordem do Google, enquadramento e limites.
- MySQL 8.4.11: `npm run test:integration` passou com 28 grupos. A integração exercitou autenticação, quatro migrações, bloco atual, seleção de pets, confirmação operacional, resumo e contador concorrente. Respostas externas do Google foram controladas nos testes.
- Mobile: `npm test` passou com 55 testes. Os novos testes verificaram seleção de casas, correção de endereço, minimização, finalização explícita e ícones por espécie. `EXPO_OFFLINE=1 npx expo export --platform all` empacotou Android e iOS.
- A renderização do mapa do Google, o GPS e o retorno da navegação externa em aparelho ainda precisam do teste descrito em [Rotas](ROTAS.md), com chave habilitada e dispositivo.

## Correções V2.1

- Rode `npm ci` no backend e mobile. No backend, rode `npx prisma validate`, `npx prisma generate`, `npm test` e `npm run test:integration`. Configure `TEST_DATABASE_URL` em MySQL local com nome terminando em `_test`, distinto de `DATABASE_URL`. A suíte usa fixtures e força push e chave Google real desativados.
- No mobile, rode `npm test`, `npx expo install --check`, `npx expo-doctor` e `npx expo config`. Rode `npx expo prebuild --clean --no-install --platform android` em cópias separadas com e sem chave. Para a verificação nativa, compile `:app:assembleDebug` e siga [Rotas](ROTAS.md).
- Para medir, aplique as migrations em três bancos vazios locais `ajudapet_bench_1000_test`, `ajudapet_bench_10000_test` e `ajudapet_bench_50000_test`. Rode `node scripts/benchmark-v2-1.js fixture N` uma vez em cada banco. Rode `node --expose-gc scripts/benchmark-v2-1.js medir N /caminho/da/v2/backend/src` e repita omitindo o último argumento para a V2.1. Execute em processos separados sobre as mesmas fixtures.
- `node scripts/benchmark-rotas-v2-1.js [caminho/src]` mede a rota integrada com 1, 3 e 12 paradas e latências fixas simuladas.
- A mudança de rota usa o JSON existente. `npx prisma migrate deploy` continua aplicando as migrations versionadas da V2. Em homologação, verifique backup e ensaie a volta do binário anterior num banco clonado. A V2 não interpreta o progresso novo e limita o modo alternativo. Valide planos em andamento antes de reverter a aplicação.

[Auditoria V2.1](AUDITORIA_V2_1.md)

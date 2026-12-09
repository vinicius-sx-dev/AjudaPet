# Auditoria AjudaPet V2.1

## Origem e teste inicial

A branch remota `feat/ux-navegacao-integrada-inadimplencia-v2` apontava para `5252b017483a5e5417592309c595492c6bdb0d6f`. A árvore era `e06eb6a0e09849564bfe1d85fc912504bcadee51`. O clone estava limpo ao criar `fix/v2-1-rotas-consistencia-financeira`. A comparação com `1657a1c0c587e5bf011add07dfbf85592331969c` apresentou 50 arquivos, 2.478 inserções e 437 exclusões. Veja [saídas e comparação](evidencias-v2-1/baseline.txt).

O ambiente usou Node 24.22.3, Prisma 6.19.3, MySQL Community 8.4.13, Expo 58, RN 0.88.1 e Navigation SDK 0.19.1. `npm ci` foi executado nas duas aplicações. A V2 passou 64 testes unitários do backend, 9 utilitários mobile e 48 testes Jest. A integração inicial passou 30 de 31. Duas execuções concorrentes de `processarInadimplencia` puderam gravar o mesmo dia e produzir `P2002` na chave primária. A V2.1 reproduz a disputa no mesmo teste e preserva o primeiro snapshot.

### Achados de código anteriores à correção

| Área | Ponto na V2 | Efeito observado no código |
|---|---|---|
| Fila e chegada | `mobile/src/navegacao.js`, `iniciar` e `setOnArrival` | Destinos definidos no início. Callback consumia a primeira casa sem correlacionar waypoint. |
| Recuperação e modo | `mobile/App.js`, efeito de `/rotas/ativa`, e `mobile/src/rotas.js`, `PlanejarRota` | Flag do SDK condicionava a recuperação, o cálculo e o uso da rota persistida. A falha no GET era silenciosa. |
| Provedor | `backend/src/googleMaps.js`, `rota`, e `backend/src/rotas.js`, `calcularRota` | Máscara sem token. Base, origem e lotes aguardavam etapas sequenciais. O limite de área dependia da presença de configuração. |
| Consultas financeiras | `backend/src/app.js`, GET de inadimplência | Lista e detalhe executavam vários SELECTs via cliente global. |
| Histórico | `mobile/src/inadimplencia.js`, `RelatoriosInadimplencia` | A interface consultava apenas a primeira página. |
| Ranking e cache | `backend/src/score.js`, `ranking`, e `mobile/src/ui.js`, `useDados` | Ranking retinha todos os fatos de atendimento. Cache mobile limitava número de entradas, sem orçamento em bytes. |

## Contrato real do SDK instalado

Arquivos abaixo pertencem ao pacote instalado `@googlemaps/react-native-navigation-sdk@0.19.1`, verificado com o lockfile. A implementação usa a interface de TypeScript e o código nativo dessa versão.

| Recurso | API e comportamento verificados no pacote |
|---|---|
| Aplicação do token | `src/navigation/navigation/types.ts` e `useNavigationController.ts` expõem `setDestinationsWithToken({ routeToken, travelMode, displayOptions })`. O JS chama a ponte dedicada. `NavModule.java` e `NavModule.mm` passam o token ao SDK nativo. Android retorna status de rota pela ponte. O app deixa fidelidade do percurso e aplicação integral do token para homologação. |
| Alternativas | `setDestinations(waypoints, { displayOptions })` e `continueToNextDestination()`. A resposta de avanço tem `waypoint` e, no iOS, pode ter `routeStatus`. O app correlaciona a identidade antes de continuar. |
| Eventos | `ArrivalEvent.waypoint` contém posição e pode conter Place ID. `isFinalDestination` é opcional na tipagem. Os emissores Java e Obj-C++ incluem destino e fase final. O evento não carrega a geração JS. Pontos repetidos ou ambíguos podem pedir confirmação de chegada na interface. |
| Mapa e ETA | `NavigationView` expõe `onMapViewControllerCreated` e `onMapReady`. `MarkerOptions.imgPath` recebe asset local. Android lê de assets com `BitmapDescriptorFactory.fromAsset`. iOS usa `UIImage imageNamed`. O controller oferece `addMarker` e `removeMarker`. O listener de distância recebe `seconds` e `meters` até o waypoint. |
| Limites e build | Documentação Android indica 25 destinos por chamada. A intervenção mantém 12 casas e base. O Gradle do pacote usa Navigation 8.1.0 e minSdk 24. O podspec usa GoogleNavigation 11.3.0 via Swift Package Manager, iOS 17 e suporte de integração em RN 0.87+. O plugin instala Jetifier, desugaring e chave iOS quando presente. As versões do lockfile foram preservadas. |

[Routes API e tokens](https://developers.google.com/maps/documentation/routes/route_token) · [Waypoint optimization](https://developers.google.com/maps/documentation/routes/opt-way) · [Rotas planejadas Android](https://developers.google.com/maps/documentation/navigation/android-sdk/customize-route) · [Referência do SDK 0.19.1](https://github.com/googlemaps/react-native-navigation-sdk/tree/0.19.1) · [Transações Prisma](https://www.prisma.io/docs/orm/prisma-client/queries/transactions)

## Matriz de aceitação

| ID | Estado | Implementação, evidência e limite |
|---|---|---|
| R01 | Implementado sem homologação nativa/externa | `mobile/src/navegacao.js:21` serializa mudanças e evita reaplicar a mesma fila. Jest cobre remoção, reinclusão e alternância de fila. Integração MySQL cobre reotimização explícita com revisão. Homologar o percurso no aparelho. |
| R02 | Implementado sem homologação nativa/externa | `mobile/App.js:160` ordena respostas de GET e mutação. Jest cobre evento atrasado, duplicado, desmontagem e alteração coalescida. MySQL cobre 409 e retry de pulo. Repetir com dois aparelhos. |
| R03 | Parcial | `backend/src/rotaPersistente.js:91` separa chegada e atendimento. MySQL comprova chegada sem alteração de status e confirmação de um pet por vez. Jest comprova espera, avanço e feedback restaurado. Chegada à base física e cenário completo de parcial ainda precisam ser exercitados em aparelho. |
| R04 | Implementado sem homologação nativa/externa | `backend/src/googleMaps.js` pede `routes.routeToken`. Testes de provedor cobrem emissão e ausência. Jest cobre método exato, rejeição do token e orientação recalculada. Validade e aceitação de tokens otimizados reais ainda precisam de build e credenciais. |
| R05 | Implementado sem homologação nativa/externa | `backend/src/app.js:212` mantém ordem, reotimiza a pedido ou calcula retorno direto. Provedor falso cobre 12 casas e zero, teste MySQL cobre revisão e ordem. Homologar percurso de 12 casas no SDK. |
| R06 | Parcial | `mobile/App.js:160` restaura rota e consulta ao retornar ao app e a cada 30 s, com cancelamento e conciliação. Integração valida recuperação do registro e Jest verifica minimização sem novo cálculo. Reinício do binário, logout em orientação e ciclo do SO dependem de homologação. |
| R07 | Implementado sem homologação nativa/externa | `mobile/src/rotas.js` separa disponibilidade do módulo, flags, orientação e plano. Teste HTTP/MySQL cria e recupera com a flag desligada. Termos, permissões e troca de modo física pendentes. |
| R08 | Implementado sem homologação nativa/externa | `mobile/src/destinos.cjs` testa limites 3/9, links longos e Place ID com endereço. A interface usa 3 intermediários para aceitar abertura em navegador e permite navegação por parada. Abertura no Maps real pendente. |
| R09 | Implementado e testado | `backend/src/rotas.js:135` preserva país/UF/município/raio, complementa rua e número e verifica CEP quando informado. Testes barram cidade, coordenada e CEP divergentes antes de Compute Routes. A API exige base confirmada e revisão coerente. MySQL cobre endereço alterado durante a rota, bloqueio da orientação e preservação das pendências. |
| R10 | Parcial | `backend/src/app.js:156` usa signal agregado, dois slots e limiter autenticado. Testes cobrem aborto de fetch, prazo HTTP 504 e reserva de cota concorrente MySQL. A desconexão HTTP usa `res.close` e precisa de exercício específico por etapa. Medições sintéticas abaixo. |
| R11 | Implementado sem homologação nativa/externa | `mobile/src/navegacao.js`, `mobile/src/destinos.cjs` e `mobile/withNavigation.js`. Teste de IDs/tipos e prebuild com 73 assets. Screenshot nativo, contraste e densidade ainda pendentes. |
| R12 | Implementado e testado | Nove migrations existentes aplicadas em MySQL vazio. Reexecução em banco V2 identificou zero pendências. Prisma validado e gerado. Teste carrega JSON legado e atualiza para V2.1. O contrato evolui dentro da coluna JSON existente. |
| F01 | Parcial | `backend/src/inadimplencia.js:105` e `mobile/src/inadimplencia.js` paginam por data/versão e abrem o snapshot salvo. Testes de 0/1/19/20/21/41/100 e integração com empate, inserção concorrente e autenticação. Refresh explícito pela interface. Pull-to-refresh e navegação por mês ainda pendentes. |
| F02 | Parcial | `backend/src/db.js:5` compartilha Repeatable Read. Teste MySQL confirma pagamento após o primeiro lote e antes da leitura da dívida no segundo. Ranking e worker usam o mesmo helper. Estorno entre lotes, concorrência de ranking e corte histórico têm cobertura em cenários separados, sem toda a matriz combinada. |
| F03 | Implementado e testado | Suítes de gestão, financeiro e V2 cobrem corte, FIFO, compensação, ajustes, precisão, estorno e datas civis. Hashes do benchmark coincidem nas duas versões. |
| F04 | Implementado e testado | `backend/src/score.js` usa memória limitada por lote, preservando posição global e arredondamento por cliente. Integração prova posição lista/detalhe com filtro por pet. Benchmark confirma equivalência das saídas nas três fixtures. |
| F05 | Implementado e testado | Scripts em `backend/scripts`, tabelas e dados brutos nesta auditoria. Meta de heap e p95 do ranking de 10 mil atingidas localmente. RSS de 50 mil acima da capacidade nominal de 256 MB e p95 da inadimplência pequena maior na medição final. |
| F06 | Parcial | `backend/src/inadimplencia.js` calcula corte de 9h sob snapshot e absorve colisão somente quando o registro existe. Integração cobre concorrência e resolução após pagamento. Worker ainda percorre dívidas vencidas quitadas para detectar reabertura. Reabertura com push real fora do escopo do teste. |
| UX01 | Parcial | Cache temporário de até 512 KiB aproximados, entrada de até 128 KiB, descarte por sessão e erro visível de recuperação. Login e miniatura cobertos pelos testes existentes. Validação visual no dispositivo segue pendente. |
| REG | Implementado e testado | Veja [saídas](evidencias-v2-1/validacao.txt) para suites backend, MySQL e mobile. |

## Build, migração e entrega

O prebuild limpo do Android passou com e sem chave de teste e incluiu 73 PNGs. O prebuild iOS gerou o projeto e vinculou os mesmos recursos. A tentativa de `:app:assembleDebug` parou no download de Gradle 9.4.1 com `Network is unreachable`. A verificação `expo install --check` expirou no proxy. O Expo Doctor passou 19 de 20 verificações e manteve o aviso anterior de compatibilidade do Navigation SDK com a New Architecture. A presença de tipos e código gerado no pacote não substitui uma compilação bem-sucedida e execução do SDK.

O schema e as nove migrations existentes foram preservados. O banco MySQL local rodou em loopback, com socket Unix desabilitado por restrição do ambiente. A auditoria e os testes usaram bancos sintéticos com sufixo `_test`. A branch principal, o banco hospedado, o backfill de produção e as configurações de hospedagem não foram alterados. Não houve push, merge ou deploy.

## Resultados de desempenho

AMD EPYC 9V74, 9 CPUs visíveis, cerca de 10 GiB visíveis, Node 24 e MySQL 8.4.13 com buffer pool de 64 MiB. Os tempos excluem geração de fixtures. Cada processo executou uma consulta fria e sete aquecidas. Com sete amostras, o p95 reportado coincide com o máximo aquecido. CPU é tempo do processo Node/Prisma. Heap e RSS são picos amostrados do processo e incluem memória anterior retida na mesma execução, particularmente ao medir inadimplência depois do ranking. RSS do banco e filas do pool não foram medidos. O limite de 0,1 vCPU/256 MB do ambiente hospedado não foi simulado.

| Consulta | Atendimentos | p50 V2 → V2.1 (ms) | p95 (ms) | Heap (MiB) | RSS (MiB) | SQL |
|---|---:|---:|---:|---:|---:|---:|
| ranking | 1,000 | 331 → 63 | 435 → 71 | 42 → 21 | 171 → 126 | 11 → 12 |
| inadimplencia | 1,000 | 206 → 216 | 219 → 299 | 63 → 42 | 190 → 167 | 130 → 116 |
| ranking | 10,000 | 3106 → 802 | 3442 → 839 | 92 → 65 | 442 → 245 | 11 → 66 |
| inadimplencia | 10,000 | 1877 → 1798 | 1922 → 1848 | 74 → 71 | 434 → 244 | 1210 → 1076 |
| ranking | 50,000 | 15439 → 4859 | 16246 → 5510 | 257 → 97 | 1666 → 284 | 12 → 307 |
| inadimplencia | 50,000 | 9683 → 9009 | 9842 → 9374 | 107 → 75 | 1624 → 289 | 6008 → 5340 |

Todos os seis pares de respostas tiveram SHA-256 e tamanho iguais após ordenar chaves JSON. No ranking de 50 mil, heap amostrado caiu 62% e p95 caiu 66%. No ranking de 10 mil, o p95 ficou em 839 ms. O p95 de inadimplência em 1 mil subiu de 219 para 299 ms na medição final. Em 50 mil, o RSS de ranking ainda chegou a 284 MiB.

O EXPLAIN amostrado para a paginação do ranking escolheu PRIMARY em 1 mil e 10 mil e o índice de status/recebimento com filesort em 50 mil na rodada final. O aumento de consultas é por lote, sem consulta por cliente. Nenhum índice novo foi aplicado. Veja [métricas brutas, hashes e EXPLAIN](evidencias-v2-1/benchmark.json).

| Paradas | Provedor simulado p50 V2 → V2.1 (ms) | p95 (ms) | Geocodificações | Compute Routes |
|---:|---:|---:|---:|---:|
| 1 | 46 → 36 | 46 → 37 | 3 | 1 |
| 3 | 46 → 36 | 52 → 36 | 5 | 1 |
| 12 | 76 → 66 | 80 → 68 | 14 | 1 |

Cada tamanho usou 20 repetições com 10 ms por geocodificação e 15 ms por Compute Routes. As chamadas são locais e simuladas.

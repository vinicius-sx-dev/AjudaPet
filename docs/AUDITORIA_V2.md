# Auditoria AjudaPet V2

Base `1657a1c0c587e5bf011add07dfbf85592331969c`, ref `origin/feat/rotas-google-maps`. Checkout novo. Alterações que existem apenas no computador do usuário não estavam acessíveis. A branch de rotas inclui `feat/gestao-pos-mvp-v1` e o histórico de `fix/ajudapet-ux-agenda-identidade`. A diferença com a main é 6 commits de rotas/gestão de um lado e 1 de configuração EAS do outro. A configuração de homologação desta branch é injetada por ambiente. A main não foi alterada.

## Arquitetura e contratos

O mobile Expo usa o shell de `App.js`, leituras por recurso em `ui.js`, HTTP em `api.js` e `requisicao.cjs`, e SecureStore para sessão, rascunho e idempotência. Agenda usa PanResponder, medição de alvos e scroll automático. Agenda, operação, clientes, gestão e rotas chamam o Express. O Express valida payloads com Zod, autentica com JWT e chama módulos de domínio que operam via Prisma no MySQL. Escritas críticas compartilham o lock da linha Administrador. Rotas consultam Geocoding e Compute Routes fora desse lock. A orientação vive no aparelho. A API não coleta trilha GPS.

- Agenda e operação: blocos contíguos ou conflitantes, vínculos aos pets, datas locais, atendimentos entregues protegidos, troca transacional, recorrências materializadas com exceções.
- Financeiro: Divida, Movimentacao, Abatimento, AjusteFinanceiro, Cobranca e seus snapshots compõem o estado por corte. Valores Decimal, FIFO e idempotência preservados. Fechamento diário continua manual, balanço semanal é leitura.
- Mapas: o contrato anterior calculava a ordem global e abria uma direção por casa em aplicativo externo. O novo contrato é opt-in e substitui PNG pela sessão SDK. O lugar confirmado da base e os candidatos são revisados antes de persistir a rota ativa.
- Sessão e dados pessoais: login, nomes, endereços, telefone e valores ficam em fluxos autenticados. A prévia assinada contém referências e hash do endereço. Push de tela bloqueada é genérico. Logs HTTP existentes contêm método, modelo de rota, status e requestId.
- Cobrança: WhatsApp é aberto pela ação explícita do administrador. Confirmação grava cobertura. Alerta de inadimplência não grava cobrança.
- Erros: a recarga anterior eliminava dados durante atualização. O cache de recurso mantém a resposta recente e aborta GET obsoleto. A validação geográfica distingue recusa e timeout do Google. Compatibilidade nativa depende do build. O diagnóstico detalhado do provider e a matriz de campo continuam em validação.

## Baseline

Node 24.22.3, MySQL 8.4.9 no loopback. Os runners originais exigem banco local com sufixo `_test`. Os casos de integração semeiam e modificam o catálogo e os dados, portanto foram usados schemas descartáveis novos por execução.

| Verificação | Resultado na base |
|---|---|
| npm ci backend e mobile | OK |
| prisma validate e generate | OK |
| Backend unitário e cobertura | 60/60, linhas 69,90% |
| Backend integração em MySQL | 28/28 |
| Mobile utilitários e Jest | 9/9 e 46/46 |
| Mobile cobertura | 46/46 |
| Expo Doctor e Expo install --check | Divergência preexistente de três patches do SDK 58 |
| APK debug na base | Não homologado neste ambiente |

## Inventário versionado da base

73 arquivos rastreados.

| Arquivo | Tratamento |
|---|---|
| `.gitignore` | Configuração versionada. |
| `Dockerfile` | Configuração versionada. |
| `README.md` | Documentação versionada de referência. |
| `backend/.env.example` | Configuração versionada. |
| `backend/package-lock.json` | Gerado pelo npm. Validado por npm ci na base e audit. |
| `backend/package.json` | Configuração versionada. |
| `backend/prisma/migrations/202612030001_mvp/migration.sql` | Histórico aplicado do zero no MySQL 8.4, preservado no upgrade. |
| `backend/prisma/migrations/202612070001_gestao/migration.sql` | Histórico aplicado do zero no MySQL 8.4, preservado no upgrade. |
| `backend/prisma/migrations/202612070002_recorrencias/migration.sql` | Histórico aplicado do zero no MySQL 8.4, preservado no upgrade. |
| `backend/prisma/migrations/202612070003_rotas_google/migration.sql` | Histórico aplicado do zero no MySQL 8.4, preservado no upgrade. |
| `backend/prisma/migrations/migration_lock.toml` | Histórico aplicado do zero no MySQL 8.4, preservado no upgrade. |
| `backend/prisma/schema.prisma` | Configuração versionada. |
| `backend/prisma/seed.js` | Fonte de aplicação no inventário. |
| `backend/src/agenda.js` | Fonte de aplicação no inventário. |
| `backend/src/app.js` | Fonte de aplicação no inventário. |
| `backend/src/cadastros.js` | Fonte de aplicação no inventário. |
| `backend/src/db.js` | Fonte de aplicação no inventário. |
| `backend/src/financeiro.js` | Fonte de aplicação no inventário. |
| `backend/src/googleMaps.js` | Fonte de aplicação no inventário. |
| `backend/src/indicadoresFinanceiros.js` | Fonte de aplicação no inventário. |
| `backend/src/recorrencias.js` | Fonte de aplicação no inventário. |
| `backend/src/relatorios.js` | Fonte de aplicação no inventário. |
| `backend/src/rotas.js` | Fonte de aplicação no inventário. |
| `backend/src/score.js` | Fonte de aplicação no inventário. |
| `backend/src/server.js` | Fonte de aplicação no inventário. |
| `backend/src/validacao.js` | Fonte de aplicação no inventário. |
| `backend/tests/agenda.test.js` | Teste ou fixture da bateria de baseline. |
| `backend/tests/api.integration.js` | Teste ou fixture da bateria de baseline. |
| `backend/tests/financeiro.test.js` | Teste ou fixture da bateria de baseline. |
| `backend/tests/gestao.integration.js` | Teste ou fixture da bateria de baseline. |
| `backend/tests/gestao.test.js` | Teste ou fixture da bateria de baseline. |
| `backend/tests/http.test.js` | Teste ou fixture da bateria de baseline. |
| `backend/tests/persistencia.test.js` | Teste ou fixture da bateria de baseline. |
| `backend/tests/rotas.integration.js` | Teste ou fixture da bateria de baseline. |
| `backend/tests/rotas.test.js` | Teste ou fixture da bateria de baseline. |
| `backend/tests/run-integration.js` | Teste ou fixture da bateria de baseline. |
| `backend/tests/validacao.test.js` | Teste ou fixture da bateria de baseline. |
| `compose.yaml` | Configuração versionada. |
| `docs/API.md` | Documentação versionada de referência. |
| `docs/MVP_V3.md` | Documentação versionada de referência. |
| `docs/POS_MVP_V1.md` | Documentação versionada de referência. |
| `docs/ROTAS.md` | Documentação versionada de referência. |
| `docs/TESTES.md` | Documentação versionada de referência. |
| `mobile/.env.example` | Configuração versionada. |
| `mobile/App.js` | Fonte de aplicação no inventário. |
| `mobile/app.json` | Configuração versionada. |
| `mobile/assets/ajudapet.jpg` | Binário de identidade. Mantido na interface de login. |
| `mobile/docs/upgrade-expo-sdk-58.md` | Documentação versionada de referência. |
| `mobile/index.js` | Fonte de aplicação no inventário. |
| `mobile/jest.config.cjs` | Configuração versionada. |
| `mobile/package-lock.json` | Gerado pelo npm. Validado por npm ci na base e audit. |
| `mobile/package.json` | Configuração versionada. |
| `mobile/src/agenda.js` | Fonte de aplicação no inventário. |
| `mobile/src/alvosAgenda.cjs` | Fonte de aplicação no inventário. |
| `mobile/src/api.js` | Fonte de aplicação no inventário. |
| `mobile/src/clientes.js` | Fonte de aplicação no inventário. |
| `mobile/src/erros.cjs` | Fonte de aplicação no inventário. |
| `mobile/src/formatos.cjs` | Fonte de aplicação no inventário. |
| `mobile/src/formularios.js` | Fonte de aplicação no inventário. |
| `mobile/src/gestao.js` | Fonte de aplicação no inventário. |
| `mobile/src/ranking.js` | Fonte de aplicação no inventário. |
| `mobile/src/recorrencias.js` | Fonte de aplicação no inventário. |
| `mobile/src/requisicao.cjs` | Fonte de aplicação no inventário. |
| `mobile/src/rotas.js` | Fonte de aplicação no inventário. |
| `mobile/src/theme.js` | Fonte de aplicação no inventário. |
| `mobile/src/ui.js` | Fonte de aplicação no inventário. |
| `mobile/tests/componentes.test.jsx` | Teste ou fixture da bateria de baseline. |
| `mobile/tests/formatos.test.cjs` | Teste ou fixture da bateria de baseline. |
| `mobile/tests/gestao.test.jsx` | Teste ou fixture da bateria de baseline. |
| `mobile/tests/rede.test.jsx` | Teste ou fixture da bateria de baseline. |
| `mobile/tests/rotas.test.jsx` | Teste ou fixture da bateria de baseline. |
| `mobile/tests/sessao.test.jsx` | Teste ou fixture da bateria de baseline. |
| `mobile/tests/setup.cjs` | Teste ou fixture da bateria de baseline. |

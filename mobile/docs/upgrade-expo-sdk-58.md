# Migração mobile AjudaPet — Expo SDK 58

Data: 04/12/2026. Base: feat/ajudapet-mvp-v3, commit aafbb7c56270e8aa63e65f387e2b9fcb644a67e4.
Branch: chore/upgrade-expo-sdk-58. Destino do PR: feat/ajudapet-mvp-v3. Sem merge.

## Resultado e limites de aceite

Migração de dependências implementada e verificações automatizadas disponíveis aprovadas. A validação integral em execução nativa permanece pendente: não há emulador/aparelho Android, Android SDK nem macOS/Xcode. Não se declara a homologação funcional completa ou a compilação nativa como aprovadas.

Apenas package.json, package-lock.json e este relatório foram alterados dentro de mobile/. Backend, API, Prisma, banco, fontes da aplicação, interfaces, configurações e testes existentes permanecem inalterados. Nenhum teste foi removido, desabilitado ou enfraquecido.

## Versões efetivamente resolvidas no lockfile

| Dependência | Antes | Depois |
| --- | --- | --- |
| expo | 54.0.38 | 58.1.1 |
| expo-crypto | 15.0.9 | 58.0.9 |
| expo-secure-store | 15.0.8 | 58.0.3 |
| expo-status-bar | 3.0.9 | 58.0.5 |
| react | 19.1.0 | 19.3.0 |
| react-native | 0.81.5 | 0.88.1 |
| react-native-safe-area-context | 5.6.2 | 5.11.1 |
| @react-native/jest-preset | Não instalada diretamente | 0.88.1 |
| @testing-library/react-native | 13.3.3 | 13.3.3 |
| jest | 29.7.0 | 30.5.2 |
| jest-expo | 54.0.18 | 58.0.16 |
| react-test-renderer | 19.1.0 | 19.3.0 |

## Processo e incompatibilidades

- Disponibilidade estável confirmada na publicação oficial do SDK 58 e no registro npm (expo 58.1.1).
- Migração progressiva 54 → 55 → 56 → 57 → 58. Em cada destino, instalação, checagem pela matriz bundledNativeModules.json do pacote oficial e todos os 45 testes existentes passaram.
- As checagens intermediárias usaram EXPO_OFFLINE=1 após timeout do proxy no serviço do Expo. Esse modo consulta a matriz empacotada e avisa que a validação offline tem limitações. A checagem FINAL online passou, sem essa opção.
- SDK 57: ERESOLVE ao resolver jest-expo e o novo @react-native/jest-preset contra a árvore anterior. Foi declarada a dependência de desenvolvimento do preset correspondente ao React Native (0.86.3 no passo intermediário; 0.88.1 no resultado final).
- SDK 58: a primeira instalação limpa identificou peer incompatível entre jest-watch-typeahead 3 e Jest 29. Jest foi atualizado para 30.5.2, seguido por nova instalação limpa e npm ls --all aprovado. Não foram usados --force, --legacy-peer-deps nem overrides.
- react-test-renderer foi fixado na mesma versão do React para impedir divergência do renderer.
- Não houve necessidade de modificar fontes, regras ou layouts. A aplicação já usa safe-area-context e não depende da arquitetura legada, Expo Router, APIs removidas de áudio ou imports internos do React Native.
- Notas oficiais consultadas: SDK 55 remove arquitetura legada; SDK 56 muda o fetch global e eleva o mínimo de iOS; SDK 57 atualiza RN e corrige regressões Hermes; SDK 58 atualiza RN/React e o ciclo de vida iOS. As chamadas HTTP existentes continuaram passando nos testes com fetch simulado. Isso não equivale a uma requisição real em aparelho.

## Resultados efetivos

Ambiente: Linux, Node 24.22.3, npm 11.19.1, Java 21.

| Verificação | Resultado |
| --- | --- |
| npm ci na base SDK 54 | Passou |
| Utilitários na base | 5/5 |
| Componentes/sessão/rede na base | 40/40, 3 suítes |
| npm ci final | Passou, sem conflitos de peers |
| npm ls --all final | Código 0; árvore sem dependências inválidas |
| npx expo install --check final online | Dependencies are up to date; código 0 |
| npx expo-doctor final | 20/20 checks passed; código 0 |
| npm test final | 5 utilitários + 40 componentes/sessão/rede; todos aprovados |
| npm run test:coverage final | 40/40, 3 suítes; código 0 |
| Inicialização Expo/Metro | Servidor iniciou e exibiu Waiting on http://localhost:8088; encerrado após verificação |
| Export Android | Passou: 620 módulos; bundle Hermes de aproximadamente 1,6 MB |
| Export iOS | Passou: 622 módulos; bundle Hermes de aproximadamente 1,6 MB |
| Prebuild Android e iOS | Passou em cópia temporária, sem adicionar diretórios nativos ao repositório |
| assembleDebug Android | Tentado; bloqueado ao baixar Gradle 9.4.1: java.net.SocketException: Network is unreachable |
| Compilação iOS | Não executada: Linux sem Xcode/CocoaPods |
| Execução nativa / inspeção visual / gestos | Não executadas: sem aparelho/emulador |
| Backend e banco | Não modificados e não executados; nenhuma bateria de testes backend |

A instalação emite avisos de pacotes transitivos descontinuados e um aviso da política local de scripts para @parcel/watcher. Não há conflitos na árvore final; os bundles foram gerados nesse ambiente. Não foram alteradas políticas de instalação nem adicionadas dependências para contornar esses avisos.

### Funcionalidades cobertas e limites

Os testes existentes validam login com falha e nova tentativa, restauração e encerramento de sessão, navegação por ações de tela, formulários e validações, agenda ocupada/livre, remanejamento e alvos de arraste, contratos HTTP (URL, Authorization, corpos, idempotência, erros, timeout e sessão expirada), e persistência/remoção via interface do SecureStore.

SecureStore, criptografia e rede são simulados pelos mocks que já existiam nos testes. Portanto, esses resultados não comprovam Keychain/Keystore real, persistência após reiniciar um processo nativo, autenticação contra a API real, gestos de arraste em aparelho ou ausência de regressões visuais. Essas verificações permanecem pendentes. Nenhuma simulação foi inserida na aplicação.

### Cobertura comparável antes/depois

Mesma configuração, mesmos arquivos e mesmos testes; cobertura Jest não inclui a execução separada dos testes node --test.

| Métrica | Antes | Depois | Contagem antes/depois |
| --- | --- | --- | --- |
| Instruções | 79,42% | 79,42% | 498/627 |
| Ramos | 75,71% | 75,71% | 371/490 |
| Funções | 71,48% | 71,48% | 168/235 |
| Linhas | 80,33% | 80,33% | 429/534 |

Não houve perda de cobertura. Os testes existentes não cobrem todos os fluxos; agenda.js mantém 48,25% de linhas cobertas, como na base.

## Arquivos modificados

- mobile/package.json: versões oficiais compatíveis, Jest 30 e preset de testes RN.
- mobile/package-lock.json: resolução reproduzível das dependências e peers correspondentes.
- mobile/docs/upgrade-expo-sdk-58.md: relatório da migração e validações.

## Execução local (PowerShell)

Use Node LTS compatível (ambiente verificado: 24.22.3). A API existente deve estar disponível separadamente, sem migrações ou modificações de backend.

```powershell
git fetch origin
git switch chore/upgrade-expo-sdk-58
cd mobile
npm ci
Copy-Item .env.example .env
# Ajuste EXPO_PUBLIC_API_URL no .env.
# Android Emulator: http://10.0.2.2:4000; aparelho: IP acessível da máquina da API.
npx expo-doctor
npx expo install --check
npm test
npm run test:coverage
npx expo start --clear
```

Para compilação local Android, instale/configure Android Studio, Android SDK e Java e execute npx expo run:android. Para iOS, em macOS com Xcode compatível com SDK 58 e CocoaPods, execute npx expo run:ios. Esses comandos geram projetos nativos locais; eles não integram este PR. Use cliente Expo compatível com SDK 58 ou gere novamente o cliente nativo após atualizar.

## Documentação oficial consultada

- https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/
- https://expo.dev/changelog/sdk-55
- https://expo.dev/changelog/sdk-56
- https://expo.dev/changelog/sdk-57
- https://expo.dev/changelog/sdk-58
- https://docs.expo.dev/versions/v58.0.0/

As versões exatas utilizadas vieram de bundledNativeModules.json dos pacotes expo oficiais de cada etapa e dos manifests/peerDependencies npm. O SDK 58 inclui mudanças obrigatórias de plataforma; preservar os fontes não garante suporte a todos os dispositivos antigos. O mínimo de iOS foi elevado pelo Expo durante as versões intermediárias.

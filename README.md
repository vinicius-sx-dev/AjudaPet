# AjudaPet

Aplicativo administrativo para um petshop. Organize a agenda por blocos, acompanhe a retirada e a devolução dos animais, registre recebimentos e compensações e prepare cobranças individuais pelo WhatsApp.

A aba Gestão reúne balanço semanal, fechamentos diários, ranking e horários fixos. Consulte [as regras da expansão](docs/POS_MVP_V1.md) e [a configuração das rotas de retirada e entrega](docs/ROTAS.md).

## Requisitos

- Git, Node.js 24 LTS (mínimo 22.18, que executa TypeScript diretamente) e npm. Versões usadas na verificação: Node 24.22.3 e npm 11.19.1.
- MySQL 8.4 e cliente MySQL. Docker Desktop com Compose é uma alternativa à instalação nativa.
- Android ou iOS com ambiente compatível com Expo SDK 58. O projeto usa Expo 58.1, React 19.3 e React Native 0.88.1.

## 1. Obter o projeto

```powershell
git clone https://github.com/vinicius-sx-dev/AjudaPet.git
cd AjudaPet
```

## 2. Preparar o MySQL

Com Docker Desktop aberto, na raiz do repositório:

```powershell
$env:AJUDAPET_MYSQL_PASSWORD = Read-Host "Senha local do usuário ajudapet"
$env:AJUDAPET_MYSQL_ROOT_PASSWORD = Read-Host "Senha local do root do MySQL"
docker compose up -d --wait mysql
docker compose ps
```

Guarde essas senhas localmente. A imagem inicializa as credenciais na primeira criação do volume. Se o volume já existir, use as credenciais que foram definidas na criação. Se já houver MySQL escutando na porta 3306, use a instalação existente ou altere a porta exposta em `compose.yaml` e na URL do banco.

Na instalação nativa, entre como administrador (`mysql -u root -p`) e execute:

```sql
CREATE DATABASE ajudapet CHARACTER SET utf8mb4;
CREATE USER 'ajudapet'@'localhost' IDENTIFIED BY 'SUBSTITUA_POR_UMA_SENHA_FORTE';
GRANT ALL PRIVILEGES ON ajudapet.* TO 'ajudapet'@'localhost';
```

## 3. Iniciar a API

```powershell
cd backend
Copy-Item .env.example .env
notepad .env
```

Preencha `DATABASE_URL` com o usuário do MySQL, senha, porta e banco criados. Se a senha contiver caracteres reservados como `@` ou `#`, codifique-a para uso na URL. Use `[uri]::EscapeDataString($senha)` no PowerShell. Gere um `JWT_SECRET` aleatório independente, de pelo menos 32 bytes. Exemplo para gerar o conteúdo no terminal:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Copie a saída para o campo `JWT_SECRET`. Escolha um `ADMIN_LOGIN` e uma `ADMIN_PASSWORD` (mínimo de 12 caracteres, máximo de 72 bytes). A inicialização cria a conta e os três serviços iniciais uma vez. Rodar o seed novamente preserva a senha e as alterações de catálogo.

```powershell
npm ci
npx prisma generate
npx prisma migrate deploy
npm run seed
npm run dev
```

`npm run dev` executa o TypeScript de `src` sem etapa de build. Em produção, `npm run build` gera `dist` e `npm start` executa o resultado, como faz o `Dockerfile`.

Quando a API ficar atrás de um proxy reverso, como na Northflank, defina `TRUST_PROXY=1`. Sem isso o limite de tentativas de login é compartilhado por todos os visitantes, e um invasor pode bloquear o acesso da loja.

Em outro terminal, verifique a conexão com o banco pela API:

```powershell
Invoke-RestMethod http://localhost:4000/health
```

## 4. Iniciar o aplicativo

Em outro terminal, a partir da raiz do projeto:

```powershell
cd mobile
Copy-Item .env.example .env
notepad .env
npm ci
npx expo start
```

Defina `EXPO_PUBLIC_API_URL` no arquivo do mobile antes de abrir o app:

| Ambiente | URL de exemplo |
| --- | --- |
| Android Emulator | `http://10.0.2.2:4000` |
| Celular na mesma rede que o computador | `http://192.168.1.20:4000` (substitua pelo IPv4 LAN de `ipconfig`) |
| Simulador iOS em macOS | `http://localhost:4000` |

Abra o QR code com um cliente Expo compatível com SDK 58 ou os atalhos do Expo para emulador/simulador. As dependências nativas utilizadas fazem parte dos módulos suportados pelo Expo Go desse SDK. Se o Expo Go disponível no seu dispositivo não aceitar o SDK 58, use um build local com `npx expo run:android` (Android Studio e SDK Android instalados) ou `npx expo run:ios` (macOS e Xcode). A execução nativa dessas alternativas depende das ferramentas do dispositivo. Se o dispositivo bloquear HTTP local em um build, aponte para um endpoint HTTPS acessível. Em produção, utilize HTTPS no endpoint público atrás de um proxy reverso. Restrinja a porta 4000 e o MySQL à rede apropriada.

Se o celular não acessar a API, abra `http://IP_DO_COMPUTADOR:4000/health` no próprio aparelho e confira Wi-Fi, IP e firewall. No Windows, quando necessário, libere a porta da API apenas no perfil de rede privada. Reinicie o Expo após alterar o arquivo `.env`. Nenhuma variável `EXPO_PUBLIC_*` deve conter segredos.

Para login inválido, confira a conta usada no primeiro seed e o código de resposta. Alterar as variáveis e rodar o seed novamente preserva as credenciais existentes. Para falha da migração, confirme se a URL usa MySQL, se o usuário tem privilégio sobre o schema informado e se a senha na URL está codificada. Consulte o identificador da requisição nos logs da API para falhas HTTP. Para incompatibilidade do Expo, rode `npx expo install --check`.

A aba **Ajuda** ensina a usar o aplicativo com vídeos curtos e passo a passo. Para alterar textos ou regravar vídeos, veja [docs/AJUDA.md](docs/AJUDA.md).

Quem já tem o aplicativo instalado precisa de um build nativo novo, porque a interface usa `expo-video`, `expo-font` e `react-native-svg`.

## 5. Testar

Para os testes de integração, crie um schema **descartável** separado e um usuário exclusivo. Em Docker, abra a sessão administrativa com `docker compose exec mysql mysql -u root -p`. Em MySQL nativo, use `mysql -u root -p`.

```sql
CREATE DATABASE ajudapet_test CHARACTER SET utf8mb4;
CREATE USER 'ajudapet_teste'@'localhost' IDENTIFIED BY 'SUBSTITUA_POR_UMA_SENHA_DISTINTA';
GRANT ALL PRIVILEGES ON ajudapet_test.* TO 'ajudapet_teste'@'localhost';
```

Para conexões via porta publicada do Docker, crie o usuário de teste como `'ajudapet_teste'@'%'` também no GRANT. A porta publicada pelo Compose fica restrita ao loopback. Configure `TEST_DATABASE_URL` no `backend/.env`. O script aceita somente MySQL local, nomes terminados em `_test` e um schema diferente do usado pela aplicação. Ele reinicializa esse banco antes dos testes.

```powershell
# Em backend
npm run typecheck
npm test
npm run test:coverage
npm run test:integration
# Em mobile
npm run typecheck
npm test
npm run test:coverage
npx expo install --check
npx expo export --platform all
```

Para colocar a API no ar, siga [docs/HOSPEDAGEM.md](docs/HOSPEDAGEM.md).

Consulte as [regras do MVP](docs/MVP_V3.md), o [contrato REST](docs/API.md) e os [resultados de teste](docs/TESTES.md). A [auditoria da V2.2](docs/AUDITORIA_V2_2.md) registra os defeitos encontrados, as correções e as pendências.

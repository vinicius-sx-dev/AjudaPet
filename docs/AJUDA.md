# Aba Ajuda e sistema visual

## Onde fica cada parte

| Parte | Arquivo |
|---|---|
| Assuntos, passos e textos | `mobile/src/ajudaConteudo.ts` |
| Telas da ajuda e tocador | `mobile/src/ajuda.tsx` |
| Vídeos e imagens (viajam dentro do aplicativo, funcionam sem internet) | `mobile/assets/ajuda/` |
| Gravador, API fictícia e mapa simulado | `mobile/ferramentas/ajuda/` |
| Cores, fontes, mascote e ícones | `mobile/src/theme.ts`, `mobile/src/marca.tsx` |
| Barra de abas | `mobile/src/barra.tsx` |

Para mudar só um texto, edite `ajudaConteudo.ts`. Todo vídeo precisa do passo a passo escrito: ele atende quem usa leitor de tela e quem não consegue abrir o vídeo.

## Regras visuais

- Magenta: algo acontece ao tocar. Preto: o que já está escolhido. Verde: WhatsApp.
- O rosto do pet indica só a espécie. Não use para identificar o animal na devolução.
- Situação sempre com texto, nunca só com cor.
- Texto e botões têm contraste mínimo de 4,5:1. Bordas de campo, 3:1.

## Refazer vídeos e imagens

Refaça quando uma tela mostrada mudar. O gravador usa o aplicativo real em uma versão web temporária, ligado à API real com dados inventados. Nenhuma mensagem é enviada e o Google Maps é simulado.

Precisa de: MySQL local, Python 3 com `playwright`, `numpy` e `pillow`, `ffmpeg` e Google Chrome em `/usr/bin/google-chrome`. Foi feito em Linux. No Windows, use o WSL.

**Todos os dados do banco indicado são apagados.** O servidor recusa bancos que não sejam locais ou cujo nome não termine em `_test`.

1. API fictícia, em `backend`, com as migrations já aplicadas no banco `ajudapet_demo_test`:

   ```bash
   export DATABASE_URL="mysql://USUARIO:SENHA@127.0.0.1:3306/ajudapet_demo_test"
   npx prisma migrate deploy
   node ../mobile/ferramentas/ajuda/servidor.ts
   ```

2. Versão web, em uma **cópia** de `mobile`, para não adicionar dependências ao aplicativo:

   ```bash
   cp -r mobile /tmp/ajudapet-web && cd /tmp/ajudapet-web
   cp ferramentas/ajuda/web/metro.config.js .
   npm install --no-save react-dom@19.3.0 react-native-web@0.21.4
   EXPO_PUBLIC_API_URL=http://127.0.0.1:4556 npx expo export --platform web --output-dir /tmp/ajudapet-site
   python3 -m http.server 4557 --directory /tmp/ajudapet-site
   ```

3. Gravação, em `mobile/ferramentas/ajuda`:

   ```bash
   python3 gravar.py                 # tudo
   python3 gravar.py mover imagens   # só alguns
   ```

O gravador atualiza sozinho a duração em `ajudaConteudo.ts`. Assista ao resultado antes de publicar. Os testes conferem se cada arquivo existe, tem duração e aparece na proporção certa. Eles não avaliam o que o vídeo mostra.

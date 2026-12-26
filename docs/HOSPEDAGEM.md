# Hospedagem

Um servidor Ubuntu roda tudo: API, MySQL e HTTPS. Só as portas 80 e 443 ficam públicas. O mesmo instalador serve para a Oracle gratuita e para qualquer VPS com Ubuntu 24.04 e 2 GB de memória ou mais.

## Antes de escolher a Oracle gratuita

Consultado em 25/12/2026 na [lista de recursos](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm) e nas [perguntas frequentes](https://www.oracle.com/br/cloud/free/faq/):

- Não é um plano só para CNPJ. A Oracle aceita uma conta gratuita por pessoa jurídica e pede cartão de crédito físico, sem pré-pago nem virtual.
- O limite ARM é de 2 OCPUs e 12 GB. O AjudaPet usa metade.
- **A Oracle pode recuperar máquinas ociosas** (7 dias com CPU, rede e memória abaixo de 20%). Um petshop usa pouco e pode cair nessa regra. A página não garante que contas pagas por uso fiquem isentas.
- Não há garantia de disponibilidade nem suporte da Oracle no plano gratuito.

Por isso, configure a cópia fora do servidor (passo 5) antes de cadastrar clientes reais. Com ela, montar outro servidor leva poucos comandos.

## 1. Criar o servidor na Oracle

1. Crie a conta em <https://www.oracle.com/br/cloud/free/>. Escolha a região Brazil East (São Paulo) ou Brazil Southeast (Vinhedo). **A região não pode ser trocada depois.**
2. Em Compute, Instances, crie uma instância:
   - Imagem: Canonical Ubuntu 24.04.
   - Shape: Ampere `VM.Standard.A1.Flex`, 1 OCPU e 6 GB. Não use a `E2.1.Micro`, de 1 GB.
   - Rede: com IP público. Baixe a chave SSH e guarde bem.
   - Se aparecer "Out of host capacity", tente mais tarde ou em outro domínio de disponibilidade.
3. Em Networking, Reserved public IPs, reserve um IP e associe à máquina, para o endereço não mudar.
4. Na Security List da sub-rede, libere entrada TCP de `0.0.0.0/0` para as portas 80 e 443. Não libere 3306 nem 4000.

Em outra VPS, basta criar um Ubuntu 24.04 e liberar as portas 80 e 443.

## 2. Apontar um domínio

O aplicativo exige HTTPS, e o certificado exige um domínio. Crie um registro **A**, como `api.sualoja.com.br`, com o IP do servidor. Se ainda não tiver domínio, um subdomínio gratuito, como os do DuckDNS, funciona para testar.

## 3. Instalar

No PowerShell do seu computador:

```powershell
ssh -i CAMINHO_DA_CHAVE ubuntu@IP_DO_SERVIDOR
```

No servidor:

```bash
git clone https://github.com/vinicius-sx-dev/AjudaPet.git
cd AjudaPet
sudo bash implantacao/instalar.sh
```

O instalador pergunta o domínio, o identificador e a senha do aplicativo. As senhas internas são geradas no servidor. No fim, abra `https://SEU_DOMINIO/health` no celular: deve aparecer `"status":"ok"`.

Guarde uma cópia de `implantacao/.env` e `implantacao/.env.api` em um gerenciador de senhas. Não envie esses arquivos ao GitHub.

## 4. Gerar o aplicativo com o endereço novo

Em `mobile`, no seu computador:

```powershell
npx eas-cli login
npx eas-cli env:create --environment preview --name EXPO_PUBLIC_API_URL --value https://SEU_DOMINIO --visibility plaintext
npx eas-cli build --platform android --profile preview
```

O resultado é um APK para instalar no celular da loja. Se a variável já existir, use `env:update`.

## 5. Copiar os dados para fora do servidor

O banco é copiado todo dia às 3h30 para `/var/backups/ajudapet`, com 14 dias guardados. Para enviar também ao armazenamento gratuito da Oracle:

1. Em Storage, Buckets, crie um bucket **privado**.
2. Nele, crie uma Pre-Authenticated Request para o bucket, do tipo que permite **somente gravar objetos**, com validade longa. Anote a data de vencimento: depois dela o envio falha.
3. Cole o endereço em `BACKUP_URL=` no arquivo `implantacao/.env` (`sudo nano implantacao/.env`).
4. Teste: `sudo bash implantacao/backup.sh`. O arquivo deve aparecer no bucket.
5. Crie uma regra de ciclo de vida no bucket para apagar cópias antigas, por exemplo após 60 dias.

Se a conta inteira for encerrada, o bucket vai junto. Baixe uma cópia para o seu computador de tempos em tempos. Ela contém dados de clientes, então guarde em local protegido.

## Dia a dia

| Tarefa | Comando, na pasta `AjudaPet` |
|---|---|
| Atualizar para a `main` | `sudo bash implantacao/atualizar.sh` |
| Copiar agora | `sudo bash implantacao/backup.sh` |
| Restaurar | `sudo bash implantacao/restaurar.sh ARQUIVO.sql.gz` |
| Trocar a senha do aplicativo | `sudo bash implantacao/trocar-senha.sh` |
| Ver mensagens da API | `sudo docker compose -f implantacao/compose.yaml logs --tail 100 api` |
| Ver a última cópia | `systemctl status ajudapet-backup` |

Para mudar de servidor: instale no novo, copie o último `.sql.gz` para ele, rode `restaurar.sh` e troque o IP no domínio.

As rotas do Google Maps são opcionais. Para ativar, preencha as chaves em `implantacao/.env.api`, conforme [ROTAS.md](ROTAS.md), e rode `instalar.sh` de novo.

## Se algo não funcionar

| Sintoma | Verifique |
|---|---|
| `/health` não abre | Portas 80 e 443 na Security List e IP no registro A |
| Aviso de certificado | `sudo docker compose -f implantacao/compose.yaml logs caddy`. O domínio precisa apontar para o servidor |
| API reinicia sem parar | Mensagens da API. Não apague o volume do banco |

Não use `iptables -F` para abrir portas: isso derruba a rede dos contêineres.

## Alternativa: hospedagem por contêiner

Serviços como a Northflank podem usar o `Dockerfile` da raiz, com um MySQL 8.4 à parte. Porta 4000, verificação em `/health`, uma única réplica e estas variáveis: `DATABASE_URL`, `JWT_SECRET` (32 bytes ou mais), `TRUST_PROXY=1` e `INADIMPLENCIA_WORKER=1`. As migrations rodam ao iniciar. Para criar o acesso, defina `ADMIN_LOGIN` e `ADMIN_PASSWORD`, rode `node dist/prisma/seed.js` uma vez no contêiner e remova as duas variáveis. As cópias do banco ficam por conta do serviço.

Na Northflank, confira em Build options se o serviço usa o arquivo `/Dockerfile` do repositório. Um Dockerfile copiado para o painel não acompanha as mudanças do código.

## O que foi verificado

A cada envio, o GitHub Actions executa `implantacao/testar.sh` em máquinas x86 e ARM: instala, acessa por HTTPS, copia, restaura, troca a senha e reinicia. Não são cobertos pelo teste: a emissão do certificado público, o painel da Oracle, o envio ao bucket e o APK.

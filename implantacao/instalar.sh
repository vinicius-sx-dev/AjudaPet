#!/usr/bin/env bash
# Instala o AjudaPet em um servidor Ubuntu. Pode ser repetido: senhas e dados existentes são preservados.
source "$(dirname "$0")/comum.sh"

if ! docker compose version >/dev/null 2>&1; then
  echo "Instalando o Docker..."
  apt-get update -q
  DEBIAN_FRONTEND=noninteractive apt-get install -yq docker.io docker-compose-v2 docker-buildx
  systemctl enable --now docker
fi

# Servidores com pouca memória não conseguem compilar sem área de troca.
if [ "$(awk '/MemTotal/ {print $2}' /proc/meminfo)" -lt 3000000 ] && [ -z "$(swapon --noheadings)" ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

mascara="$(umask)"; umask 077
if [ ! -f .env ]; then
  # O MySQL só aceita as senhas na primeira criação do volume.
  if docker volume inspect ajudapet_mysql >/dev/null 2>&1; then
    falhar "já existe um banco, mas implantacao/.env sumiu. Recupere esse arquivo antes de continuar."
  fi
  [ -n "${DOMINIO:-}" ] || read -rp "Domínio da API, sem https:// (ex.: api.sualoja.com.br): " DOMINIO
  [[ "$DOMINIO" =~ ^[A-Za-z0-9.-]+$ ]] || falhar "domínio inválido: $DOMINIO"
  printf 'DOMINIO=%s\nMYSQL_PASSWORD=%s\nMYSQL_ROOT_PASSWORD=%s\n# Endereço para enviar as cópias para fora do servidor. Veja docs/HOSPEDAGEM.md.\nBACKUP_URL=\n' \
    "$DOMINIO" "$(openssl rand -hex 24)" "$(openssl rand -hex 24)" > .env
fi
if [ ! -f .env.api ]; then
  printf 'JWT_SECRET=%s\nINADIMPLENCIA_WORKER=1\n# Opcionais. Veja docs/ROTAS.md.\n# GOOGLE_MAPS_API_KEY=\n# GOOGLE_MAPS_STATIC_SECRET=\n' "$(openssl rand -hex 32)" > .env.api
fi
umask "$mascara"
DOMINIO="$(sed -n 's/^DOMINIO=//p' .env)"
getent ahostsv4 "$DOMINIO" >/dev/null || falhar "o domínio $DOMINIO ainda não aponta para nenhum servidor. Crie o registro DNS e rode de novo."

docker compose up -d --build --wait --wait-timeout 300

if [ "$(no_banco 'mysql -N -u"$MYSQL_USER" ajudapet -e "SELECT COUNT(*) FROM Administrador"')" = 0 ]; then
  [ -n "${ADMIN_LOGIN:-}" ] || read -rp "Identificador para entrar no aplicativo: " ADMIN_LOGIN
  [ -n "${ADMIN_PASSWORD:-}" ] || { read -rsp "Senha (mínimo de 12 caracteres): " ADMIN_PASSWORD; echo; }
  export ADMIN_LOGIN ADMIN_PASSWORD
  docker compose exec -T -e ADMIN_LOGIN -e ADMIN_PASSWORD api node dist/prisma/seed.js
fi

cat > /etc/systemd/system/ajudapet-backup.service <<S
[Unit]
Description=Cópia do banco do AjudaPet
[Service]
Type=oneshot
ExecStart=/usr/bin/env bash "$PASTA/backup.sh"
S
cat > /etc/systemd/system/ajudapet-backup.timer <<S
[Unit]
Description=Cópia diária do banco do AjudaPet
[Timer]
OnCalendar=*-*-* 03:30:00 America/Sao_Paulo
Persistent=true
[Install]
WantedBy=timers.target
S
systemctl daemon-reload
systemctl enable --now ajudapet-backup.timer

echo "Pronto. Confira no celular: https://$DOMINIO/health"
grep -q '^BACKUP_URL=.' .env || echo "Atenção: as cópias ficam só neste servidor. Configure BACKUP_URL (docs/HOSPEDAGEM.md)."

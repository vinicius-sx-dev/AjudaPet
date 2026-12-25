#!/usr/bin/env bash
# Substitui todos os dados atuais pelos de uma cópia. Uso: sudo bash implantacao/restaurar.sh ARQUIVO.sql.gz
[ -f "${1:-}" ] || { echo "Informe o arquivo da cópia (.sql.gz)." >&2; exit 1; }
arquivo="$(realpath "$1")"
source "$(dirname "$0")/comum.sh"
gzip -dc "$arquivo" | tail -1 | grep -q 'Dump completed' || falhar "este arquivo não é uma cópia completa."
if [ "${CONFIRMAR:-}" != RESTAURAR ]; then
  read -rp "Os dados atuais serão substituídos. Digite RESTAURAR para continuar: " CONFIRMAR
  [ "$CONFIRMAR" = RESTAURAR ] || falhar "nada foi alterado."
fi
docker compose up -d --wait mysql
docker compose stop api
echo "Cópia de segurança dos dados atuais: $(bash backup.sh)"
no_banco 'mysql -u"$MYSQL_USER" -e "DROP DATABASE ajudapet; CREATE DATABASE ajudapet CHARACTER SET utf8mb4"'
gzip -dc "$arquivo" | no_banco 'mysql -u"$MYSQL_USER" ajudapet'
docker compose up -d --wait --wait-timeout 300
echo "Dados restaurados."

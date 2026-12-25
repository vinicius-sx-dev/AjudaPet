#!/usr/bin/env bash
# Copia o banco para /var/backups/ajudapet, guarda 14 dias e envia para fora se BACKUP_URL estiver definida.
source "$(dirname "$0")/comum.sh"
umask 077
mkdir -p "$COPIAS"
arquivo="$COPIAS/ajudapet-$(date -u +%Y%m%d-%H%M%S).sql.gz"
trap 'rm -f "$arquivo.parcial"' EXIT
no_banco 'mysqldump -u"$MYSQL_USER" --single-transaction --no-tablespaces ajudapet' | gzip > "$arquivo.parcial"
gzip -dc "$arquivo.parcial" | tail -1 | grep -q 'Dump completed' || falhar "a cópia ficou incompleta."
mv "$arquivo.parcial" "$arquivo"
find "$COPIAS" -name 'ajudapet-*.sql.gz' -mtime +14 -delete
destino="$(sed -n 's/^BACKUP_URL=//p' .env)"
if [ -n "$destino" ]; then
  # O endereço é secreto: vai pela entrada padrão para não aparecer na lista de processos.
  printf 'url = "%s/%s"\n' "${destino%/}" "$(basename "$arquivo")" | curl -fsS --retry 3 -T "$arquivo" -K - || falhar "a cópia local foi feita, mas o envio para fora falhou."
fi
echo "$arquivo"

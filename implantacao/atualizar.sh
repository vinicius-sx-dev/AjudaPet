#!/usr/bin/env bash
# Copia o banco, baixa a versão nova da main e reinicia.
source "$(dirname "$0")/comum.sh"
bash backup.sh
sudo -u "$(stat -c %U ..)" git -C .. pull --ff-only
docker compose up -d --build --wait --wait-timeout 300
docker image prune -f >/dev/null
echo "Atualizado."

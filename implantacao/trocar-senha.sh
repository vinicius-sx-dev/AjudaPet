#!/usr/bin/env bash
# Troca a senha de acesso ao aplicativo. Sessões abertas em outros aparelhos são encerradas.
source "$(dirname "$0")/comum.sh"
[ -n "${ADMIN_PASSWORD:-}" ] || { read -rsp "Senha nova (mínimo de 12 caracteres): " ADMIN_PASSWORD; echo; }
export ADMIN_PASSWORD
docker compose exec -T -e ADMIN_PASSWORD -e REDEFINIR_SENHA=1 api node dist/prisma/seed.js
sed -i "s/^JWT_SECRET=.*/JWT_SECRET=$(openssl rand -hex 32)/" .env.api
docker compose up -d --wait --wait-timeout 300

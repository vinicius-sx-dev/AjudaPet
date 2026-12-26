#!/usr/bin/env bash
# Ensaio completo em máquina descartável (GitHub Actions). Instala, usa, copia, restaura e troca a senha.
export DOMINIO=localhost ADMIN_LOGIN=loja ADMIN_PASSWORD=senha-ficticia-de-teste
source "$(dirname "$0")/comum.sh"
[ "${CI:-}" = true ] || falhar "este teste apaga dados e só roda no CI."
pedir() { curl -ksS --fail-with-body "https://localhost$1" -H 'Content-Type: application/json' "${@:2}"; }
entrar() { pedir /auth/login -d "{\"login\":\"loja\",\"senha\":\"$1\"}" | jq -er .dados.token; }
servicos() { pedir /servicos -H "Authorization: Bearer $token" | jq '.dados | length'; }
conferir() { [ "$2" = "$3" ] || falhar "$1: esperado $3, veio $2"; echo "ok  $1"; }

bash instalar.sh
conferir "saúde por HTTPS" "$(pedir /health | jq -r .dados.status)" ok
token="$(entrar "$ADMIN_PASSWORD")"
conferir "catálogo inicial" "$(servicos)" 3
senhas="$(sha256sum .env .env.api)"
bash instalar.sh
conferir "reinstalar preserva as senhas" "$(sha256sum .env .env.api)" "$senhas"
conferir "a sessão continua válida" "$(servicos)" 3
conferir "banco e API sem porta pública" "$(docker ps --format '{{.Ports}}' | grep -oE '(0\.0\.0\.0|\[::\]):[0-9]+' | grep -oE '[0-9]+$' | sort -u | xargs)" "443 80"
conferir "API sem privilégio de root" "$(docker compose exec -T api id -un)" node

systemctl start ajudapet-backup.service
copia="$(find "$COPIAS" -name '*.sql.gz' | sort | tail -1)"
[ -n "$copia" ] || falhar "o agendamento não gerou cópia"
pedir /servicos -H "Authorization: Bearer $token" -d '{"nome":"Depois da cópia"}' >/dev/null
conferir "serviço incluído" "$(servicos)" 4
CONFIRMAR=RESTAURAR bash restaurar.sh "$copia"
conferir "restauração volta ao estado da cópia" "$(servicos)" 3

ADMIN_PASSWORD=outra-senha-ficticia bash trocar-senha.sh
conferir "sessão antiga encerrada" "$(curl -ks -o /dev/null -w '%{http_code}' https://localhost/servicos -H "Authorization: Bearer $token")" 401
conferir "senha antiga recusada" "$(curl -ks -o /dev/null -w '%{http_code}' https://localhost/auth/login -H 'Content-Type: application/json' -d "{\"login\":\"loja\",\"senha\":\"$ADMIN_PASSWORD\"}")" 401
token="$(entrar outra-senha-ficticia)"
conferir "senha nova aceita" "$(servicos)" 3

# Hospedagens com um Dockerfile próprio, sem etapa de compilação, chamam só `npm start`.
docker compose stop api
docker compose run -d --rm --name sem-dist --user root api sh -c 'rm -rf dist && exec npm start' >/dev/null
sem_dist=falhou
for _ in $(seq 30); do
  sleep 1
  if docker exec sem-dist node -e "fetch('http://127.0.0.1:4000/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"; then sem_dist=ok; break; fi
done
[ "$sem_dist" = ok ] || docker logs --tail 40 sem-dist || true
docker rm -f sem-dist >/dev/null 2>&1 || true
conferir "npm start sem código compilado" "$sem_dist" ok

docker compose down
docker compose up -d --wait --wait-timeout 300
conferir "dados sobrevivem ao reinício" "$(servicos)" 3

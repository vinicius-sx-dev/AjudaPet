# shellcheck shell=bash disable=SC2034
# Base dos outros scripts. Não execute direto.
set -euo pipefail
PASTA="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COPIAS=/var/backups/ajudapet
falhar() { echo "Erro: $*" >&2; exit 1; }
[ "$EUID" = 0 ] || falhar "rode com sudo, por exemplo: sudo bash $0"
cd "$PASTA"
no_banco() { docker compose exec -T mysql sh -c "MYSQL_PWD=\"\$MYSQL_PASSWORD\" $1"; }

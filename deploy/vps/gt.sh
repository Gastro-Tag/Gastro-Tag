#!/bin/sh
# Roda um comando apontado para um cliente. Sem argumentos, lista os clientes.
#   ./deploy/vps/gt.sh bistro docker compose ps
#   ./deploy/vps/gt.sh bistro docker compose logs --tail 50 api
#   ./deploy/vps/gt.sh bistro ./scripts/backup-agora.sh
#   ./deploy/vps/gt.sh bistro ./scripts/restaurar.sh <arquivo.dump> <banco>
set -eu
. "$(dirname "$0")/comum.sh"
conferir_acesso

if [ "$#" -eq 0 ]; then listar_clientes; exit 0; fi
usar_cliente "$1"; shift
[ "$#" -gt 0 ] || { erro "informe o comando."; exit 2; }
exec "$@"

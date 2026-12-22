#!/bin/sh
# Prepara a VPS (uma vez): pastas, rede e proxy HTTPS. Pode repetir sem estragar nada.
#   sudo ./deploy/vps/preparar.sh
set -eu
. "$(dirname "$0")/comum.sh"

umask 077
mkdir -p "$GT_DADOS/clientes" "$GT_DADOS/proxy/clientes"
if ! docker network inspect gastrotag_proxy >/dev/null 2>&1; then
  docker network create --subnet "$GT_REDE_CIDR" gastrotag_proxy >/dev/null
fi
cd "$GT_RAIZ/deploy/vps/proxy"
docker compose up -d
echo "Pronto. Crie um cliente com: ./deploy/vps/novo-cliente.sh <cliente> <endereco> <email-do-admin> [fuso]"

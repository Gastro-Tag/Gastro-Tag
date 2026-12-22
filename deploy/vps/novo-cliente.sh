#!/bin/sh
# Cria a instalação de um cliente: segredos próprios, banco, API, site, backup e endereço HTTPS.
#   ./deploy/vps/novo-cliente.sh <cliente> <endereco> <email-do-admin> [fuso]
#   ./deploy/vps/novo-cliente.sh bistro bistro.exemplo.com.br admin@bistro.com.br America/Manaus
# Falhou no meio? Rode de novo com os mesmos dados: os segredos já criados são mantidos.
# O endereço (DNS tipo A) já deve apontar para esta VPS, para o certificado sair.
set -eu
. "$(dirname "$0")/comum.sh"

if [ "$#" -lt 3 ] || [ "$#" -gt 4 ]; then sed -n '3,4p' "$0" >&2; exit 2; fi
CLIENTE="$1"; ENDERECO="$2"; EMAIL="$3"; FUSO="${4:-America/Manaus}"
validar_cliente "$CLIENTE"
printf '%s' "$ENDERECO" | grep -Eq '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$' || { erro "endereço inválido: '$ENDERECO'."; exit 2; }
printf '%s' "$EMAIL" | grep -Eq '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$' || { erro "e-mail inválido."; exit 2; }
printf '%s' "$FUSO" | grep -Eq '^[A-Za-z_]+/[A-Za-z_/]+$' || { erro "fuso inválido: '$FUSO'."; exit 2; }
[ -d "$GT_DADOS/proxy/clientes" ] || { erro "rode antes ./deploy/vps/preparar.sh"; exit 1; }
PASTA="$GT_DADOS/clientes/$CLIENTE"
RETOMAR=0
if [ -f "$PASTA/.env" ]; then
  if [ -f "$GT_DADOS/proxy/clientes/$CLIENTE.caddy" ] && [ ! -f "$PASTA/criacao-incompleta" ]; then
    erro "o cliente '$CLIENTE' já existe; nada foi alterado."; exit 1
  fi
  grep -qxF "CORS_ORIGIN=https://$ENDERECO" "$PASTA/.env" && grep -qxF "ADMIN_EMAIL=$EMAIL" "$PASTA/.env" ||
    { erro "a criação de '$CLIENTE' começou com outro endereço ou e-mail. Use os mesmos."; exit 1; }
  RETOMAR=1
  echo "Retomando a criação de '$CLIENTE'."
elif docker volume inspect "gt-${CLIENTE}_postgres_data" >/dev/null 2>&1; then
  erro "já existe um banco antigo desse cliente (volume gt-${CLIENTE}_postgres_data); use outro nome ou restaure o .env dele."
  exit 1
fi
if [ "$RETOMAR" = 0 ] && grep -qsxF "$ENDERECO {" "$GT_DADOS"/proxy/clientes/*.caddy; then erro "o endereço já é de outro cliente."; exit 1; fi

if [ "$RETOMAR" = 1 ]; then VERSAO="$(sed -n 's/^GT_VERSAO=//p' "$PASTA/.env")"; else VERSAO="${GT_VERSAO:-$(versao_do_codigo)}"; fi
construir_imagens "$VERSAO"
# Fuso errado impediria a API de subir: confere antes de criar qualquer coisa.
docker run --rm "gastrotag-api:$VERSAO" node -e 'new Intl.DateTimeFormat("pt-BR",{timeZone:process.argv[1]})' "$FUSO" >/dev/null 2>&1 ||
  { erro "fuso inválido: '$FUSO' (ex.: America/Manaus, America/Sao_Paulo)."; exit 2; }

umask 077
segredo() { openssl rand -hex "$1"; }
mkdir -p "$PASTA"
: > "$PASTA/criacao-incompleta"
if [ "$RETOMAR" = 0 ]; then
cat > "$PASTA/.env.novo" <<EOF
GT_CLIENTE=$CLIENTE
GT_VERSAO=$VERSAO
POSTGRES_USER=gastrotag
POSTGRES_PASSWORD=$(segredo 24)
POSTGRES_DB=gastrotag
JWT_ACCESS_SECRET=$(segredo 32)
JWT_REFRESH_SECRET=$(segredo 32)
ADMIN_EMAIL=$EMAIL
ADMIN_PASSWORD=$(segredo 10)
ADMIN_SYNC_ON_BOOT=false
KITCHEN_TIME_ZONE=$FUSO
CAP_DISCARD_TO_ORIGINAL_EXPIRY=true
MAX_BACKDATE_DAYS=2
CORS_ORIGIN=https://$ENDERECO
TRUSTED_PROXY_CIDR=$GT_REDE_CIDR
REAL_IP_HEADER=X-Real-IP
BACKUP_HORARIO=03:00
BACKUP_RETENCAO=14
EOF
mv "$PASTA/.env.novo" "$PASTA/.env"
fi

usar_cliente "$CLIENTE"
if ! docker compose up -d --wait --wait-timeout 180; then
  erro "o sistema não ficou pronto. Veja: ./deploy/vps/gt.sh $CLIENTE docker compose logs api. Depois rode este comando de novo."
  exit 1
fi

# X-Real-IP é sobrescrito pelo Caddy: o visitante não consegue forjar o próprio IP.
cat > "$GT_DADOS/proxy/clientes/$CLIENTE.caddy" <<EOF
$ENDERECO {
	header Strict-Transport-Security "max-age=31536000"
	reverse_proxy gt-$CLIENTE:8080 {
		header_up X-Real-IP {remote_host}
	}
}
EOF
chmod 644 "$GT_DADOS/proxy/clientes/$CLIENTE.caddy"
recarregar_proxy
rm -f "$PASTA/criacao-incompleta"

echo
echo "Cliente no ar: https://$ENDERECO (totem: https://$ENDERECO/totem/login)"
echo "Entrada inicial: $EMAIL, senha em ADMIN_PASSWORD no arquivo $PASTA/.env"
echo "Troque a senha no primeiro acesso e cadastre um segundo administrador."

#!/bin/sh
# Copia os backups de todos os clientes para fora da VPS, cifrados (restic). Agende no cron, 1x por dia.
#   ./deploy/vps/backup-externo.sh                         faz o backup de todos
#   ./deploy/vps/backup-externo.sh restaurar <cliente> <pasta>   traz o mais recente para uma pasta
# Configuração em $GT_DADOS/backup.env (modelo: deploy/vps/backup.env.example).
# Faz um dump novo antes: copiar um dump velho daria a falsa impressão de estar protegido.
set -eu
. "$(dirname "$0")/comum.sh"

CONF="$GT_DADOS/backup.env"
conferir_acesso
[ -f "$CONF" ] || { erro "crie $CONF a partir de deploy/vps/backup.env.example."; exit 1; }
RESTIC_IMAGEM="restic/restic:0.18.1"
caminho() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
restic() { docker run --rm --hostname gastrotag --env-file "$(caminho "$CONF")" -v gastrotag_restic_cache:/root/.cache ${RESTIC_EXTRA:-} "$@"; }

if [ "${1:-}" = "restaurar" ]; then
  [ "$#" -eq 3 ] || { sed -n '4p' "$0" >&2; exit 2; }
  validar_cliente "$2"; mkdir -p "$3"; destino="$(cd "$3" && pwd)"
  restic -v "$(caminho "$destino"):/destino" "$RESTIC_IMAGEM" restore latest --tag "$2" --target /destino
  echo "Arquivos em $destino/dados/$2 (dumps) e $destino/config/$2 (.env com os segredos)."
  exit 0
fi

restic "$RESTIC_IMAGEM" cat config >/dev/null 2>&1 || restic "$RESTIC_IMAGEM" init
# Só remove travas velhas (VPS reiniciada no meio de um backup).
restic "$RESTIC_IMAGEM" unlock >/dev/null || true
falhas=0; copiados=0
# Todas as pastas, não só as com .env: um cliente quebrado precisa aparecer como falha.
for pasta in "$GT_DADOS"/clientes/*/; do
  [ -d "$pasta" ] || continue
  cliente="$(basename "$pasta")"
  if (
    usar_cliente "$cliente" && ./scripts/backup-agora.sh >/dev/null &&
    restic -v "gt-${cliente}_backups_data:/dados/$cliente:ro" -v "$(caminho "$GT_DADOS/clientes/$cliente"):/config/$cliente:ro" \
      "$RESTIC_IMAGEM" backup --quiet --tag "$cliente" "/dados/$cliente" "/config/$cliente"
  ); then echo "[$cliente] copiado."; copiados=$((copiados + 1)); else erro "[$cliente] backup externo FALHOU."; falhas=$((falhas + 1)); fi
done
restic "$RESTIC_IMAGEM" forget --quiet --group-by tags --keep-daily 14 --keep-weekly 8 --keep-monthly 6 --prune || falhas=$((falhas + 1))
[ "$copiados" -gt 0 ] || { erro "nenhum cliente foi copiado."; exit 1; }
[ "$falhas" -eq 0 ] || exit 1

# Aviso de "deu certo": o serviço de monitoramento alerta quando este sinal NÃO chega.
AVISO="$(sed -n 's/^AVISO_BACKUP_URL=//p' "$CONF" | tail -n 1)"
if [ -n "$AVISO" ]; then curl -fsS -m 20 --retry 3 -o /dev/null "$AVISO" || erro "backup feito, mas o aviso não foi enviado."; fi
echo "Backup externo concluído."

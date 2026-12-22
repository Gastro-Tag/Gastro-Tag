#!/bin/sh
# Atualiza um cliente ou todos, um de cada vez, para a versão do código desta pasta.
#   git pull && ./deploy/vps/atualizar.sh bistro     (comece por um)
#   ./deploy/vps/atualizar.sh todos
# Para cada um: para a API, faz backup, sobe a versão nova e espera ficar saudável. Se falhar, volta
# o banco e a versão de antes e PARA: os clientes seguintes não são tocados.
# Interrompido no meio (conexão caiu, Ctrl+C)? Rode de novo: ele retoma de onde parou.
# A cozinha fica sem etiquetar enquanto a API reinicia: rode fora do horário de serviço.
set -eu
. "$(dirname "$0")/comum.sh"

[ "$#" -eq 1 ] || { sed -n '3,4p' "$0" >&2; exit 2; }
conferir_acesso
if [ "$1" = "todos" ]; then CLIENTES="$(listar_clientes)"; else validar_cliente "$1"; CLIENTES="$1"; fi
[ -n "$CLIENTES" ] || { erro "nenhum cliente cadastrado."; exit 1; }
NOVA="${GT_VERSAO:-$(versao_do_codigo)}"
construir_imagens "$NOVA"

cliente=""
trap 'erro "interrompido em [$cliente]. A cozinha pode estar PARADA: rode o mesmo comando de novo."; exit 130' HUP INT TERM

subir() { docker compose up -d --wait --wait-timeout "${GT_ESPERA:-180}"; }

# Andamento gravado em disco, para retomar depois de uma interrupção:
#   trocando  a versão nova está sendo testada;  voltando  o banco está sendo restaurado;
#   voltou    banco e versão antigos no lugar, falta só subir.
marcar() { printf '%s\n%s\n%s\n' "$1" "$antiga" "$dump" > "$MARCA.novo" && [ "$(wc -l < "$MARCA.novo")" -eq 3 ] && mv "$MARCA.novo" "$MARCA"; }

desfazer() {
  carimbo="$(date +%Y%m%d%H%M%S)"
  docker compose logs --no-color --tail 200 api > "$PASTA/falha-$carimbo.log" 2>&1 || true
  docker compose stop api || return 1
  docker compose up -d --wait db backup || return 1
  marcar voltando || return 1
  gravar_versao "$antiga" || return 1
  existe="$(docker compose exec -T backup psql -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$banco'" </dev/null | tr -d '\r')" || return 1
  if [ "$existe" = "1" ]; then
    # O banco que falhou é guardado com outro nome, não apagado.
    docker compose exec -T backup psql -d postgres -v ON_ERROR_STOP=1 -qc "ALTER DATABASE \"$banco\" RENAME TO \"${banco}_falhou_$carimbo\"" </dev/null || return 1
  fi
  docker compose exec -T -e CONFIRMA_BANCO="$banco" backup sh -c \
    'tr -d "\r" < /scripts/restaurar-postgres.sh > /tmp/restaurar-postgres.sh && sh /tmp/restaurar-postgres.sh "$1" "$2"' \
    sh "/backups/$dump" "$banco" </dev/null || return 1
  marcar voltou || return 1
  subir || return 1
  rm -f "$MARCA"
}

voltar() {
  erro "[$cliente] a versão nova não subiu; voltando para $antiga."
  if desfazer; then
    erro "[$cliente] voltou a funcionar na versão $antiga. Log da falha em $PASTA. Se alguma etiqueta foi criada durante a tentativa, ela está só no banco ${banco}_falhou_*."
  else
    erro "[$cliente] NÃO VOLTOU SOZINHO: a cozinha está PARADA. Rode o mesmo comando de novo; se repetir, veja deploy/vps/README.md. Backup de antes: $dump."
  fi
  return 1
}

# Chamada com "||": aqui o set -e não vale, então cada passo confere o próprio erro.
atualizar_um() {
  usar_cliente "$cliente" || return 1
  PASTA="$GT_DADOS/clientes/$cliente"; MARCA="$PASTA/atualizacao-em-andamento"
  banco="$(ler_env POSTGRES_DB)"; atual="$(ler_env GT_VERSAO)"
  if [ -z "$atual" ] || [ -z "$banco" ]; then erro "[$cliente] .env sem GT_VERSAO ou POSTGRES_DB."; return 1; fi

  if [ -f "$MARCA" ]; then
    fase="$(sed -n 1p "$MARCA")"; antiga="$(sed -n 2p "$MARCA")"; dump="$(sed -n 3p "$MARCA")"
    echo "[$cliente] retomando uma atualização interrompida ($fase)."
    # Nunca subir com o banco pela metade: a API criaria um banco vazio e pareceria saudável.
    if [ "$fase" = "voltando" ]; then voltar; return 1; fi
    if ! subir; then voltar; return 1; fi
    rm -f "$MARCA"
  fi

  if [ "$atual" = "$NOVA" ]; then
    # Também religa o que uma interrupção tenha deixado parado.
    if subir; then echo "[$cliente] já está na versão $NOVA e no ar."; return 0; fi
    erro "[$cliente] está na versão $NOVA, mas NÃO está saudável."
    return 1
  fi

  antiga="$atual"
  echo "[$cliente] $antiga -> $NOVA"
  # API parada antes do backup: nenhuma etiqueta entra depois dele e se perde ao voltar.
  docker compose stop api || { docker compose start api; return 1; }
  if ! ./scripts/backup-agora.sh >/dev/null; then
    docker compose start api
    erro "[$cliente] o backup falhou; nada foi atualizado."
    return 1
  fi
  dump="$(docker compose exec -T backup sh -c 'ls -1 /backups/*.dump | sort | tail -n 1' </dev/null | tr -d '\r')"
  dump="${dump##*/}"
  if [ -z "$dump" ] || ! marcar trocando || ! gravar_versao "$NOVA"; then
    docker compose start api && rm -f "$MARCA"
    erro "[$cliente] não consegui preparar a troca; nada foi atualizado."
    return 1
  fi
  if ! subir; then voltar; return 1; fi
  rm -f "$MARCA"
  echo "[$cliente] atualizado. Backup de antes: $dump"
}

for cliente in $CLIENTES; do
  atualizar_um || { erro "atualização interrompida em '$cliente'; os seguintes não foram tocados."; exit 1; }
done
echo "Tudo atualizado para $NOVA."

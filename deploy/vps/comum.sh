# Funções comuns dos scripts da VPS. Não roda sozinho: é incluído pelos outros.
GT_RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
# Dados dos clientes ficam fora do repositório: atualizar o código nunca os alcança.
GT_DADOS="${GT_DADOS:-/opt/gastrotag}"
GT_REDE_CIDR="172.30.250.0/24"
export GT_DADOS
# Git Bash (Windows): não converter /caminhos/do/container.
export MSYS_NO_PATHCONV=1

erro() { echo "ERRO: $*" >&2; }

validar_cliente() {
  if ! printf '%s' "$1" | grep -Eq '^[a-z][a-z0-9-]{1,29}$'; then
    erro "nome de cliente inválido: '$1' (2 a 30 letras minúsculas, números e hífen; começa com letra)."
    return 1
  fi
  # "todos" é argumento do atualizar.sh; "proxy" viraria gt-proxy, o projeto do Caddy.
  case "$1" in todos|proxy) erro "'$1' é um nome reservado."; return 1 ;; esac
}

# A pasta é só do root: sem isto, rodar sem sudo pareceria "nenhum cliente".
conferir_acesso() {
  if [ ! -r "$GT_DADOS/clientes" ] || [ ! -x "$GT_DADOS/clientes" ]; then
    erro "não consigo ler $GT_DADOS/clientes. Rode com sudo (ou rode antes ./deploy/vps/preparar.sh)."
    return 1
  fi
}

# Aponta os comandos "docker compose" seguintes (e os de scripts/) para um cliente.
usar_cliente() {
  validar_cliente "$1" || return 1
  conferir_acesso || return 1
  GT_ENV="$GT_DADOS/clientes/$1/.env"
  if [ ! -f "$GT_ENV" ]; then erro "cliente '$1' não existe em $GT_DADOS/clientes."; return 1; fi
  cd "$GT_RAIZ"
  export COMPOSE_PROJECT_NAME="gt-$1"
  export COMPOSE_PATH_SEPARATOR=":"
  export COMPOSE_FILE="docker-compose.yml:docker-compose.vps.yml"
  export COMPOSE_ENV_FILES="$GT_ENV"
  # Uma variável do terminal venceria a do arquivo e misturaria clientes.
  for v in $(grep -oE '^[A-Z_]+=' "$GT_ENV" | tr -d '='); do unset "$v"; done
}

listar_clientes() {
  for d in "$GT_DADOS"/clientes/*/; do
    [ -f "$d.env" ] && basename "$d"
  done
  return 0
}

ler_env() { sed -n "s/^$1=//p" "$GT_ENV" | tail -n 1; }

# Troca a versão gravando num arquivo novo: uma queda no meio não deixa o .env pela metade.
gravar_versao() {
  # Disco cheio geraria um arquivo cortado, e o .env tem a senha do banco: confere antes de trocar.
  sed "s/^GT_VERSAO=.*/GT_VERSAO=$1/" "$GT_ENV" > "$GT_ENV.novo" &&
    chmod 600 "$GT_ENV.novo" &&
    grep -qx "GT_VERSAO=$1" "$GT_ENV.novo" &&
    [ "$(wc -l < "$GT_ENV.novo")" -eq "$(wc -l < "$GT_ENV")" ] &&
    mv "$GT_ENV.novo" "$GT_ENV" && return 0
  rm -f "$GT_ENV.novo"
  erro "não consegui gravar a versão em $GT_ENV (disco cheio?)."
  return 1
}

# Versão = commit atual. Alteração local não commitada geraria uma versão que ninguém consegue refazer.
versao_do_codigo() {
  if [ -n "$(git -C "$GT_RAIZ" status --porcelain --untracked-files=no -- backend frontend docker-compose.yml docker-compose.vps.yml deploy scripts)" ]; then
    erro "há alterações locais no código; faça commit ou desfaça antes."
    return 1
  fi
  git -C "$GT_RAIZ" rev-parse --short=12 HEAD
}

construir_imagens() {
  for parte in api:backend frontend:frontend; do
    nome="gastrotag-${parte%%:*}:$1"
    if ! docker image inspect "$nome" >/dev/null 2>&1; then
      echo "Construindo $nome..."
      (cd "$GT_RAIZ/${parte#*:}" && docker build -q -t "$nome" . >/dev/null) || return 1
    fi
  done
}

recarregar_proxy() {
  (
    unset COMPOSE_PROJECT_NAME COMPOSE_FILE COMPOSE_ENV_FILES COMPOSE_PATH_SEPARATOR
    cd "$GT_RAIZ/deploy/vps/proxy"
    docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile </dev/null
  )
}

# GastroTag em VPS: uma instalação por cliente

Cada cozinha tem banco, API, site, backup, segredos e endereço próprios, todos na mesma VPS e com o
mesmo código. O Caddy na frente cuida do HTTPS. O sistema continua rodando igual no PC
(`docker compose up -d --build`) e em hospedagens como o Railway.

```
internet ── Caddy (HTTPS) ──┬── gt-bistro   (site, API, banco, backup)
                            └── gt-cantina  (site, API, banco, backup)
```

## O que você precisa

- VPS Linux com Docker e Docker Compose 2.24.4 ou mais novo, `git`, `openssl` e `curl`.
- Portas 80 e 443 liberadas. **O banco e a API não ficam expostos.**
- Um domínio. Para cada cliente, um registro DNS tipo A apontando para a VPS. **Não crie AAAA (IPv6)**: o
  sistema poderia ver todos os visitantes com o mesmo IP, e uma pessoa errando a senha travaria as outras.
- Um armazenamento compatível com S3 **fora da VPS**, para o backup.

## Começar

Os dados são só do root: rode tudo com `sudo`.

```sh
sudo git clone <repositório> /opt/gastrotag-codigo && cd /opt/gastrotag-codigo
sudo ./deploy/vps/preparar.sh
sudo ./deploy/vps/novo-cliente.sh bistro bistro.exemplo.com.br admin@exemplo.com.br America/Manaus
```

Os dados ficam em `/opt/gastrotag` (mude com `GT_DADOS`), fora do código. O `.env` de cada cliente
tem os segredos dele: não copie para o Git nem mande por mensagem.

Depois de criar o cliente: entre, troque a senha, cadastre **dois administradores** (não há recuperação
de senha por e-mail) e imprima uma etiqueta de teste.

## Dia a dia

```sh
sudo ./deploy/vps/gt.sh                                            # lista os clientes
sudo ./deploy/vps/gt.sh bistro docker compose ps                   # situação
sudo ./deploy/vps/gt.sh bistro docker compose logs --tail 50 api   # log
```

Os scripts de backup e restauração de `scripts/` funcionam para um cliente passando por `gt.sh`
(o `tunel.sh` é só do PC).

## Atualizar

```sh
sudo git pull
sudo ./deploy/vps/atualizar.sh bistro    # um cliente primeiro
sudo ./deploy/vps/atualizar.sh todos     # depois os outros, um de cada vez
```

Para cada cliente, o script para a API, faz backup, sobe a versão nova e espera ficar saudável. Se
falhar, volta o banco e a versão anteriores e **para ali**. A cozinha fica sem etiquetar durante a
troca: faça fora do horário de serviço.

O banco que falhou fica guardado como `gastrotag_falhou_<data>`, e o log em `clientes/<cliente>/`.
Depois de entender o problema, apague-o:
`sudo ./deploy/vps/gt.sh bistro docker compose exec db dropdb -U gastrotag gastrotag_falhou_<data>`.

Rode dentro do `tmux`: se a sua conexão cair, a atualização continua. Se ela for interrompida mesmo
assim, **rode o mesmo comando de novo**; ele retoma de onde parou.

Se aparecer **NÃO VOLTOU SOZINHO**, a cozinha está parada. Rode o mesmo comando de novo. Se repetir,
confira espaço em disco (`df -h`) e recupere à mão, com o backup que a mensagem indicou:

```sh
sudo ./deploy/vps/gt.sh bistro docker compose stop api
sudo ./deploy/vps/gt.sh bistro docker compose exec db psql -U gastrotag -d postgres -c 'ALTER DATABASE gastrotag RENAME TO gastrotag_quebrado'
sudo ./deploy/vps/gt.sh bistro ./scripts/restaurar.sh <arquivo.dump> gastrotag
sudo nano /opt/gastrotag/clientes/bistro/.env       # GT_VERSAO = versão antiga (2ª linha de atualizacao-em-andamento)
sudo rm /opt/gastrotag/clientes/bistro/atualizacao-em-andamento
sudo ./deploy/vps/gt.sh bistro docker compose up -d --wait
```

## Backup fora da VPS

O backup diário de cada cliente fica no disco da VPS. Se ela se perder, ele se perde junto.

```sh
sudo cp deploy/vps/backup.env.example /opt/gastrotag/backup.env
sudo chmod 600 /opt/gastrotag/backup.env      # preencha os dados do armazenamento
sudo ./deploy/vps/backup-externo.sh           # teste agora
```

Agende todo dia (`sudo crontab -e`):

```
30 4 * * * /opt/gastrotag-codigo/deploy/vps/backup-externo.sh >> /var/log/gastrotag-backup.log 2>&1
```

Os arquivos saem cifrados. **Guarde o `RESTIC_PASSWORD` fora da VPS**: sem ele, o backup não abre.
Ficam 14 cópias diárias, 8 semanais e 6 mensais.

Ensaie a restauração em outra máquina antes do primeiro cliente, e depois a cada poucos meses:

```sh
sudo ./deploy/vps/backup-externo.sh restaurar bistro ./restaurado
```

Vêm os dumps e o `.env` do cliente. Num servidor novo:

```sh
sudo ./deploy/vps/preparar.sh
sudo ./deploy/vps/novo-cliente.sh bistro bistro.exemplo.com.br admin@exemplo.com.br America/Manaus
sudo ./deploy/vps/gt.sh bistro docker compose stop api
# Apaga o banco VAZIO recém-criado: restaurar por cima misturaria versões diferentes.
sudo ./deploy/vps/gt.sh bistro docker compose exec db dropdb -U gastrotag gastrotag
sudo ./deploy/vps/gt.sh bistro ./scripts/restaurar.sh "$PWD/restaurado/dados/bistro/<arquivo.dump>" gastrotag
sudo ./deploy/vps/gt.sh bistro docker compose start api
```

Confira se o endereço abre e as etiquetas aparecem. Todos entram de novo, porque os segredos mudam.

## Saber quando cai

A VPS não consegue avisar que ela mesma caiu. Use um monitor de fora (há opções gratuitas):

- **Site e banco:** `https://<endereço>/api/health` deve responder 200 com `"status":"ok"`. Um monitor
  por cliente, com aviso no celular.
- **Backup externo:** crie um sinal com prazo de 24 h e ponha o endereço em `AVISO_BACKUP_URL`. O
  aviso chega quando o backup **não** acontece.

## Se a VPS sair do ar

O totem já aberto entra em contingência: guarda o registro no aparelho, e a etiqueta sai à mão.
Mudar de VPS é restaurar o backup externo em outra e trocar o DNS.

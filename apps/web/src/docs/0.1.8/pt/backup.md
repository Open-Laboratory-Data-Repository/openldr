# Cópias de segurança noturnas

Esta página configura uma cópia de segurança noturna de um servidor OpenLDR, e mostra como a restaurar e como testar uma restauração. Aplica-se a uma instalação feita com o instalador em Linux ou macOS. [Atualizações planeadas](/docs/upgrading) trata da cópia a fazer antes de uma atualização.

Uma cópia contém tudo o que é preciso para reconstruir o servidor:

| Ficheiro | O que contém |
| --- | --- |
| `openldr.dump` | A base principal: registos, definições, utilizadores, auditoria. |
| `openldr_target.dump` | O armazém que os relatórios e as consultas leem. |
| `keycloak.dump` | A base do Keycloak, quando a instalação tem uma. |
| `globals.sql` | As funções da base de dados e as suas palavras-passe. |
| `storage.tar.gz` | O armazenamento de ficheiros: ficheiros enviados, saídas de relatórios, ficheiros dos plugins. |
| `install.tar.gz` | `.env`, `config`, `data`, os ficheiros Compose, o lançador `openldr` e `renew-cert.sh`. |
| `version.txt` | A versão do OpenLDR, para que uma restauração execute a mesma. |
| `databases.txt` | As bases que esta cópia contém, para que uma restauração saiba o que esperar. |

`.env` contém `SECRETS_ENCRYPTION_KEY` e todas as palavras-passe. Sem ele, um servidor restaurado não consegue ler as palavras-passe de conectores que guardou. Mantenha a pasta de cópias tão privada como o servidor.

## O que uma cópia noturna pode e não pode fazer

As bases são copiadas enquanto o servidor funciona. Cada cópia de base é coerente em si mesma.

O armazenamento de ficheiros é copiado alguns segundos depois das bases, e fica parado durante a sua cópia. Essa paragem dura tanto quanto a cópia, que cresce com o número de ficheiros. Um envio de ficheiro durante esse tempo falha: execute a cópia a uma hora calma, e anote quanto tempo demora uma execução no seu servidor.

Como as duas cópias são feitas com alguns segundos de diferença, uma alteração entre elas pode desalinhá-las. Por exemplo, um ficheiro substituído nesses segundos pode faltar depois de uma restauração, enquanto um registo ainda aponta para ele. Verifique registos e ficheiros recentes depois de cada restauração. Quando precisar de uma cópia sem diferença, por exemplo antes de mudar para um servidor novo, pare primeiro as escritas do servidor, como mostra [Atualizações planeadas](/docs/upgrading).

## 1. Guardar o script de cópia

Guarde este ficheiro com o nome `openldr-backup.sh` na pasta de instalação, ao lado de `.env`:

```sh
#!/bin/sh
# Nightly backup of an OpenLDR install. Put this file in the install folder (next to .env) and run it
# from there, or from cron. It writes one new dated folder per run and keeps the last OPENLDR_BACKUP_KEEP_DAYS.
set -eu

DIR=$(cd "$(dirname "$0")" && pwd)
DEST=${OPENLDR_BACKUP_DIR:-$DIR/backups}
KEEP_DAYS=${OPENLDR_BACKUP_KEEP_DAYS:-14}
cd "$DIR"
[ -f .env ] || { echo "openldr backup: no .env in $DIR" >&2; exit 1; }
# Docker Compose lets shell variables override .env. Clear every name .env sets, so this run always
# backs up the install in this folder.
for k in $(sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' .env) COMPOSE_FILE COMPOSE_PROFILES COMPOSE_ENV_FILES; do
  unset "$k"
done
mkdir -p "$DEST"
chmod 700 "$DEST"

# One run at a time: a second run would stop the file store during the first one's copy.
LOCK=$DEST/.running
if ! mkdir "$LOCK" 2>/dev/null; then
  echo "openldr backup: another run holds $LOCK. If no backup is running, remove that folder." >&2
  exit 1
fi
STOPPED=0
cleanup() {
  if [ "$STOPPED" = 1 ]; then docker compose start storage >/dev/null; fi
  rmdir "$LOCK"
}
trap cleanup EXIT

# Always a new folder: a run never writes into an earlier one.
OUT=$DEST/$(date +%Y-%m-%d-%H%M%S)
mkdir "$OUT"
chmod 700 "$OUT"

# 1. Databases, while the server runs. Each dump is a consistent copy of one database.
DBS=$(docker compose exec -T postgres psql -U openldr -d postgres -Atc \
  "select datname from pg_database where datname in ('openldr', 'openldr_target', 'keycloak') order by 1")
NEED="openldr openldr_target"
grep -q '^COMPOSE_PROFILES=.*keycloak' .env && NEED="$NEED keycloak"
for db in $NEED; do
  echo "$DBS" | grep -qx "$db" || { echo "openldr backup: the $db database is missing" >&2; exit 1; }
done
for db in $DBS; do
  docker compose exec -T postgres pg_dump -Fc -U openldr "$db" > "$OUT/$db.dump"
done
echo "$DBS" > "$OUT/databases.txt"
docker compose exec -T postgres pg_dumpall --globals-only -U openldr > "$OUT/globals.sql"

# 2. The file store. Garage is stopped while its volume is copied, and started again even when the
#    copy fails. The copy uses the PostgreSQL image the install already has.
IMAGE=$(docker inspect -f '{{.Config.Image}}' "$(docker compose ps -q postgres)")
docker compose stop storage >/dev/null
STOPPED=1
docker run --rm --volumes-from "$(docker compose ps -aq storage)" -v "$OUT":/backup "$IMAGE" \
  tar czf /backup/storage.tar.gz -C /var/lib/garage .
docker compose start storage >/dev/null
STOPPED=0

# 3. Settings and keys: .env holds SECRETS_ENCRYPTION_KEY and the passwords. Keep this folder private.
#    version.txt records the release, so a restore runs the same one.
docker compose exec -T api node -p "require('/app/package.json').version" > "$OUT/version.txt"
FILES=".env config data openldr"
for f in docker-compose*.yml renew-cert.sh; do [ -f "$f" ] && FILES="$FILES $f"; done
tar czf "$OUT/install.tar.gz" $FILES

# 4. Mark the run complete, then delete dated runs older than KEEP_DAYS.
touch "$OUT/COMPLETE"
find "$DEST" -mindepth 1 -maxdepth 1 -type d -name '20??-??-??-??????' -mtime +"$KEEP_DAYS" -exec rm -rf {} +

echo "openldr backup OK: $OUT ($(du -sh "$OUT" | cut -f1))"
```

Depois torne-o executável:

```shell
chmod +x openldr-backup.sh
```

## 2. Executá-lo uma vez à mão

```shell
./openldr-backup.sh
```

Mostra `openldr backup OK:` com a nova pasta e o seu tamanho, por exemplo `backups/2026-12-04-020000`. A pasta contém os ficheiros da tabela acima, e um ficheiro vazio `COMPLETE`.

Uma execução que falha para, termina com erro e não deixa ficheiro `COMPLETE`. Uma execução nunca escreve numa pasta anterior, e só uma execução trabalha de cada vez. Uma segunda execução iniciada durante a primeira recusa, e indica a pasta `.running` que encontrou. Apague essa pasta só se nenhuma cópia estiver a correr.

Duas definições mudam o local e a duração:

| Definição | Predefinição | O que faz |
| --- | --- | --- |
| `OPENLDR_BACKUP_DIR` | `backups` na pasta de instalação | Para onde vão as pastas datadas. |
| `OPENLDR_BACKUP_KEEP_DAYS` | `14` | As pastas com mais dias do que este número são apagadas depois de uma execução bem-sucedida. |

Com o Docker Desktop, a pasta de cópias tem de estar numa pasta que o Docker possa partilhar, como a sua pasta pessoal. A cópia do armazenamento monta-a num contentor.

## 3. Executá-lo todas as noites

Abra a sua crontab com `crontab -e`, e adicione esta linha. Use a sua própria pasta de instalação:

```text
0 2 * * * /home/you/openldr_ce/openldr-backup.sh >> /home/you/openldr_ce/backups/backup.log 2>&1
```

Executa às 02:00 todas as noites, e acrescenta a saída de cada execução a `backup.log`. Verifique de vez em quando o registo e o ficheiro `COMPLETE` da pasta mais recente.

## 4. Copiar as cópias para fora do servidor

Uma cópia no mesmo disco perde-se com o disco. Copie todos os dias a pasta `backups` para outra máquina ou armazenamento externo, com a ferramenta que o seu laboratório já usa. Copie só as pastas que têm um ficheiro `COMPLETE`. Mantenha essa cópia tão privada como o servidor.

## Restaurar uma cópia

Restaure num servidor novo, ou num servidor reconstruído, depois de o antigo desaparecer. Para testar uma restauração enquanto o servidor funciona, faça antes um exercício, abaixo.

### 1. Guardar o script de restauração

Guarde este ficheiro com o nome `openldr-restore.sh`, em qualquer lugar fora da pasta onde vai restaurar:

```sh
#!/bin/sh
# Restore an OpenLDR backup into the current folder, which must be empty.
#   openldr-restore.sh /full/path/to/backups/2026-12-04-020000
# For a restore drill, give the drill its own Compose project and ports, so it never touches the
# real install's volumes:
#   OPENLDR_DRILL_PROJECT=openldr-drill OPENLDR_DRILL_HTTP_PORT=8080 OPENLDR_DRILL_HTTPS_PORT=8443 openldr-restore.sh ...
set -eu

fail() { echo "openldr restore: $*" >&2; exit 1; }
[ $# -eq 1 ] || fail "give the backup folder, for example: openldr-restore.sh /srv/backups/2026-12-04-020000"
B=$(cd "$1" && pwd) || fail "no such folder: $1"
DIR=$(pwd)

# 1. Check everything before changing anything.
[ -z "$(ls -A "$DIR")" ] || fail "run it in an empty folder; $DIR is not empty"
[ -f "$B/COMPLETE" ] || fail "$B has no COMPLETE file: that backup did not finish"
for f in globals.sql databases.txt storage.tar.gz install.tar.gz version.txt; do
  [ -s "$B/$f" ] || fail "$B/$f is missing or empty"
done
DBS=$(cat "$B/databases.txt")
NEED="openldr openldr_target"
tar xzOf "$B/install.tar.gz" .env | grep -q '^COMPOSE_PROFILES=.*keycloak' && NEED="$NEED keycloak"
for db in $NEED; do
  echo "$DBS" | grep -qx "$db" || fail "the backup has no $db database, and this install needs it"
done
for db in $DBS; do
  [ -s "$B/$db.dump" ] || fail "$B/$db.dump is missing or empty"
done
if [ -n "${OPENLDR_DRILL_PROJECT:-}" ]; then
  [ -n "${OPENLDR_DRILL_HTTP_PORT:-}" ] && [ -n "${OPENLDR_DRILL_HTTPS_PORT:-}" ] \
    || fail "a drill needs OPENLDR_DRILL_HTTP_PORT and OPENLDR_DRILL_HTTPS_PORT too"
fi
PROJECT=${OPENLDR_DRILL_PROJECT:-$(tar xzOf "$B/install.tar.gz" .env | sed -n 's/^COMPOSE_PROJECT_NAME=//p')}
[ -n "$PROJECT" ] || fail "the backup's .env has no COMPOSE_PROJECT_NAME"
VOLS=$(docker volume ls -q --filter "label=com.docker.compose.project=$PROJECT") \
  || fail "could not list Docker volumes, so it cannot check for the project $PROJECT"
if [ -n "$VOLS" ]; then
  fail "Docker already has volumes for the project $PROJECT. Restore on a machine without it, or run a drill with OPENLDR_DRILL_PROJECT."
fi

# 2. The settings, configuration and launcher, pointed at this folder and the backup's release.
tar xzf "$B/install.tar.gz"
sed -i.orig -e "s|^OPENLDR_VERSION=.*|OPENLDR_VERSION=$(cat "$B/version.txt")|" \
  -e "s|^OPENLDR_INSTALL_DIR=.*|OPENLDR_INSTALL_DIR=$DIR|" .env
if [ -n "${OPENLDR_DRILL_PROJECT:-}" ]; then
  sed -i.orig -e "s|^COMPOSE_PROJECT_NAME=.*|COMPOSE_PROJECT_NAME=$OPENLDR_DRILL_PROJECT|" \
    -e "s|^GATEWAY_HTTP_PORT=.*|GATEWAY_HTTP_PORT=$OPENLDR_DRILL_HTTP_PORT|" \
    -e "s|^GATEWAY_HTTPS_PORT=.*|GATEWAY_HTTPS_PORT=$OPENLDR_DRILL_HTTPS_PORT|" \
    -e "s|^COMPOSE_FILE=.*|COMPOSE_FILE=docker-compose.yml|" .env
fi
rm -f .env.orig
# Docker Compose lets shell variables override .env. Clear every name .env sets, then check that
# Compose now sees the project checked above, before any database is touched.
for k in $(sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' .env) COMPOSE_FILE COMPOSE_PROFILES COMPOSE_ENV_FILES; do
  unset "$k"
done
SEEN=$(docker compose config 2>/dev/null | sed -n 's/^name: //p')
[ "$SEEN" = "$PROJECT" ] || fail "Docker Compose sees the project '$SEEN', not $PROJECT. Nothing in the databases was changed."

# 3. The databases: roles first, then each database. Any error stops the restore.
docker compose up -d postgres
until docker compose exec -T postgres pg_isready -U openldr >/dev/null 2>&1; do sleep 2; done
grep -v '^CREATE ROLE openldr;$' "$B/globals.sql" \
  | docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -q -U openldr -d postgres
for db in $DBS; do
  docker compose exec -T postgres dropdb -U openldr --if-exists "$db"
  docker compose exec -T postgres createdb -U openldr "$db"
  docker compose exec -T postgres pg_restore -U openldr -d "$db" --exit-on-error < "$B/$db.dump"
done

# 4. The file store.
docker compose create storage
IMAGE=$(docker inspect -f '{{.Config.Image}}' "$(docker compose ps -q postgres)")
docker run --rm --volumes-from "$(docker compose ps -aq storage)" -v "$B":/backup:ro "$IMAGE" \
  tar xzf /backup/storage.tar.gz -C /var/lib/garage

# 5. Start everything.
docker compose up -d
echo "openldr restore OK in $DIR (project $PROJECT). Now run ./openldr health and ./openldr doctor."
```

### 2. Executá-lo numa pasta vazia

Crie uma pasta vazia para a instalação, e execute lá o script com o caminho completo da pasta datada da cópia:

```shell
mkdir ~/openldr_ce && cd ~/openldr_ce
sh /path/to/openldr-restore.sh /path/to/backups/2026-12-04-020000
```

Antes de mudar qualquer coisa, verifica os pontos seguintes, e para com uma mensagem se algum falhar:

- a pasta está vazia;
- a cópia tem o ficheiro `COMPLETE` e cada ficheiro de que precisa;
- a cópia contém `openldr` e `openldr_target`, e também `keycloak` quando a instalação inicia sessão com o Keycloak, cada uma com uma cópia não vazia;
- o Docker ainda não tem volumes para o projeto desta instalação, e o Docker respondeu.

Depois descompacta as definições e verifica que o Docker Compose vê o mesmo projeto, seja o que for que a sua shell defina. Se não vir, para antes de tocar em qualquer base, e deixa na pasta só as definições descompactadas.

Depois restaura as definições e a mesma versão, as funções, cada base e o armazenamento de ficheiros, e inicia o servidor. Qualquer erro para-o. Termina com `openldr restore OK`.

### 3. Verificar

```shell
./openldr health
./openldr doctor
```

`health` deve mostrar cada parte `up`. Em `doctor`, **Secrets key** e **Connectors** devem passar: a chave restaurada lê as palavras-passe de conectores guardadas. Depois inicie sessão no Studio e veja registos recentes, os seus ficheiros e um relatório.

### 4. Let's Encrypt

Uma instalação que usa um certificado Let's Encrypt funciona com o certificado restaurado até ele expirar. Para o renovar no servidor novo, execute de novo o instalador na pasta restaurada, com os mesmos `--server-name` e `--letsencrypt` da primeira instalação. Ele emite o certificado e mostra a linha de renovação a adicionar ao cron.

## Testar uma restauração todos os meses

Uma cópia nunca restaurada não está provada. Uma vez por mês, restaure a cópia mais recente como exercício.

Faça o exercício numa máquina que não consiga contactar o seu servidor central, as bases dos seus conectores, o DHIS2 ou outros sistemas para onde o seu servidor envia dados. O servidor restaurado inicia a sua sincronização e os seus conectores com a identidade e as palavras-passe do seu laboratório: não os deve contactar.

Dê ao exercício o seu próprio nome de projeto e as suas próprias portas, para que nunca toque nos volumes de uma instalação real:

```shell
mkdir ~/openldr-drill && cd ~/openldr-drill
OPENLDR_DRILL_PROJECT=openldr-drill OPENLDR_DRILL_HTTP_PORT=8080 OPENLDR_DRILL_HTTPS_PORT=8443 \
  sh /path/to/openldr-restore.sh /path/to/backups/2026-12-04-020000
```

Um exercício também deixa de fora o serviço de atualização automática. A sua shell pode ainda definir `COMPOSE_PROJECT_NAME` ou `COMPOSE_FILE`, e o Docker Compose segue-os antes de `.env`. Por isso verifique primeiro, a partir da pasta do exercício, que o Compose vê o exercício:

```shell
docker compose config | grep '^name:'
```

Deve mostrar `name: openldr-drill`. Se mostrar outro nome, um erro ou nada, abra uma shell nova sem essas definições, e verifique de novo. Depois verifique `health`, `doctor` e alguns registos, como no passo 3. Não configure a renovação Let's Encrypt num exercício. Depois apague-o, só a partir da pasta do exercício. O comando indica o projeto e o ficheiro do exercício, para que uma definição da shell não o possa apontar para outra instalação:

```shell
docker compose -p openldr-drill -f docker-compose.yml down -v
```

Isto apaga os contentores e os volumes do exercício, que pertencem ao seu próprio projeto.

## Outros armazéns

Estes scripts copiam o armazém PostgreSQL que o instalador configura. Quando o armazém é SQL Server ou MySQL, copie-o com as ferramentas dessa base, à mesma hora que o script de cópia.

## Windows

Esta página cobre Linux e macOS. Uma versão testada para Windows Server ainda não está pronta. Até lá, use no Windows os passos de cópia de [Atualizações planeadas](/docs/upgrading).

# Cópias de segurança noturnas

O OpenLDR 0.1.25 e versões seguintes fazem a cópia de uma instalação de servidor por si mesmos. Esta página ativa a cópia noturna, copia as cópias para fora do servidor, restaura uma e testa uma restauração. Para uma instalação anterior à 0.1.25, use os scripts em [Instalações anteriores à 0.1.25](#instalacoes-anteriores-a-0-1-25). [Atualizações planeadas](/docs/upgrading) trata da cópia a fazer antes de uma atualização.

Os comandos abaixo correm a partir da pasta da instalação. Inicie sessão primeiro com `./openldr login`, com um utilizador que tenha a permissão **Gerir cópias de segurança**. O Studio tem as mesmas ações em **Definições** e depois **Cópias de segurança**.

## Ativar a cópia noturna

```shell
./openldr backup schedule --on --time 02:00 --keep-days 14
./openldr backup schedule
```

A primeira linha ativa-a às 02:00 e guarda 14 dias de cópias. A segunda mostra o agendamento. A hora é a do fuso horário do laboratório, definido em **Definições** e depois **Laboratório**. Sem fuso, é UTC.

Depois de cada cópia concluída, o OpenLDR remove as cópias mais antigas do que os dias guardados. A cópia concluída mais recente fica sempre. Uma cópia falhada é guardada, para que possa ler porque falhou, e é removida com as outras quando é antiga o suficiente.

## O que uma cópia contém

Cada cópia é uma pasta com o nome da hora em que começou, em UTC, como `2026-12-11-020005`. Fica no volume Docker `backups` da instalação.

| Ficheiro | O que contém |
| --- | --- |
| `openldr.dump` | A base principal: registos, definições, utilizadores, auditoria. |
| `openldr_target.dump` | O armazém que os relatórios e as consultas leem. |
| `keycloak.dump` | A base do Keycloak, quando a instalação tem uma. |
| `globals.sql` | As funções da base e as suas palavras-passe. |
| `databases.txt` | As bases que esta cópia contém. |
| `storage/` e `storage.txt` | Os ficheiros guardados: envios, saídas de relatórios, ficheiros de plugins, com um tamanho e uma soma de verificação para cada um. |
| `install/.env` | As definições, chaves e palavras-passe da instalação. |
| `install/config/trust` | Os certificados em que esta instalação confia. |
| `version.txt` | A versão do OpenLDR, para que uma restauração corra a mesma. |
| `COMPLETE` | Escrito por último. Uma cópia sem ele não está concluída e não pode ser restaurada. |

O `.env` contém `SECRETS_ENCRYPTION_KEY` e todas as palavras-passe. Sem ele, um servidor restaurado não consegue ler as palavras-passe dos conectores guardadas. Mantenha cada cópia tão privada como o servidor.

## O que uma cópia pode e não pode fazer

O servidor continua a correr durante uma cópia. Cada cópia de base é coerente em si mesma. Os ficheiros guardados são copiados depois das bases, por isso um ficheiro adicionado ou substituído entre as duas pode ficar desfasado dos registos depois de uma restauração. Verifique registos e ficheiros recentes depois de cada restauração. Quando precisa de uma cópia sem intervalo, como antes de passar para um novo servidor, pare primeiro as escritas do servidor, como mostra [Atualizações planeadas](/docs/upgrading).

Corre uma cópia de cada vez. Uma segunda, à mão ou pelo agendamento, é recusada enquanto a primeira corre.

## Fazer uma cópia agora

```shell
./openldr backup now
./openldr backup list
```

`now` espera até a cópia estar concluída e mostra o seu nome e tamanho. `list` mostra cada cópia, a mais recente primeiro, com a razão de qualquer falha.

## Copiar cópias para fora do servidor

Uma cópia no volume `backups` perde-se com o servidor. Copie uma para outro lado pelo menos uma vez por semana:

```shell
./openldr backup export 2026-12-11-020005 --out data/2026-12-11-020005.tar
```

O ficheiro vai para a pasta `data` da instalação, legível só por si. Copie-o para um disco ou uma máquina longe do servidor e depois apague-o de `data`. No Studio, **Transferir** na linha de uma cópia dá o mesmo ficheiro.

## Restaurar uma cópia

Uma restauração cria uma nova instalação a partir de um `.tar` exportado, numa pasta nova ou vazia. Copie o `.tar` para o novo servidor e depois corra o instalador com `--restore`:

```shell
curl -fsSL https://raw.githubusercontent.com/Open-Laboratory-Data-Repository/openldr/main/install/install.sh \
  | bash -s -- --dir ~/openldr_ce --restore /path/to/2026-12-11-020005.tar
```

No Windows, com o Docker Desktop:

```powershell
.\install.ps1 -Dir C:\openldr -Restore C:\path\to\2026-12-11-020005.tar
```

O instalador para com uma mensagem, antes de mudar alguma coisa, quando:

- o `.tar` não tem ficheiro `COMPLETE`;
- a pasta não está vazia;
- o Docker já tem um volume de base para esta pasta.

Depois escreve o `.env` da cópia com um nome de projeto Compose próprio desta pasta, repõe os certificados de confiança e arranca a versão indicada no `version.txt` da cópia. Arranca só o PostgreSQL, restaura as funções e cada base, arranca o armazenamento de ficheiros e repõe cada ficheiro guardado, verificando cada um com a sua soma de verificação. Qualquer erro para-o, com os passos de limpeza: na pasta, corra o `docker compose -p <projeto> down -v` que ele mostra, esvazie a pasta e restaure de novo. O `-p` indica o projeto desta pasta, por isso um nome de projeto definido no seu shell não pode apontar o comando para outra instalação. Até lá, correr o instalador sem mais recusa a pasta. Quando a restauração termina, arranca tudo e mostra o endereço.

A versão, as chaves, o início de sessão e o armazém vêm da cópia, por isso `--restore` recusa `--version`, `--auth` e `--target-db`. A cópia de uma instalação com o serviço de atualização automática restaura-se sem ele. No Linux, junte `--self-update` para o manter.

Depois verifique:

```shell
./openldr health
./openldr doctor
```

`health` deve mostrar cada parte `up`. Em `doctor`, **Secrets key** e **Connectors** devem passar: a chave restaurada lê as palavras-passe dos conectores guardadas. Depois inicie sessão no Studio e veja registos recentes, os seus ficheiros e um relatório.

Uma instalação que usa um certificado Let's Encrypt continua a funcionar com o certificado restaurado até expirar. Para o renovar no novo servidor, volte a correr o instalador na pasta restaurada, com os mesmos `--server-name` e `--letsencrypt` da primeira instalação.

## Testar uma restauração todos os meses

Uma cópia que nunca foi restaurada não está provada. Uma vez por mês, restaure a cópia mais recente como exercício.

Faça o exercício numa máquina que não consiga chegar ao seu servidor central, às bases dos seus conectores, ao DHIS2 ou a outros sistemas para onde o seu servidor envia dados. O servidor restaurado arranca a sincronização e os conectores com a identidade e as palavras-passe do seu laboratório, por isso não os deve alcançar.

Dê ao exercício a sua própria pasta e as suas próprias portas:

```shell
curl -fsSL https://raw.githubusercontent.com/Open-Laboratory-Data-Repository/openldr/main/install/install.sh \
  | bash -s -- --dir ~/openldr-drill --http-port 8080 --https-port 8443 --restore /path/to/2026-12-11-020005.tar
```

A pasta dá ao exercício o seu próprio projeto Compose, por isso nunca toca nos volumes de outra instalação. As portas substituem as da cópia. Um exercício nunca tem o serviço de atualização automática. Verifique `health`, `doctor` e alguns registos, como acima. Não configure a renovação Let's Encrypt num exercício. Depois remova-o, só a partir da pasta do exercício:

```shell
docker compose -p "$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' .env)" down -v
```

Isso remove os contentores e os volumes do exercício, que pertencem ao seu próprio projeto.

## Outros armazéns

As cópias cobrem o PostgreSQL que vem com o OpenLDR. Quando o armazém é SQL Server, MySQL ou outro servidor PostgreSQL, uma cópia é recusada. Faça a cópia desse armazém com as suas próprias ferramentas.

## Instalações anteriores à 0.1.25

Estes scripts fazem a cópia e a restauração de uma instalação anterior à 0.1.25. Para usar os comandos acima, atualize a instalação para a 0.1.25 ou mais recente com o `docker-compose.yml` dessa versão, que acrescenta o volume `backups`.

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

### O que uma cópia noturna pode e não pode fazer

As bases são copiadas enquanto o servidor funciona. Cada cópia de base é coerente em si mesma.

O armazenamento de ficheiros é copiado alguns segundos depois das bases, e fica parado durante a sua cópia. Essa paragem dura tanto quanto a cópia, que cresce com o número de ficheiros. Um envio de ficheiro durante esse tempo falha: execute a cópia a uma hora calma, e anote quanto tempo demora uma execução no seu servidor.

Como as duas cópias são feitas com alguns segundos de diferença, uma alteração entre elas pode desalinhá-las. Por exemplo, um ficheiro substituído nesses segundos pode faltar depois de uma restauração, enquanto um registo ainda aponta para ele. Verifique registos e ficheiros recentes depois de cada restauração. Quando precisar de uma cópia sem diferença, por exemplo antes de mudar para um servidor novo, pare primeiro as escritas do servidor, como mostra [Atualizações planeadas](/docs/upgrading).

### 1. Guardar o script de cópia

Guarde este ficheiro com o nome `openldr-backup.sh` na pasta de instalação, ao lado de `.env`:

```sh
#!/bin/sh
# Nightly backup of an OpenLDR install. Put this file in the install folder (next to .env) and run it
# from there, or from cron. It writes one new dated folder per run and keeps the last OPENLDR_BACKUP_KEEP_DAYS.
set -eu

DIR=$(cd "$(dirname "$0")" && pwd)
DEST=${OPENLDR_BACKUP_DIR:-$DIR/backups}
KEEP_DAYS=${OPENLDR_BACKUP_KEEP_DAYS:-14}
case $KEEP_DAYS in
  ''|0*|*[!0-9]*) echo "openldr backup: OPENLDR_BACKUP_KEEP_DAYS must be a whole number of days, 1 or more, not '$KEEP_DAYS'" >&2; exit 1 ;;
esac
cd "$DIR"
# Check the install's own files before anything is dumped or stopped: a backup without them cannot
# be restored.
FILES=".env config data openldr docker-compose.yml"
for f in $FILES; do [ -e "$f" ] || { echo "openldr backup: $f is missing from $DIR" >&2; exit 1; }; done
for f in docker-compose*.yml renew-cert.sh; do
  [ -f "$f" ] && [ "$f" != docker-compose.yml ] && FILES="$FILES $f"
done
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
tar czf "$OUT/install.tar.gz" $FILES

# 4. Mark the run complete, then delete earlier dated runs older than KEEP_DAYS.
touch "$OUT/COMPLETE"
find "$DEST" -mindepth 1 -maxdepth 1 -type d -name '20??-??-??-??????' ! -path "$OUT" -mtime +"$KEEP_DAYS" -exec rm -rf {} +

echo "openldr backup OK: $OUT ($(du -sh "$OUT" | cut -f1))"
```

Depois torne-o executável:

```shell
chmod +x openldr-backup.sh
```

### 2. Executá-lo uma vez à mão

```shell
./openldr-backup.sh
```

Mostra `openldr backup OK:` com a nova pasta e o seu tamanho, por exemplo `backups/2026-12-04-020000`. A pasta contém os ficheiros da tabela acima, e um ficheiro vazio `COMPLETE`.

Uma execução que falha para, termina com erro e não deixa ficheiro `COMPLETE`. Uma execução nunca escreve numa pasta anterior, e só uma execução trabalha de cada vez. Uma segunda execução iniciada durante a primeira recusa, e indica a pasta `.running` que encontrou. Apague essa pasta só se nenhuma cópia estiver a correr.

Duas definições mudam o local e a duração:

| Definição | Predefinição | O que faz |
| --- | --- | --- |
| `OPENLDR_BACKUP_DIR` | `backups` na pasta de instalação | Para onde vão as pastas datadas. |
| `OPENLDR_BACKUP_KEEP_DAYS` | `14` | As pastas com mais dias do que este número são apagadas depois de uma execução bem-sucedida. Um número inteiro, 1 ou mais. |

Com o Docker Desktop, a pasta de cópias tem de estar numa pasta que o Docker possa partilhar, como a sua pasta pessoal. A cópia do armazenamento monta-a num contentor.

### 3. Executá-lo todas as noites

Abra a sua crontab com `crontab -e`, e adicione esta linha. Use a sua própria pasta de instalação:

```text
0 2 * * * /home/you/openldr_ce/openldr-backup.sh >> /home/you/openldr_ce/backups/backup.log 2>&1
```

Executa às 02:00 todas as noites, e acrescenta a saída de cada execução a `backup.log`. Verifique de vez em quando o registo e o ficheiro `COMPLETE` da pasta mais recente.

### 4. Copiar as cópias para fora do servidor

Uma cópia no mesmo disco perde-se com o disco. Copie todos os dias a pasta `backups` para outra máquina ou armazenamento externo, com a ferramenta que o seu laboratório já usa. Copie só as pastas que têm um ficheiro `COMPLETE`. Mantenha essa cópia tão privada como o servidor.

### Restaurar uma cópia

Restaure num servidor novo, ou num servidor reconstruído, depois de o antigo desaparecer. Para testar uma restauração enquanto o servidor funciona, faça antes um exercício, abaixo.

#### 1. Guardar o script de restauração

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
tar tzf "$B/install.tar.gz" | grep -qx openldr \
  || fail "$B was not made on Linux or macOS. Restore it with openldr-restore.ps1 on Windows."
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

#### 2. Executá-lo numa pasta vazia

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

#### 3. Verificar

```shell
./openldr health
./openldr doctor
```

`health` deve mostrar cada parte `up`. Em `doctor`, **Secrets key** e **Connectors** devem passar: a chave restaurada lê as palavras-passe de conectores guardadas. Depois inicie sessão no Studio e veja registos recentes, os seus ficheiros e um relatório.

#### 4. Let's Encrypt

Uma instalação que usa um certificado Let's Encrypt funciona com o certificado restaurado até ele expirar. Para o renovar no servidor novo, execute de novo o instalador na pasta restaurada, com os mesmos `--server-name` e `--letsencrypt` da primeira instalação. Ele emite o certificado e mostra a linha de renovação a adicionar ao cron.

### Testar uma restauração todos os meses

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

### Outros armazéns

Estes scripts copiam o armazém PostgreSQL que o instalador configura. Quando o armazém é SQL Server ou MySQL, copie-o com as ferramentas dessa base, à mesma hora que o script de cópia.

### Windows

No Windows Server, o OpenLDR funciona dentro do Linux, como mostra [Windows Server](/docs/windows-server). Use os passos Linux acima dentro desse Linux. Os passos abaixo aplicam-se a uma instalação feita com `install.ps1` num computador Windows com o Docker Desktop. Uma cópia contém os mesmos ficheiros que acima, com o lançador `openldr.ps1` em vez de `openldr`. Uma instalação Windows não tem serviço de atualização automática nem Let's Encrypt. Restaure uma cópia com o script do sistema onde foi feita: cada script recusa uma cópia do outro.

#### 1. Guardar o script de cópia

Guarde este ficheiro com o nome `openldr-backup.ps1` na pasta de instalação, ao lado de `.env`:

```powershell
# Nightly backup of an OpenLDR install on Windows. Put this file in the install folder (next to .env)
# and run it from there, or from Task Scheduler. It writes one new dated folder per run and keeps the
# last OPENLDR_BACKUP_KEEP_DAYS days.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2

function Fail([string]$Message) { [Console]::Error.WriteLine("openldr backup: $Message"); exit 1 }
# Runs docker, returns what it prints, and stops on a failed exit code. Docker writes progress to
# stderr, so stderr alone is not treated as a failure.
function Invoke-Docker {
  $old = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $out = & docker @args } finally { $ErrorActionPreference = $old }
  if ($LASTEXITCODE -ne 0) { throw "docker $($args -join ' ') failed with exit code $LASTEXITCODE" }
  $out
}

$Dir = $PSScriptRoot
$Dest = if ($env:OPENLDR_BACKUP_DIR) { $env:OPENLDR_BACKUP_DIR } else { Join-Path $Dir 'backups' }
$KeepText = if ($env:OPENLDR_BACKUP_KEEP_DAYS) { $env:OPENLDR_BACKUP_KEEP_DAYS } else { '14' }
if ($KeepText -notmatch '^[1-9][0-9]{0,4}$') { Fail "OPENLDR_BACKUP_KEEP_DAYS must be a whole number of days, 1 or more, not '$KeepText'" }
$KeepDays = [int]$KeepText
Set-Location -LiteralPath $Dir
# Check the install's own files before anything is dumped or stopped: a backup without them cannot
# be restored.
$Files = @('.env', 'config', 'data', 'openldr.ps1', 'docker-compose.yml')
foreach ($f in $Files) { if (-not (Test-Path -LiteralPath $f)) { Fail "$f is missing from $Dir" } }
$Files += @(Get-ChildItem -Name -Filter 'docker-compose*.yml' | Where-Object { $_ -ne 'docker-compose.yml' })
$EnvText = [IO.File]::ReadAllText((Join-Path $Dir '.env'))

# Docker Compose lets environment variables override .env. Clear every name .env sets, so this run
# always backs up the install in this folder.
$names = [regex]::Matches($EnvText, '(?m)^([A-Za-z_][A-Za-z0-9_]*)=') | ForEach-Object { $_.Groups[1].Value }
foreach ($k in @($names) + 'COMPOSE_FILE', 'COMPOSE_PROFILES', 'COMPOSE_ENV_FILES') {
  Remove-Item -LiteralPath "Env:$k" -ErrorAction SilentlyContinue
}

# The backup folder is readable by this Windows user only. A folder that also lets anyone else in
# is refused, because the backups hold the keys.
New-Item -ItemType Directory -Force -Path $Dest | Out-Null
& icacls $Dest /inheritance:r /grant:r "$($env:USERNAME):(OI)(CI)F" | Out-Null
if ($LASTEXITCODE -ne 0) { Fail "could not make $Dest private" }
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User
$others = @((Get-Acl -LiteralPath $Dest).Access | Where-Object {
  $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]) -ne $me } | ForEach-Object { "$($_.IdentityReference)" })
if ($others.Count -gt 0) { Fail "$Dest also gives access to $($others -join ', '). Remove that access, or use a folder only you can read." }

# One run at a time: a second run would stop the file store during the first one's copy.
$Lock = Join-Path $Dest '.running'
try { New-Item -ItemType Directory -Path $Lock | Out-Null }
catch { Fail "another run holds $Lock. If no backup is running, remove that folder." }

$Stopped = $false
$Failed = $false
try {
  # Always a new folder: a run never writes into an earlier one.
  $Out = Join-Path $Dest (Get-Date -Format 'yyyy-MM-dd-HHmmss')
  New-Item -ItemType Directory -Path $Out | Out-Null

  # 1. Databases, while the server runs. Each dump is a consistent copy of one database. Dumps are
  #    written inside the container and copied out, so PowerShell never re-encodes them.
  $Dbs = @(Invoke-Docker compose exec -T postgres psql -U openldr -d postgres -Atc `
    "select datname from pg_database where datname in ('openldr', 'openldr_target', 'keycloak') order by 1")
  $Need = @('openldr', 'openldr_target')
  if ($EnvText -match '(?m)^COMPOSE_PROFILES=[^\r\n]*keycloak') { $Need += 'keycloak' }
  foreach ($db in $Need) { if ($Dbs -notcontains $db) { throw "the $db database is missing" } }
  foreach ($db in $Dbs) {
    Invoke-Docker compose exec -T postgres pg_dump -Fc -U openldr -f "/tmp/openldr-backup-$db.dump" $db | Out-Null
    Invoke-Docker compose cp "postgres:/tmp/openldr-backup-$db.dump" (Join-Path $Out "$db.dump") | Out-Null
    Invoke-Docker compose exec -T postgres rm -f "/tmp/openldr-backup-$db.dump" | Out-Null
  }
  Invoke-Docker compose exec -T postgres pg_dumpall --globals-only -U openldr -f /tmp/openldr-backup-globals.sql | Out-Null
  Invoke-Docker compose cp postgres:/tmp/openldr-backup-globals.sql (Join-Path $Out 'globals.sql') | Out-Null
  Invoke-Docker compose exec -T postgres rm -f /tmp/openldr-backup-globals.sql | Out-Null
  [IO.File]::WriteAllText((Join-Path $Out 'databases.txt'), (($Dbs -join "`n") + "`n"))

  # 2. The file store. Garage is stopped while its volume is copied, and started again even when the
  #    copy fails. The copy uses the PostgreSQL image the install already has.
  $pgId = Invoke-Docker compose ps -q postgres
  $Image = Invoke-Docker inspect -f '{{.Config.Image}}' $pgId
  Invoke-Docker compose stop storage | Out-Null
  $Stopped = $true
  $storageId = Invoke-Docker compose ps -aq storage
  Invoke-Docker run --rm --volumes-from $storageId -v "${Out}:/backup" $Image `
    tar czf /backup/storage.tar.gz -C /var/lib/garage . | Out-Null
  Invoke-Docker compose start storage | Out-Null
  $Stopped = $false

  # 3. Settings and keys: .env holds SECRETS_ENCRYPTION_KEY and the passwords. Keep this folder private.
  #    version.txt records the release, so a restore runs the same one.
  $Version = Invoke-Docker compose exec -T api node -p "require('/app/package.json').version"
  [IO.File]::WriteAllText((Join-Path $Out 'version.txt'), "$Version`n")
  & tar -czf (Join-Path $Out 'install.tar.gz') @Files
  if ($LASTEXITCODE -ne 0) { throw "tar failed with exit code $LASTEXITCODE" }

  # 4. Mark the run complete, then delete earlier dated runs older than KeepDays.
  New-Item -ItemType File -Path (Join-Path $Out 'COMPLETE') | Out-Null
  $cutoff = (Get-Date).AddDays(-$KeepDays)
  Get-ChildItem -LiteralPath $Dest -Directory |
    Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}-\d{6}$' -and $_.FullName -ne $Out -and $_.LastWriteTime -lt $cutoff } |
    Remove-Item -Recurse -Force

  $mb = [math]::Round(((Get-ChildItem -LiteralPath $Out -Recurse -File | Measure-Object Length -Sum).Sum) / 1MB, 1)
  Write-Output "openldr backup OK: $Out ($mb MB)"
} catch {
  [Console]::Error.WriteLine("openldr backup: $($_.Exception.Message)")
  $Failed = $true
} finally {
  if ($Stopped) { & docker compose start storage | Out-Null }
  Remove-Item -LiteralPath $Lock -Force
}
if ($Failed) { exit 1 }
exit 0
```

Execute-o uma vez à mão no PowerShell, a partir da pasta de instalação:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\openldr-backup.ps1
```

Mostra `openldr backup OK:` com a nova pasta e o seu tamanho. Funciona como o script Linux: só uma execução de cada vez, uma nova pasta datada em cada execução, `COMPLETE` escrito no fim, e as mesmas duas definições, como variáveis de ambiente. Só o seu utilizador Windows pode ler a pasta de cópias. Uma pasta que já dá acesso a outra pessoa é recusada, porque as cópias contêm as chaves.

#### 2. Executá-lo todas as noites

Execute estas linhas uma vez no PowerShell, com o utilizador Windows que executa o Docker Desktop. Use a sua própria pasta de instalação:

```powershell
$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument '/c powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\openldr\openldr-backup.ps1" >> "C:\openldr\backups\backup.log" 2>&1'
$trigger = New-ScheduledTaskTrigger -Daily -At 2am
Register-ScheduledTask -TaskName 'OpenLDR backup' -Action $action -Trigger $trigger
```

Execute primeiro o script à mão, como no passo 1, para que a pasta `backups` exista para o registo. O Docker Desktop só funciona enquanto o seu utilizador Windows tem sessão iniciada, por isso a tarefa só corre nesse tempo. Mantenha esse utilizador com sessão iniciada, com o ecrã bloqueado. Copie as cópias para fora do servidor, como no passo 4 para Linux.

#### 3. Restaurar uma cópia

Guarde este ficheiro com o nome `openldr-restore.ps1`, em qualquer lugar fora da pasta onde vai restaurar:

```powershell
# Restore an OpenLDR backup made on Windows into the current folder, which must be empty.
#   powershell -NoProfile -ExecutionPolicy Bypass -File C:\path\to\openldr-restore.ps1 C:\openldr\backups\2026-12-04-020000
# For a restore drill, give the drill its own Compose project and ports, so it never touches the
# real install's volumes. Set these first in the same window:
#   $env:OPENLDR_DRILL_PROJECT = 'openldr-drill'; $env:OPENLDR_DRILL_HTTP_PORT = '8080'; $env:OPENLDR_DRILL_HTTPS_PORT = '8443'
param([string]$Backup = '')
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2

function Fail([string]$Message) { [Console]::Error.WriteLine("openldr restore: $Message"); exit 1 }
# Runs docker, returns what it prints, and stops on a failed exit code. Docker writes progress to
# stderr, so stderr alone is not treated as a failure.
function Invoke-Docker {
  $old = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $out = & docker @args } finally { $ErrorActionPreference = $old }
  if ($LASTEXITCODE -ne 0) { throw "docker $($args -join ' ') failed with exit code $LASTEXITCODE" }
  $out
}
function Test-Filled([string]$Path) { (Test-Path -LiteralPath $Path -PathType Leaf) -and (Get-Item -LiteralPath $Path).Length -gt 0 }

if (-not $Backup) { Fail 'give the backup folder, for example: openldr-restore.ps1 C:\openldr\backups\2026-12-04-020000' }
if (-not (Test-Path -LiteralPath $Backup -PathType Container)) { Fail "no such folder: $Backup" }
$B = (Resolve-Path -LiteralPath $Backup).Path
$Dir = (Get-Location).Path
$Drill = $env:OPENLDR_DRILL_PROJECT

# 1. Check everything before changing anything.
if (@(Get-ChildItem -LiteralPath $Dir -Force).Count -gt 0) { Fail "run it in an empty folder; $Dir is not empty" }
if (-not (Test-Path -LiteralPath (Join-Path $B 'COMPLETE'))) { Fail "$B has no COMPLETE file: that backup did not finish" }
foreach ($f in 'globals.sql', 'databases.txt', 'storage.tar.gz', 'install.tar.gz', 'version.txt') {
  if (-not (Test-Filled (Join-Path $B $f))) { Fail "$(Join-Path $B $f) is missing or empty" }
}
$Archive = Join-Path $B 'install.tar.gz'
$list = & tar -tzf $Archive
if ($LASTEXITCODE -ne 0) { Fail "cannot read $Archive" }
if ($list -notcontains 'openldr.ps1') { Fail "$B was not made on Windows. Restore it with openldr-restore.sh on Linux or macOS." }
$EnvText = (& tar -xzOf $Archive .env) -join "`n"
if ($LASTEXITCODE -ne 0) { Fail "cannot read .env from $Archive" }
$Dbs = @([IO.File]::ReadAllLines((Join-Path $B 'databases.txt')) | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$Need = @('openldr', 'openldr_target')
if ($EnvText -match '(?m)^COMPOSE_PROFILES=[^\r\n]*keycloak') { $Need += 'keycloak' }
foreach ($db in $Need) { if ($Dbs -notcontains $db) { Fail "the backup has no $db database, and this install needs it" } }
foreach ($db in $Dbs) { if (-not (Test-Filled (Join-Path $B "$db.dump"))) { Fail "$(Join-Path $B "$db.dump") is missing or empty" } }
if ($Drill -and (-not $env:OPENLDR_DRILL_HTTP_PORT -or -not $env:OPENLDR_DRILL_HTTPS_PORT)) {
  Fail 'a drill needs OPENLDR_DRILL_HTTP_PORT and OPENLDR_DRILL_HTTPS_PORT too'
}
if ($Drill) { $Project = $Drill }
elseif ($EnvText -match '(?m)^COMPOSE_PROJECT_NAME=([^\r\n]+)') { $Project = $Matches[1].Trim() }
else { Fail "the backup's .env has no COMPOSE_PROJECT_NAME" }
try { $vols = @(Invoke-Docker volume ls -q --filter "label=com.docker.compose.project=$Project") }
catch { Fail "could not list Docker volumes, so it cannot check for the project $Project" }
if ($vols.Count -gt 0) {
  Fail "Docker already has volumes for the project $Project. Restore on a machine without it, or run a drill with OPENLDR_DRILL_PROJECT."
}

# 2. The settings, configuration and launcher, pointed at the backup's release.
& tar -xzf $Archive -C $Dir
if ($LASTEXITCODE -ne 0) { Fail "could not unpack $Archive" }
$EnvPath = Join-Path $Dir '.env'
$text = [IO.File]::ReadAllText($EnvPath)
$version = ([IO.File]::ReadAllText((Join-Path $B 'version.txt'))).Trim()
$text = $text -replace '(?m)^OPENLDR_VERSION=[^\r\n]*', "OPENLDR_VERSION=$version"
if ($Drill) {
  $text = $text -replace '(?m)^COMPOSE_PROJECT_NAME=[^\r\n]*', "COMPOSE_PROJECT_NAME=$Drill"
  $text = $text -replace '(?m)^GATEWAY_HTTP_PORT=[^\r\n]*', "GATEWAY_HTTP_PORT=$($env:OPENLDR_DRILL_HTTP_PORT)"
  $text = $text -replace '(?m)^GATEWAY_HTTPS_PORT=[^\r\n]*', "GATEWAY_HTTPS_PORT=$($env:OPENLDR_DRILL_HTTPS_PORT)"
}
[IO.File]::WriteAllText($EnvPath, $text, (New-Object Text.UTF8Encoding($false)))
# .env holds the keys: readable by this Windows user only, as the installer leaves it.
& icacls $EnvPath /inheritance:r /grant:r "$($env:USERNAME):(M)" | Out-Null
if ($LASTEXITCODE -ne 0) { Fail "could not make $EnvPath private" }

# Docker Compose lets environment variables override .env. Clear every name .env sets, then check
# that Compose now sees the project checked above, before any database is touched.
$names = [regex]::Matches($text, '(?m)^([A-Za-z_][A-Za-z0-9_]*)=') | ForEach-Object { $_.Groups[1].Value }
foreach ($k in @($names) + 'COMPOSE_FILE', 'COMPOSE_PROFILES', 'COMPOSE_ENV_FILES') {
  Remove-Item -LiteralPath "Env:$k" -ErrorAction SilentlyContinue
}
$seen = ''
try { $seen = (@(Invoke-Docker compose config) | Where-Object { $_ -match '^name: ' } | Select-Object -First 1) -replace '^name: ', '' } catch { }
if ($seen -ne $Project) { Fail "Docker Compose sees the project '$seen', not $Project. Nothing in the databases was changed." }

try {
  # 3. The databases: roles first, then each database. Files are copied into the container, so
  #    PowerShell never re-encodes them. Any error stops the restore.
  Invoke-Docker compose up -d postgres | Out-Null
  $ready = $false
  for ($i = 0; $i -lt 90 -and -not $ready; $i++) {
    $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    & docker compose exec -T postgres pg_isready -U openldr *> $null
    $ready = ($LASTEXITCODE -eq 0)
    $ErrorActionPreference = $old
    if (-not $ready) { Start-Sleep -Seconds 2 }
  }
  if (-not $ready) { throw 'PostgreSQL did not start within 3 minutes' }
  Invoke-Docker compose cp (Join-Path $B 'globals.sql') postgres:/tmp/openldr-restore-globals.sql | Out-Null
  Invoke-Docker compose exec -T postgres sh -c `
    'grep -v ''^CREATE ROLE openldr;$'' /tmp/openldr-restore-globals.sql | psql -v ON_ERROR_STOP=1 -q -U openldr -d postgres' | Out-Null
  foreach ($db in $Dbs) {
    Invoke-Docker compose exec -T postgres dropdb -U openldr --if-exists $db | Out-Null
    Invoke-Docker compose exec -T postgres createdb -U openldr $db | Out-Null
    Invoke-Docker compose cp (Join-Path $B "$db.dump") "postgres:/tmp/openldr-restore-$db.dump" | Out-Null
    Invoke-Docker compose exec -T postgres pg_restore -U openldr -d $db --exit-on-error "/tmp/openldr-restore-$db.dump" | Out-Null
    Invoke-Docker compose exec -T postgres rm -f "/tmp/openldr-restore-$db.dump" | Out-Null
  }
  Invoke-Docker compose exec -T postgres rm -f /tmp/openldr-restore-globals.sql | Out-Null

  # 4. The file store.
  Invoke-Docker compose create storage | Out-Null
  $Image = Invoke-Docker inspect -f '{{.Config.Image}}' (Invoke-Docker compose ps -q postgres)
  $storageId = Invoke-Docker compose ps -aq storage
  Invoke-Docker run --rm --volumes-from $storageId -v "${B}:/backup:ro" $Image `
    tar xzf /backup/storage.tar.gz -C /var/lib/garage | Out-Null

  # 5. Start everything.
  Invoke-Docker compose up -d | Out-Null
} catch {
  Fail $_.Exception.Message
}
Write-Output "openldr restore OK in $Dir (project $Project). Now run .\openldr.ps1 health and .\openldr.ps1 doctor."
exit 0
```

Crie uma pasta vazia, e execute lá o script com o caminho completo da pasta datada da cópia:

```powershell
mkdir C:\openldr; cd C:\openldr
powershell -NoProfile -ExecutionPolicy Bypass -File C:\path\to\openldr-restore.ps1 C:\path\to\backups\2026-12-04-020000
```

Faz as mesmas verificações que o script Linux antes de mudar qualquer coisa, e para em qualquer erro. Depois verifique-o, e procure o que o passo 3 da restauração Linux indica:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\openldr.ps1 health
powershell -NoProfile -ExecutionPolicy Bypass -File .\openldr.ps1 doctor
```

#### 4. Testar uma restauração todos os meses

As regras de um exercício são as mesmas que acima: uma máquina que não consiga contactar sistemas reais, e o projeto e as portas próprios do exercício. Numa só janela do PowerShell:

```powershell
mkdir C:\openldr-drill; cd C:\openldr-drill
$env:OPENLDR_DRILL_PROJECT = 'openldr-drill'; $env:OPENLDR_DRILL_HTTP_PORT = '8080'; $env:OPENLDR_DRILL_HTTPS_PORT = '8443'
powershell -NoProfile -ExecutionPolicy Bypass -File C:\path\to\openldr-restore.ps1 C:\path\to\backups\2026-12-04-020000
docker compose config | Select-String '^name:'
```

A última linha deve mostrar `name: openldr-drill`. Se mostrar outro nome, um erro ou nada, abra uma janela nova do PowerShell sem `COMPOSE_PROJECT_NAME` nem `COMPOSE_FILE`, e verifique de novo. Depois verifique `health`, `doctor` e alguns registos. Depois apague o exercício, só a partir da sua pasta:

```powershell
docker compose -p openldr-drill -f docker-compose.yml down -v
```

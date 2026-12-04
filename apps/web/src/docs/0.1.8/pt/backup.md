# Cópias de segurança noturnas

Esta página configura uma cópia de segurança noturna de um servidor OpenLDR, e mostra como a restaurar. Aplica-se a uma instalação feita com o instalador em Linux ou macOS. [Atualizações planeadas](/docs/upgrading) trata da cópia a fazer antes de uma atualização.

Uma cópia contém tudo o que é preciso para reconstruir o servidor:

| Ficheiro | O que contém |
| --- | --- |
| `openldr.dump` | A base principal: registos, definições, utilizadores, auditoria. |
| `openldr_target.dump` | O armazém que os relatórios e as consultas leem. |
| `keycloak.dump` | A base do Keycloak, numa instalação que usa Keycloak. |
| `globals.sql` | Os papéis da base de dados e as suas palavras-passe. |
| `storage.tar.gz` | O armazenamento de ficheiros: ficheiros enviados, saídas de relatórios, ficheiros dos plugins. |
| `install.tar.gz` | `.env`, `config`, `data`, `docker-compose.yml` e o lançador `openldr`. |
| `version.txt` | A versão do OpenLDR, para que uma restauração execute a mesma. |

`.env` contém `SECRETS_ENCRYPTION_KEY` e todas as palavras-passe. Sem ele, um servidor restaurado não consegue ler as palavras-passe de conectores que guardou. Mantenha a pasta de cópias tão privada como o servidor.

As bases são copiadas com o servidor a correr. O armazenamento de ficheiros para durante os poucos segundos da sua cópia, por isso um envio de ficheiro nesses segundos falha. Execute a cópia a uma hora calma.

## 1. Guardar o script

Guarde este ficheiro como `openldr-backup.sh` na pasta de instalação, ao lado de `.env`:

```sh
#!/bin/sh
# Nightly backup of an OpenLDR install. Put this file in the install folder (next to .env) and run it
# from there, or from cron. It writes one dated folder per run and keeps the last OPENLDR_BACKUP_KEEP_DAYS.
set -eu

DIR=$(cd "$(dirname "$0")" && pwd)
DEST=${OPENLDR_BACKUP_DIR:-$DIR/backups}
KEEP_DAYS=${OPENLDR_BACKUP_KEEP_DAYS:-14}
cd "$DIR"

STAMP=$(date +%Y-%m-%d-%H%M%S)
OUT=$DEST/$STAMP
mkdir -p "$OUT"
chmod 700 "$DEST" "$OUT"

# 1. Databases, while the server runs. Each dump is a consistent copy of one database.
DBS=$(docker compose exec -T postgres psql -U openldr -d postgres -Atc \
  "select datname from pg_database where datname in ('openldr', 'openldr_target', 'keycloak') order by 1")
for db in $DBS; do
  docker compose exec -T postgres pg_dump -Fc -U openldr "$db" > "$OUT/$db.dump"
done
docker compose exec -T postgres pg_dumpall --globals-only -U openldr > "$OUT/globals.sql"

# 2. The file store. Garage is stopped for the few seconds the copy takes, and started again
#    even when the copy fails. The copy uses the PostgreSQL image the install already has.
IMAGE=$(docker inspect -f '{{.Config.Image}}' "$(docker compose ps -q postgres)")
docker compose stop storage >/dev/null
trap 'docker compose start storage >/dev/null' EXIT
docker run --rm --volumes-from "$(docker compose ps -aq storage)" -v "$OUT":/backup "$IMAGE" \
  tar czf /backup/storage.tar.gz -C /var/lib/garage .
docker compose start storage >/dev/null
trap - EXIT

# 3. Settings and keys: .env holds SECRETS_ENCRYPTION_KEY and the passwords. Keep this folder private.
#    version.txt records the release, so a restore runs the same one.
docker compose exec -T api node -p "require('/app/package.json').version" > "$OUT/version.txt"
tar czf "$OUT/install.tar.gz" --exclude="./$(basename "$DEST")" .env config data docker-compose*.yml openldr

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

Mostra `openldr backup OK:` com a nova pasta e o seu tamanho, por exemplo `backups/2026-12-04-020000`. A pasta contém os ficheiros da tabela acima, e um ficheiro vazio `COMPLETE`. Uma execução que para a meio não tem ficheiro `COMPLETE`, e o script termina com erro.

Duas definições mudam o local e a duração:

| Definição | Por omissão | O que faz |
| --- | --- | --- |
| `OPENLDR_BACKUP_DIR` | `backups` na pasta de instalação | Para onde vão as pastas datadas. |
| `OPENLDR_BACKUP_KEEP_DAYS` | `14` | As pastas mais antigas do que este número de dias são apagadas depois de uma execução bem-sucedida. |

Com o Docker Desktop, a pasta de cópias tem de estar numa pasta que o Docker possa partilhar, como a sua pasta pessoal. A cópia do armazenamento monta-a num contentor.

## 3. Executá-lo todas as noites

Abra o seu crontab com `crontab -e`, e acrescente esta linha. Use a sua própria pasta de instalação:

```text
0 2 * * * /home/you/openldr_ce/openldr-backup.sh >> /home/you/openldr_ce/backups/backup.log 2>&1
```

Corre às 02:00 todas as noites, e acrescenta a saída de cada execução a `backup.log`. Verifique de vez em quando o registo e o ficheiro `COMPLETE` da pasta mais recente.

## 4. Copiar as cópias para fora do servidor

Uma cópia no mesmo disco perde-se com o disco. Copie todos os dias a pasta `backups` para outra máquina ou para armazenamento externo, com a ferramenta que o seu laboratório já usa. Mantenha essa cópia tão privada como o servidor.

## Restaurar uma cópia

Restaure num servidor novo, ou numa pasta nova. Use a pasta datada que quer, aqui chamada `BACKUP`.

### 1. Descomprimir os ficheiros de instalação

Crie uma pasta vazia, e descomprima nela as definições, a configuração e o lançador:

```shell
mkdir ~/openldr_ce && cd ~/openldr_ce
tar xzf BACKUP/install.tar.gz
```

Execute a mesma versão da cópia:

```shell
sed -i "s/^OPENLDR_VERSION=.*/OPENLDR_VERSION=$(cat BACKUP/version.txt)/" .env
```

No macOS, use `sed -i ''` em vez de `sed -i`.

Se o servidor original ainda corre na mesma máquina, mude também `COMPOSE_PROJECT_NAME`, `GATEWAY_HTTP_PORT` e `GATEWAY_HTTPS_PORT` em `.env`, para que os dois não entrem em conflito.

### 2. Restaurar as bases

Inicie só o PostgreSQL, e espere que esteja pronto:

```shell
docker compose up -d postgres
until docker compose exec -T postgres pg_isready -U openldr; do sleep 2; done
```

Restaure os papéis, e depois cada base:

```shell
docker compose exec -T postgres psql -U openldr -d postgres < BACKUP/globals.sql
for db in openldr openldr_target keycloak; do
  [ -f BACKUP/$db.dump ] || continue
  docker compose exec -T postgres dropdb -U openldr --if-exists $db
  docker compose exec -T postgres createdb -U openldr $db
  docker compose exec -T postgres pg_restore -U openldr -d $db --exit-on-error < BACKUP/$db.dump
done
```

`role "openldr" already exists` é esperado. As outras linhas restauram os restantes papéis.

### 3. Restaurar o armazenamento de ficheiros

```shell
docker compose create storage
IMAGE=$(docker inspect -f '{{.Config.Image}}' "$(docker compose ps -q postgres)")
docker run --rm --volumes-from "$(docker compose ps -aq storage)" -v "BACKUP":/backup:ro "$IMAGE" \
  tar xzf /backup/storage.tar.gz -C /var/lib/garage
```

Use o caminho completo da pasta de cópias em `-v`.

### 4. Iniciar e verificar

```shell
docker compose up -d
./openldr health
./openldr doctor
```

`health` deve mostrar cada parte `up`. Em `doctor`, **Secrets key** e **Connectors** devem passar: a chave restaurada lê as palavras-passe de conectores guardadas. Depois inicie sessão no Studio e veja registos recentes e um relatório.

## Testar uma restauração todos os meses

Uma cópia nunca restaurada não está provada. Uma vez por mês, restaure a cópia mais recente numa pasta nova noutra máquina, ou na mesma com o seu próprio nome de projeto e as suas próprias portas, como no passo 1 acima. Verifique `health`, `doctor` e alguns registos, e depois remova o teste com `docker compose down -v` só nessa pasta.

## Outros armazéns

Este script faz cópia do armazém PostgreSQL que o instalador configura. Quando o armazém é SQL Server ou MySQL, faça a sua cópia com as ferramentas próprias dessa base, à mesma hora que este script.

## Windows

Esta página cobre Linux e macOS. Uma versão testada para Windows Server ainda não está pronta. Até lá, use no Windows os passos de cópia de [Atualizações planeadas](/docs/upgrading).

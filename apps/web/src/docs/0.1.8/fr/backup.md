# Sauvegardes nocturnes

Cette page met en place une sauvegarde nocturne d'un serveur OpenLDR, et montre comment la restaurer et comment tester une restauration. Elle concerne une installation faite avec l'installateur sous Linux ou macOS. [Mises à niveau planifiées](/docs/upgrading) traite de la sauvegarde à faire avant une mise à niveau.

Une sauvegarde contient tout ce qu'il faut pour reconstruire le serveur :

| Fichier | Ce qu'il contient |
| --- | --- |
| `openldr.dump` | La base principale : dossiers, réglages, utilisateurs, audit. |
| `openldr_target.dump` | L'entrepôt que lisent les rapports et les requêtes. |
| `keycloak.dump` | La base de Keycloak, quand l'installation en a une. |
| `globals.sql` | Les rôles de la base de données et leurs mots de passe. |
| `storage.tar.gz` | Le stockage de fichiers : fichiers envoyés, sorties de rapports, fichiers des plugins. |
| `install.tar.gz` | `.env`, `config`, `data`, les fichiers Compose, le lanceur `openldr` et `renew-cert.sh`. |
| `version.txt` | La version d'OpenLDR, pour qu'une restauration lance la même. |
| `databases.txt` | Les bases que contient cette sauvegarde, pour qu'une restauration sache ce qu'elle doit trouver. |

`.env` contient `SECRETS_ENCRYPTION_KEY` et tous les mots de passe. Sans lui, un serveur restauré ne peut pas lire les mots de passe de connecteurs qu'il a enregistrés. Gardez le dossier de sauvegarde aussi privé que le serveur.

## Ce qu'une sauvegarde nocturne peut et ne peut pas faire

Les bases sont copiées pendant que le serveur tourne. Chaque copie de base est cohérente en elle-même.

Le stockage de fichiers est copié quelques secondes après les bases, et il est arrêté pendant sa copie. Cet arrêt dure autant que la copie, qui grandit avec le nombre de fichiers. Un envoi de fichier pendant ce temps échoue : lancez la sauvegarde à une heure calme, et notez combien de temps prend une exécution sur votre serveur.

Comme les deux copies sont faites à quelques secondes d'écart, un changement entre les deux peut les décaler. Par exemple, un fichier remplacé pendant ces secondes peut manquer après une restauration, alors qu'un dossier pointe encore vers lui. Vérifiez des dossiers et des fichiers récents après chaque restauration. Quand il vous faut une copie sans écart, par exemple avant de passer à un nouveau serveur, arrêtez d'abord les écritures du serveur, comme le montre [Mises à niveau planifiées](/docs/upgrading).

## 1. Enregistrer le script de sauvegarde

Enregistrez ce fichier sous le nom `openldr-backup.sh` dans le dossier d'installation, à côté de `.env` :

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

Puis rendez-le exécutable :

```shell
chmod +x openldr-backup.sh
```

## 2. Le lancer une fois à la main

```shell
./openldr-backup.sh
```

Il affiche `openldr backup OK:` avec le nouveau dossier et sa taille, par exemple `backups/2026-12-04-020000`. Le dossier contient les fichiers du tableau ci-dessus, et un fichier vide `COMPLETE`.

Une exécution qui échoue s'arrête, se termine en erreur et ne laisse pas de fichier `COMPLETE`. Une exécution n'écrit jamais dans un dossier précédent, et une seule exécution travaille à la fois. Une deuxième exécution lancée pendant la première refuse, et nomme le dossier `.running` qu'elle a trouvé. Supprimez ce dossier seulement si aucune sauvegarde ne tourne.

Deux réglages changent l'emplacement et la durée :

| Réglage | Par défaut | Ce qu'il fait |
| --- | --- | --- |
| `OPENLDR_BACKUP_DIR` | `backups` dans le dossier d'installation | Où vont les dossiers datés. |
| `OPENLDR_BACKUP_KEEP_DAYS` | `14` | Les dossiers plus anciens que ce nombre de jours sont supprimés après une exécution réussie. |

Avec Docker Desktop, le dossier de sauvegarde doit se trouver dans un dossier que Docker peut partager, comme votre dossier personnel. La copie du stockage le monte dans un conteneur.

## 3. Le lancer chaque nuit

Ouvrez votre crontab avec `crontab -e`, et ajoutez cette ligne. Utilisez votre propre dossier d'installation :

```text
0 2 * * * /home/you/openldr_ce/openldr-backup.sh >> /home/you/openldr_ce/backups/backup.log 2>&1
```

Il s'exécute à 02:00 chaque nuit, et ajoute la sortie de chaque exécution à `backup.log`. Vérifiez de temps en temps le journal et le fichier `COMPLETE` du dossier le plus récent.

## 4. Copier les sauvegardes hors du serveur

Une sauvegarde sur le même disque disparaît avec le disque. Copiez chaque jour le dossier `backups` sur une autre machine ou un stockage externe, avec l'outil que votre laboratoire utilise déjà. Ne copiez que les dossiers qui ont un fichier `COMPLETE`. Gardez la copie aussi privée que le serveur.

## Restaurer une sauvegarde

Restaurez sur un nouveau serveur, ou sur un serveur reconstruit, une fois l'ancien disparu. Pour tester une restauration pendant que le serveur tourne, faites plutôt un exercice, ci-dessous.

### 1. Enregistrer le script de restauration

Enregistrez ce fichier sous le nom `openldr-restore.sh`, n'importe où hors du dossier dans lequel vous restaurez :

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

### 2. Le lancer dans un dossier vide

Créez un dossier vide pour l'installation, et lancez-y le script avec le chemin complet du dossier de sauvegarde daté :

```shell
mkdir ~/openldr_ce && cd ~/openldr_ce
sh /path/to/openldr-restore.sh /path/to/backups/2026-12-04-020000
```

Avant de changer quoi que ce soit, il vérifie les points suivants, et s'arrête avec un message si l'un d'eux ne va pas :

- le dossier est vide ;
- la sauvegarde a son fichier `COMPLETE` et chaque fichier dont elle a besoin ;
- la sauvegarde contient `openldr` et `openldr_target`, et aussi `keycloak` quand l'installation se connecte avec Keycloak, chacune avec une copie non vide ;
- Docker n'a pas déjà de volumes pour le projet de cette installation, et Docker a bien répondu.

Il décompresse ensuite les réglages et vérifie que Docker Compose voit le même projet, quoi que votre shell définisse. Sinon, il s'arrête avant de toucher une base, et ne laisse que les réglages décompressés dans le dossier.

Il restaure ensuite les réglages et la même version, les rôles, chaque base et le stockage de fichiers, puis démarre le serveur. Toute erreur l'arrête. Il se termine par `openldr restore OK`.

### 3. Vérifier

```shell
./openldr health
./openldr doctor
```

`health` doit montrer chaque partie `up`. Dans `doctor`, **Secrets key** et **Connectors** doivent réussir : la clé restaurée lit les mots de passe de connecteurs enregistrés. Connectez-vous ensuite à Studio et regardez des dossiers récents, leurs fichiers et un rapport.

### 4. Let's Encrypt

Une installation qui utilise un certificat Let's Encrypt fonctionne avec le certificat restauré jusqu'à son expiration. Pour le renouveler sur le nouveau serveur, relancez l'installateur dans le dossier restauré, avec les mêmes `--server-name` et `--letsencrypt` que la première installation. Il émet le certificat et affiche la ligne de renouvellement à ajouter à cron.

## Tester une restauration chaque mois

Une sauvegarde jamais restaurée n'est pas prouvée. Une fois par mois, restaurez la sauvegarde la plus récente sous forme d'exercice.

Faites l'exercice sur une machine qui ne peut pas joindre votre serveur central, les bases de vos connecteurs, DHIS2 ou les autres systèmes auxquels votre serveur envoie des données. Le serveur restauré démarre sa synchronisation et ses connecteurs avec l'identité et les mots de passe de votre laboratoire : il ne doit pas les joindre.

Donnez à l'exercice son propre nom de projet et ses propres ports, pour qu'il ne touche jamais aux volumes d'une vraie installation :

```shell
mkdir ~/openldr-drill && cd ~/openldr-drill
OPENLDR_DRILL_PROJECT=openldr-drill OPENLDR_DRILL_HTTP_PORT=8080 OPENLDR_DRILL_HTTPS_PORT=8443 \
  sh /path/to/openldr-restore.sh /path/to/backups/2026-12-04-020000
```

Un exercice laisse aussi de côté le service de mise à jour automatique. Votre shell peut encore définir `COMPOSE_PROJECT_NAME` ou `COMPOSE_FILE`, et Docker Compose les suit avant `.env`. Vérifiez donc d'abord, depuis le dossier de l'exercice, que Compose voit l'exercice :

```shell
docker compose config | grep '^name:'
```

Il doit afficher `name: openldr-drill`. S'il affiche un autre nom, une erreur ou rien, ouvrez un nouveau shell sans ces réglages, et vérifiez de nouveau. Puis vérifiez `health`, `doctor` et quelques dossiers, comme à l'étape 3. Ne mettez pas en place le renouvellement Let's Encrypt dans un exercice. Puis supprimez-le, depuis le dossier de l'exercice seulement. La commande nomme le projet et le fichier de l'exercice, pour qu'un réglage du shell ne puisse pas la diriger vers une autre installation :

```shell
docker compose -p openldr-drill -f docker-compose.yml down -v
```

Cela supprime les conteneurs et les volumes de l'exercice, qui appartiennent à son propre projet.

## Autres entrepôts

Ces scripts sauvegardent l'entrepôt PostgreSQL que l'installateur met en place. Quand l'entrepôt est SQL Server ou MySQL, sauvegardez-le avec les outils propres à cette base, au même moment que le script de sauvegarde.

## Windows

Cette page couvre Linux et macOS. Une version testée pour Windows Server n'est pas encore prête. En attendant, utilisez sous Windows les étapes de sauvegarde de [Mises à niveau planifiées](/docs/upgrading).

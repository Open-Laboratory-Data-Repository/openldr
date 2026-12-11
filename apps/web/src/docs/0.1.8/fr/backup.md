# Sauvegardes nocturnes

OpenLDR 0.1.25 et les versions suivantes sauvegardent une installation serveur par eux-mêmes. Cette page active la sauvegarde nocturne, copie les sauvegardes hors du serveur, en restaure une et teste une restauration. Pour une installation antérieure à 0.1.25, utilisez les scripts de [Installations antérieures à 0.1.25](#installations-anterieures-a-0-1-25). [Mises à niveau planifiées](/docs/upgrading) traite de la sauvegarde à faire avant une mise à niveau.

Les commandes ci-dessous se lancent depuis le dossier d'installation. Connectez-vous d'abord avec `./openldr login`, avec un utilisateur qui a l'autorisation **Gérer les sauvegardes**. Studio offre les mêmes actions dans **Paramètres**, puis **Sauvegardes**.

## Activer la sauvegarde nocturne

```shell
./openldr backup schedule --on --time 02:00 --keep-days 14
./openldr backup schedule
```

La première ligne l'active à 02:00 et garde 14 jours de sauvegardes. La seconde affiche la planification. L'heure est celle du fuseau horaire du laboratoire, défini dans **Paramètres**, puis **Laboratoire**. Sans fuseau, c'est l'UTC.

Après chaque sauvegarde terminée, OpenLDR supprime les sauvegardes plus anciennes que les jours conservés. La sauvegarde terminée la plus récente reste toujours. Une sauvegarde en échec est gardée, pour que vous puissiez lire pourquoi, et elle est supprimée avec les autres quand elle est assez ancienne.

## Ce que contient une sauvegarde

Chaque sauvegarde est un dossier au nom de son heure de début, en UTC, par exemple `2026-12-11-020005`. Elle se trouve dans le volume Docker `backups` de l'installation.

| Fichier | Ce qu'il contient |
| --- | --- |
| `openldr.dump` | La base principale : dossiers, réglages, utilisateurs, audit. |
| `openldr_target.dump` | L'entrepôt que lisent les rapports et les requêtes. |
| `keycloak.dump` | La base Keycloak, quand l'installation en a une. |
| `globals.sql` | Les rôles de la base et leurs mots de passe. |
| `databases.txt` | Les bases que contient cette sauvegarde. |
| `storage/` et `storage.txt` | Les fichiers stockés : envois, sorties de rapports, fichiers de plugins, avec une taille et une somme de contrôle pour chacun. |
| `install/.env` | Les réglages, clés et mots de passe de l'installation. |
| `install/config/trust` | Les certificats auxquels cette installation fait confiance. |
| `version.txt` | La version d'OpenLDR, pour qu'une restauration lance la même. |
| `COMPLETE` | Écrit en dernier. Une sauvegarde sans lui n'est pas terminée et ne peut pas être restaurée. |

`.env` contient `SECRETS_ENCRYPTION_KEY` et tous les mots de passe. Sans lui, un serveur restauré ne peut pas lire les mots de passe de connecteurs stockés. Gardez chaque sauvegarde aussi privée que le serveur.

## Ce qu'une sauvegarde peut et ne peut pas faire

Le serveur continue de tourner pendant une sauvegarde. Chaque copie de base est cohérente en elle-même. Les fichiers stockés sont copiés après les bases, donc un fichier ajouté ou remplacé entre les deux peut être décalé par rapport aux dossiers après une restauration. Vérifiez les dossiers et fichiers récents après chaque restauration. Quand il vous faut une copie sans écart, par exemple avant de passer à un nouveau serveur, arrêtez d'abord les écritures du serveur, comme le montre [Mises à niveau planifiées](/docs/upgrading).

Une seule sauvegarde tourne à la fois. Une seconde, à la main ou par la planification, est refusée pendant que la première tourne.

## Faire une sauvegarde maintenant

```shell
./openldr backup now
./openldr backup list
```

`now` attend que la sauvegarde soit terminée et affiche son nom et sa taille. `list` affiche chaque sauvegarde, la plus récente d'abord, avec la raison de tout échec.

## Copier les sauvegardes hors du serveur

Une sauvegarde dans le volume `backups` disparaît avec le serveur. Copiez-en une ailleurs au moins une fois par semaine :

```shell
./openldr backup export 2026-12-11-020005 --out data/2026-12-11-020005.tar
```

Le fichier va dans le dossier `data` de l'installation, lisible par vous seul. Copiez-le sur un disque ou une machine éloignée du serveur, puis supprimez-le de `data`. Dans Studio, **Télécharger** sur la ligne d'une sauvegarde donne le même fichier.

## Restaurer une sauvegarde

Une restauration crée une nouvelle installation à partir d'un `.tar` exporté, dans un dossier nouveau ou vide. Copiez le `.tar` sur le nouveau serveur, puis lancez l'installateur avec `--restore` :

```shell
curl -fsSL https://raw.githubusercontent.com/Open-Laboratory-Data-Repository/openldr/main/install/install.sh \
  | bash -s -- --dir ~/openldr_ce --restore /path/to/2026-12-11-020005.tar
```

Sous Windows, avec Docker Desktop :

```powershell
.\install.ps1 -Dir C:\openldr -Restore C:\path\to\2026-12-11-020005.tar
```

L'installateur s'arrête avec un message, avant de rien changer, quand :

- le `.tar` n'a pas de fichier `COMPLETE` ;
- le dossier n'est pas vide ;
- Docker a déjà un volume de base pour ce dossier.

Il écrit ensuite le `.env` de la sauvegarde avec un nom de projet Compose propre à ce dossier, remet les certificats de confiance et démarre la version nommée dans le `version.txt` de la sauvegarde. Il démarre PostgreSQL seul, restaure les rôles et chaque base, démarre le stockage de fichiers et remet chaque fichier stocké, en vérifiant chacun avec sa somme de contrôle. Toute erreur l'arrête, avec les étapes de nettoyage : dans le dossier, lancez le `docker compose -p <projet> down -v` qu'il affiche, videz le dossier et restaurez à nouveau. Le `-p` nomme le projet de ce dossier, donc un nom de projet défini dans votre shell ne peut pas diriger la commande vers une autre installation. D'ici là, une simple relance de l'installateur refuse le dossier. Quand la restauration se termine, il démarre tout et affiche l'adresse.

La version, les clés, la connexion et l'entrepôt viennent de la sauvegarde, donc `--restore` refuse `--version`, `--auth` et `--target-db`. La sauvegarde d'une installation avec le service de mise à jour automatique se restaure sans lui. Sous Linux, ajoutez `--self-update` pour le garder.

Vérifiez ensuite :

```shell
./openldr health
./openldr doctor
```

`health` doit montrer chaque partie `up`. Dans `doctor`, **Secrets key** et **Connectors** doivent réussir : la clé restaurée lit les mots de passe de connecteurs stockés. Puis connectez-vous à Studio et regardez des dossiers récents, leurs fichiers et un rapport.

Une installation qui utilise un certificat Let's Encrypt fonctionne avec le certificat restauré jusqu'à son expiration. Pour le renouveler sur le nouveau serveur, relancez l'installateur dans le dossier restauré, avec les mêmes `--server-name` et `--letsencrypt` que la première installation.

## Tester une restauration chaque mois

Une sauvegarde jamais restaurée n'est pas prouvée. Une fois par mois, restaurez la sauvegarde la plus récente comme exercice.

Faites l'exercice sur une machine qui ne peut pas joindre votre serveur central, les bases de vos connecteurs, DHIS2 ou d'autres systèmes auxquels votre serveur envoie des données. Le serveur restauré démarre sa synchronisation et ses connecteurs avec l'identité et les mots de passe de votre laboratoire, il ne doit donc pas les joindre.

Donnez à l'exercice son propre dossier et ses propres ports :

```shell
curl -fsSL https://raw.githubusercontent.com/Open-Laboratory-Data-Repository/openldr/main/install/install.sh \
  | bash -s -- --dir ~/openldr-drill --http-port 8080 --https-port 8443 --restore /path/to/2026-12-11-020005.tar
```

Le dossier donne à l'exercice son propre projet Compose, il ne touche donc jamais aux volumes d'une autre installation. Les ports remplacent ceux de la sauvegarde. Un exercice n'a jamais le service de mise à jour automatique. Vérifiez `health`, `doctor` et quelques dossiers, comme ci-dessus. Ne mettez pas en place le renouvellement Let's Encrypt dans un exercice. Puis supprimez-le, depuis le dossier de l'exercice seulement :

```shell
docker compose -p "$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' .env)" down -v
```

Cela supprime les conteneurs et volumes de l'exercice, qui appartiennent à son propre projet.

## Autres entrepôts

Les sauvegardes couvrent le PostgreSQL fourni avec OpenLDR. Quand l'entrepôt est SQL Server, MySQL ou un autre serveur PostgreSQL, une sauvegarde est refusée. Sauvegardez cet entrepôt avec ses propres outils.

## Installations antérieures à 0.1.25

Ces scripts sauvegardent et restaurent une installation antérieure à 0.1.25. Pour utiliser les commandes ci-dessus, mettez l'installation à niveau vers 0.1.25 ou plus avec le `docker-compose.yml` de cette version, qui ajoute le volume `backups`.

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

### Ce qu'une sauvegarde nocturne peut et ne peut pas faire

Les bases sont copiées pendant que le serveur tourne. Chaque copie de base est cohérente en elle-même.

Le stockage de fichiers est copié quelques secondes après les bases, et il est arrêté pendant sa copie. Cet arrêt dure autant que la copie, qui grandit avec le nombre de fichiers. Un envoi de fichier pendant ce temps échoue : lancez la sauvegarde à une heure calme, et notez combien de temps prend une exécution sur votre serveur.

Comme les deux copies sont faites à quelques secondes d'écart, un changement entre les deux peut les décaler. Par exemple, un fichier remplacé pendant ces secondes peut manquer après une restauration, alors qu'un dossier pointe encore vers lui. Vérifiez des dossiers et des fichiers récents après chaque restauration. Quand il vous faut une copie sans écart, par exemple avant de passer à un nouveau serveur, arrêtez d'abord les écritures du serveur, comme le montre [Mises à niveau planifiées](/docs/upgrading).

### 1. Enregistrer le script de sauvegarde

Enregistrez ce fichier sous le nom `openldr-backup.sh` dans le dossier d'installation, à côté de `.env` :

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

Puis rendez-le exécutable :

```shell
chmod +x openldr-backup.sh
```

### 2. Le lancer une fois à la main

```shell
./openldr-backup.sh
```

Il affiche `openldr backup OK:` avec le nouveau dossier et sa taille, par exemple `backups/2026-12-04-020000`. Le dossier contient les fichiers du tableau ci-dessus, et un fichier vide `COMPLETE`.

Une exécution qui échoue s'arrête, se termine en erreur et ne laisse pas de fichier `COMPLETE`. Une exécution n'écrit jamais dans un dossier précédent, et une seule exécution travaille à la fois. Une deuxième exécution lancée pendant la première refuse, et nomme le dossier `.running` qu'elle a trouvé. Supprimez ce dossier seulement si aucune sauvegarde ne tourne.

Deux réglages changent l'emplacement et la durée :

| Réglage | Par défaut | Ce qu'il fait |
| --- | --- | --- |
| `OPENLDR_BACKUP_DIR` | `backups` dans le dossier d'installation | Où vont les dossiers datés. |
| `OPENLDR_BACKUP_KEEP_DAYS` | `14` | Les dossiers plus anciens que ce nombre de jours sont supprimés après une exécution réussie. Un nombre entier, 1 ou plus. |

Avec Docker Desktop, le dossier de sauvegarde doit se trouver dans un dossier que Docker peut partager, comme votre dossier personnel. La copie du stockage le monte dans un conteneur.

### 3. Le lancer chaque nuit

Ouvrez votre crontab avec `crontab -e`, et ajoutez cette ligne. Utilisez votre propre dossier d'installation :

```text
0 2 * * * /home/you/openldr_ce/openldr-backup.sh >> /home/you/openldr_ce/backups/backup.log 2>&1
```

Il s'exécute à 02:00 chaque nuit, et ajoute la sortie de chaque exécution à `backup.log`. Vérifiez de temps en temps le journal et le fichier `COMPLETE` du dossier le plus récent.

### 4. Copier les sauvegardes hors du serveur

Une sauvegarde sur le même disque disparaît avec le disque. Copiez chaque jour le dossier `backups` sur une autre machine ou un stockage externe, avec l'outil que votre laboratoire utilise déjà. Ne copiez que les dossiers qui ont un fichier `COMPLETE`. Gardez la copie aussi privée que le serveur.

### Restaurer une sauvegarde

Restaurez sur un nouveau serveur, ou sur un serveur reconstruit, une fois l'ancien disparu. Pour tester une restauration pendant que le serveur tourne, faites plutôt un exercice, ci-dessous.

#### 1. Enregistrer le script de restauration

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

#### 2. Le lancer dans un dossier vide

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

#### 3. Vérifier

```shell
./openldr health
./openldr doctor
```

`health` doit montrer chaque partie `up`. Dans `doctor`, **Secrets key** et **Connectors** doivent réussir : la clé restaurée lit les mots de passe de connecteurs enregistrés. Connectez-vous ensuite à Studio et regardez des dossiers récents, leurs fichiers et un rapport.

#### 4. Let's Encrypt

Une installation qui utilise un certificat Let's Encrypt fonctionne avec le certificat restauré jusqu'à son expiration. Pour le renouveler sur le nouveau serveur, relancez l'installateur dans le dossier restauré, avec les mêmes `--server-name` et `--letsencrypt` que la première installation. Il émet le certificat et affiche la ligne de renouvellement à ajouter à cron.

### Tester une restauration chaque mois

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

### Autres entrepôts

Ces scripts sauvegardent l'entrepôt PostgreSQL que l'installateur met en place. Quand l'entrepôt est SQL Server ou MySQL, sauvegardez-le avec les outils propres à cette base, au même moment que le script de sauvegarde.

### Windows

Sous Windows Server, OpenLDR tourne dans Linux, comme le montre [Windows Server](/docs/windows-server). Utilisez les étapes Linux ci-dessus dans ce Linux. Les étapes ci-dessous concernent une installation faite avec `install.ps1` sur un ordinateur Windows avec Docker Desktop. Une sauvegarde contient les mêmes fichiers que ci-dessus, avec le lanceur `openldr.ps1` à la place de `openldr`. Une installation Windows n'a ni service de mise à jour automatique ni Let's Encrypt. Restaurez une sauvegarde avec le script du système sur lequel elle a été faite : chaque script refuse une sauvegarde de l'autre.

#### 1. Enregistrer le script de sauvegarde

Enregistrez ce fichier sous le nom `openldr-backup.ps1` dans le dossier d'installation, à côté de `.env` :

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

Lancez-le une fois à la main dans PowerShell, depuis le dossier d'installation :

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\openldr-backup.ps1
```

Il affiche `openldr backup OK:` avec le nouveau dossier et sa taille. Il fonctionne comme le script Linux : une seule exécution à la fois, un nouveau dossier daté à chaque exécution, `COMPLETE` écrit en dernier, et les deux mêmes réglages, définis comme variables d'environnement. Seul votre utilisateur Windows peut lire le dossier de sauvegarde. Un dossier qui donne déjà accès à quelqu'un d'autre est refusé, car les sauvegardes contiennent les clés.

#### 2. Le lancer chaque nuit

Lancez ces lignes une fois dans PowerShell, avec l'utilisateur Windows qui fait tourner Docker Desktop. Utilisez votre propre dossier d'installation :

```powershell
$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument '/c powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\openldr\openldr-backup.ps1" >> "C:\openldr\backups\backup.log" 2>&1'
$trigger = New-ScheduledTaskTrigger -Daily -At 2am
Register-ScheduledTask -TaskName 'OpenLDR backup' -Action $action -Trigger $trigger
```

Lancez d'abord le script à la main, comme à l'étape 1, pour que le dossier `backups` existe pour le journal. Docker Desktop ne tourne que lorsque son utilisateur Windows est connecté, donc la tâche ne s'exécute qu'à ce moment-là. Gardez cet utilisateur connecté, avec l'écran verrouillé. Copiez les sauvegardes hors du serveur, comme à l'étape 4 pour Linux.

#### 3. Restaurer une sauvegarde

Enregistrez ce fichier sous le nom `openldr-restore.ps1`, n'importe où hors du dossier dans lequel vous restaurez :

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

Créez un dossier vide, et lancez-y le script avec le chemin complet du dossier de sauvegarde daté :

```powershell
mkdir C:\openldr; cd C:\openldr
powershell -NoProfile -ExecutionPolicy Bypass -File C:\path\to\openldr-restore.ps1 C:\path\to\backups\2026-12-04-020000
```

Il fait les mêmes vérifications que le script Linux avant de changer quoi que ce soit, et s'arrête à la moindre erreur. Puis vérifiez-le, et cherchez ce que liste l'étape 3 de la restauration Linux :

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\openldr.ps1 health
powershell -NoProfile -ExecutionPolicy Bypass -File .\openldr.ps1 doctor
```

#### 4. Tester une restauration chaque mois

Les règles d'un exercice sont les mêmes que ci-dessus : une machine qui ne peut pas joindre les systèmes réels, et le propre projet et les propres ports de l'exercice. Dans une seule fenêtre PowerShell :

```powershell
mkdir C:\openldr-drill; cd C:\openldr-drill
$env:OPENLDR_DRILL_PROJECT = 'openldr-drill'; $env:OPENLDR_DRILL_HTTP_PORT = '8080'; $env:OPENLDR_DRILL_HTTPS_PORT = '8443'
powershell -NoProfile -ExecutionPolicy Bypass -File C:\path\to\openldr-restore.ps1 C:\path\to\backups\2026-12-04-020000
docker compose config | Select-String '^name:'
```

La dernière ligne doit afficher `name: openldr-drill`. Si elle affiche un autre nom, une erreur ou rien, ouvrez une nouvelle fenêtre PowerShell sans `COMPOSE_PROJECT_NAME` ni `COMPOSE_FILE`, et vérifiez de nouveau. Puis vérifiez `health`, `doctor` et quelques dossiers. Puis supprimez l'exercice, depuis son dossier seulement :

```powershell
docker compose -p openldr-drill -f docker-compose.yml down -v
```

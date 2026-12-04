# Sauvegardes nocturnes

Cette page met en place une sauvegarde nocturne d'un serveur OpenLDR, et montre comment la restaurer. Elle concerne une installation faite avec l'installateur sous Linux ou macOS. [Mises à niveau planifiées](/docs/upgrading) traite de la sauvegarde à faire avant une mise à niveau.

Une sauvegarde contient tout ce qu'il faut pour reconstruire le serveur :

| Fichier | Ce qu'il contient |
| --- | --- |
| `openldr.dump` | La base principale : dossiers, réglages, utilisateurs, audit. |
| `openldr_target.dump` | L'entrepôt que lisent les rapports et les requêtes. |
| `keycloak.dump` | La base de Keycloak, sur une installation qui utilise Keycloak. |
| `globals.sql` | Les rôles de la base de données et leurs mots de passe. |
| `storage.tar.gz` | Le stockage de fichiers : fichiers envoyés, sorties de rapports, fichiers des plugins. |
| `install.tar.gz` | `.env`, `config`, `data`, `docker-compose.yml` et le lanceur `openldr`. |
| `version.txt` | La version d'OpenLDR, pour qu'une restauration lance la même. |

`.env` contient `SECRETS_ENCRYPTION_KEY` et tous les mots de passe. Sans lui, un serveur restauré ne peut pas lire les mots de passe de connecteurs qu'il a enregistrés. Gardez le dossier de sauvegarde aussi privé que le serveur.

Les bases sont copiées pendant que le serveur tourne. Le stockage de fichiers s'arrête pendant les quelques secondes de sa copie : un envoi de fichier pendant ces secondes échoue. Lancez la sauvegarde à une heure calme.

## 1. Enregistrer le script

Enregistrez ce fichier sous le nom `openldr-backup.sh` dans le dossier d'installation, à côté de `.env` :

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

Puis rendez-le exécutable :

```shell
chmod +x openldr-backup.sh
```

## 2. Le lancer une fois à la main

```shell
./openldr-backup.sh
```

Il affiche `openldr backup OK:` avec le nouveau dossier et sa taille, par exemple `backups/2026-12-04-020000`. Le dossier contient les fichiers du tableau ci-dessus, et un fichier vide `COMPLETE`. Une exécution qui s'arrête en route n'a pas de fichier `COMPLETE`, et le script se termine en erreur.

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

Une sauvegarde sur le même disque disparaît avec le disque. Copiez chaque jour le dossier `backups` sur une autre machine ou un stockage externe, avec l'outil que votre laboratoire utilise déjà. Gardez cette copie aussi privée que le serveur.

## Restaurer une sauvegarde

Restaurez sur un nouveau serveur, ou dans un nouveau dossier. Utilisez le dossier daté voulu, appelé ici `BACKUP`.

### 1. Décompresser les fichiers d'installation

Créez un dossier vide, puis décompressez-y les réglages, la configuration et le lanceur :

```shell
mkdir ~/openldr_ce && cd ~/openldr_ce
tar xzf BACKUP/install.tar.gz
```

Lancez la même version que la sauvegarde :

```shell
sed -i "s/^OPENLDR_VERSION=.*/OPENLDR_VERSION=$(cat BACKUP/version.txt)/" .env
```

Sous macOS, utilisez `sed -i ''` à la place de `sed -i`.

Si le serveur d'origine tourne encore sur la même machine, changez aussi `COMPOSE_PROJECT_NAME`, `GATEWAY_HTTP_PORT` et `GATEWAY_HTTPS_PORT` dans `.env`, pour que les deux ne se gênent pas.

### 2. Restaurer les bases

Démarrez PostgreSQL seul, et attendez qu'il soit prêt :

```shell
docker compose up -d postgres
until docker compose exec -T postgres pg_isready -U openldr; do sleep 2; done
```

Restaurez les rôles, puis chaque base :

```shell
docker compose exec -T postgres psql -U openldr -d postgres < BACKUP/globals.sql
for db in openldr openldr_target keycloak; do
  [ -f BACKUP/$db.dump ] || continue
  docker compose exec -T postgres dropdb -U openldr --if-exists $db
  docker compose exec -T postgres createdb -U openldr $db
  docker compose exec -T postgres pg_restore -U openldr -d $db --exit-on-error < BACKUP/$db.dump
done
```

`role "openldr" already exists` est attendu. Les autres lignes restaurent le reste des rôles.

### 3. Restaurer le stockage de fichiers

```shell
docker compose create storage
IMAGE=$(docker inspect -f '{{.Config.Image}}' "$(docker compose ps -q postgres)")
docker run --rm --volumes-from "$(docker compose ps -aq storage)" -v "BACKUP":/backup:ro "$IMAGE" \
  tar xzf /backup/storage.tar.gz -C /var/lib/garage
```

Utilisez le chemin complet du dossier de sauvegarde dans `-v`.

### 4. Démarrer et vérifier

```shell
docker compose up -d
./openldr health
./openldr doctor
```

`health` doit montrer chaque partie `up`. Dans `doctor`, **Secrets key** et **Connectors** doivent réussir : la clé restaurée lit les mots de passe de connecteurs enregistrés. Connectez-vous ensuite à Studio et regardez des dossiers récents et un rapport.

## Tester une restauration chaque mois

Une sauvegarde jamais restaurée n'est pas prouvée. Une fois par mois, restaurez la sauvegarde la plus récente dans un nouveau dossier sur une autre machine, ou sur la même avec son propre nom de projet et ses propres ports, comme à l'étape 1 ci-dessus. Vérifiez `health`, `doctor` et quelques dossiers, puis supprimez le test avec `docker compose down -v` dans ce dossier seulement.

## Autres entrepôts

Ce script sauvegarde l'entrepôt PostgreSQL que l'installateur met en place. Quand l'entrepôt est SQL Server ou MySQL, sauvegardez-le avec les outils propres à cette base, au même moment que ce script.

## Windows

Cette page couvre Linux et macOS. Une version testée pour Windows Server n'est pas encore prête. En attendant, utilisez sous Windows les étapes de sauvegarde de [Mises à niveau planifiées](/docs/upgrading).

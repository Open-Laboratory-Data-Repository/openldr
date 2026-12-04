# Mises à niveau planifiées

<!-- operator-platform -->

Effectuez la maintenance sur l'hôte OpenLDR, dans le dossier Compose installé. Les exemples utilisent `~/Downloads/openldr_ce` sous Linux/macOS et `C:\openldr_ce` dans PowerShell. Remplacez ces chemins. Le terminal affiche déjà l'invite bleue ; saisissez seulement la commande. Les extraits de configuration indiquent le fichier à modifier ; ce ne sont pas des commandes. Ces images ne prouvent pas une opération réussie. Les données de démonstration sont facultatives.

## Mises à jour prévues par le central

Le central peut prévoir une version plus récente d'OpenLDR pour un site. L'application de bureau, son lanceur et un serveur Docker avec la mise à jour automatique activée l'appliquent d'eux-mêmes, une fois que l'administrateur du site l'a approuvée.

- **Activer la mise à jour automatique** pour un serveur Docker sous Linux : lancez l'installateur dans le dossier d'installation avec `--dir <dossier> --self-update`. Il ajoute un conteneur d'assistance, `updater`, qui a accès au socket Docker : c'est un accès root sur cet hôte. Les hôtes Windows et macOS ne sont pas encore pris en charge.
- **Ce que fait l'assistant.** Il télécharge la liste signée `IMAGES` de la version et la vérifie, télécharge chaque image par son empreinte, arrête les services de l'application, copie les bases interne et analytique (et celle de Keycloak quand son profil est actif), remplace les images et les fichiers d'installation, puis démarre la nouvelle version. Si elle ne démarre pas en 10 minutes, il remet les anciens fichiers, les anciennes images et les bases de données, et démarre l'ancienne version. Le site voit la raison dans Changements du central.
- **Où sont les copies.** L'assistant garde les dernières copies des bases dans son propre volume Docker, `updater-state`, sous `backup-<attempt>/`. L'API ne peut ni lire ni écrire ce volume.
- **Ce qu'il ne fait pas.** Il ne copie que les bases du Postgres inclus : un entrepôt SQL Server, MySQL ou autre est refusé et reste une mise à jour à la main avec ce guide. Il ne copie pas le stockage d'objets. Une version marquée « mise à jour à la main » (elle demande une nouvelle clé `.env` ou une autre étape manuelle) est refusée, et la raison s'affiche sur le site : suivez ce guide pour elle.
- **Une nouvelle version qui a démarré, puis a échoué.** L'assistant ne revient en arrière que si la nouvelle version ne démarre jamais. Si elle a démarré puis a cessé de fonctionner, rien n'est remis : suivez **Revenir à la main après une mise à jour automatique** plus bas.
- Sans mise à jour automatique, l'étape de mise à jour d'un serveur Docker affiche `Self-update is off on this server. Turn it on with install.sh --self-update, or update by hand as the upgrading guide says.` Suivez ce guide.
- Une copie lancée depuis le code source affiche `This copy runs from source code. Update it with git.` Passez sur l'étiquette de la nouvelle version, installez, puis redémarrez.

## Revenir à la main après une mise à jour automatique

Utilisez ceci quand une mise à jour a abouti, puis que la nouvelle version a cessé de fonctionner. La copie est celle prise juste avant la mise à jour : le travail enregistré depuis est perdu à la restauration. Lancez chaque étape depuis le dossier d'installation et arrêtez-vous à la première erreur : les services restent arrêtés jusqu'à la dernière étape.

1. Arrêtez l'assistant et tous les services de l'application. Retirez `keycloak` sur une installation avec la connexion locale, ici et à l'étape 8.

   ```sh
   docker compose stop updater api studio web gateway keycloak
   ```

2. Sauvegardez ce qui est là maintenant, pour ne rien perdre si vous changez d'avis. Les noms des bases sont la dernière partie de `INTERNAL_DATABASE_URL` et `TARGET_DATABASE_URL` dans `.env`, et `keycloak` avec son profil actif ; changez la liste si les vôtres diffèrent. Retirez `keycloak` avec la connexion locale. Chaque passage a son propre dossier, et une copie qui échoue l'arrête.

   ```sh
   mkdir -p recovery && R=$(mktemp -d recovery/run-XXXXXX) && (
     cp .env docker-compose*.yml "$R/" || { echo "STOP: the settings were not copied" >&2; exit 1; }
     for db in openldr openldr_target keycloak; do
       docker compose exec -T postgres pg_dump -U openldr -Fc "$db" > "$R/$db.dump" || { echo "STOP: the dump of $db failed" >&2; exit 1; }
     done
     echo "BACKED UP in $R"
   )
   ```

3. Sortez la copie d'avant la mise à jour du volume de l'assistant. Son nom est le nom de votre projet suivi de `_updater-state` ; `attempt.json` donne la tentative.

   ```sh
   P=$(grep '^COMPOSE_PROJECT_NAME=' .env | cut -d= -f2)
   docker run --rm -v "${P}_updater-state":/s -v "$PWD/$R":/out alpine sh -c 'cat /s/attempt.json; cp -a /s/backup-* /out/'
   ```

4. Vérifiez que cette copie est complète avant de rien changer. `$R/backup-<attempt>/db/` doit contenir un `.dump` pour chaque base de l'étape 2, et `old/` doit contenir `.env` et `images.json`. S'il en manque un, arrêtez-vous : n'utilisez pas cette copie. Puis listez chaque archive ; une copie qui ne se liste pas est vide ou tronquée. Une liste est une vérification de base, pas un essai de restauration complet :

   ```sh
   (
     for f in "$R"/backup-<attempt>/db/*.dump; do
       docker compose exec -T postgres pg_restore --list < "$f" > /dev/null || { echo "STOP: $f does not read" >&2; exit 1; }
     done
     echo "ALL ARCHIVES READ"
   )
   ```

5. Remettez les anciens réglages. Copiez `old/.env` sur `.env`. Copiez chaque autre fichier de `old/` à sa place selon le tableau ci-dessous, sauf `images.json` et `absent.json`. Puis supprimez le fichier installé de chaque nom listé dans `old/absent.json`.

   | Fichier dans `old/` | Va dans |
   | --- | --- |
   | `docker-compose.yml`, `docker-compose.updater.yml`, `renew-cert.sh` | le dossier d'installation |
   | `garage.toml`, `init-target-db.sql`, `init-keycloak-db.sql` | `config/` |
   | `openldr-realm.json` | `config/keycloak/` |

6. Réétiquetez les images exactes d'avant. `old/images.json` donne un identifiant d'image par service. Utilisez le registre du `.env` remis (`OPENLDR_REGISTRY`), ou `ghcr.io/open-laboratory-data-repository` s'il n'en a pas :

   ```sh
   docker tag <id> <registre>/openldr-<service>:<ancienne version>
   ```

7. Restaurez chaque base dans une base vide, et arrêtez-vous à la première erreur :

   ```sh
   docker compose exec -T postgres dropdb -U openldr --if-exists --force <nom>
   docker compose exec -T postgres createdb -U openldr <nom>
   docker compose exec -T postgres pg_restore -U openldr --exit-on-error -d <nom> < $R/backup-<attempt>/db/<nom>.dump
   ```

8. Démarrez l'ancienne version sans téléchargement, puis l'assistant :

   ```sh
   docker compose up -d --pull never api studio web gateway keycloak
   docker compose up -d --pull never updater
   ```

## Préparer la version

Planifiez une interruption. Conservez projet, fichier environnement et surcharges Compose. Ne changez pas les versions des moteurs de base. Lisez les notes de version.

### 1. Relever images et services actuels

Conservez les identifiants et versions hors du déploiement. Les commandes suivantes utilisent ce dossier.

```sh
{{operator:upgrade-folder}}
```

![Relever images et services actuels.](guide:operator-upgrade-folder)

### 2. Sauvegarder configuration et clés

Remplacez BEFORE_UPGRADE. Limitez les accès. Incluez surcharges, clés de chiffrement et signature, certificats et fichiers locaux. Cela ne sauvegarde pas les volumes de base ou de fichiers. Gardez ce guide hors de Studio.

```sh
{{operator:upgrade-private-copy}}
```

![Sauvegarder configuration et clés.](guide:operator-upgrade-private-copy)

## Arrêter les écritures

Suspendez émetteurs, synchronisation et écritures planifiées. Bloquez le trafic. Arrêtez les travaux CLI et toutes les API, y compris sur les autres hôtes.

### 1. Laisser finir les travaux actifs

Ajoutez sous services.api aux anciennes installations. Prévoyez le travail le plus long. Le délai explicite suivant prend priorité.

```text
{{operator:upgrade-grace}}
```

![Laisser finir les travaux actifs.](guide:operator-upgrade-grace)

### 2. Arrêter et contrôler la fermeture API

300 secondes est un exemple. Un délai dépassé, arrêt forcé ou code 137 ne prouve pas la fin des travaux. Examinez les effets interrompus.

```sh
{{operator:upgrade-stop}}
```

![Arrêter et contrôler la fermeture API.](guide:operator-upgrade-stop)

### 3. Arrêter les écritures identité et fichiers

Utilisez les vrais noms. Une ancienne installation peut nommer le stockage minio. Gardez PostgreSQL actif pour les sauvegardes logiques. Arrêtez aussi les autres écrivains.

```sh
{{operator:upgrade-stores-stop}}
```

![Arrêter les écritures identité et fichiers.](guide:operator-upgrade-stores-stop)

## Sauvegarder et prouver la restauration

Sauvegardez bases, rôles et tous les fichiers ou volumes arrêtés durant le même arrêt des écritures. Ne lancez jamais docker compose down -v. Ne copiez pas un volume PostgreSQL actif comme sauvegarde logique.

### 1. Créer chaque sauvegarde PostgreSQL

Remplacez DB_NAME et DB_USER. Répétez pour bases interne, analytique et Keycloak. Pour SQL Server/MySQL, appliquez aussi leur procédure native testée.

```sh
{{operator:upgrade-dump}}
```

![Créer chaque sauvegarde PostgreSQL.](guide:operator-upgrade-dump)

### 2. Copier chaque sauvegarde hors des volumes

La destination privée doit exister. Contrôlez chaque code de sortie. La copie évite la redirection binaire PowerShell.

```sh
{{operator:upgrade-dump-copy}}
```

![Copier chaque sauvegarde hors des volumes.](guide:operator-upgrade-dump-copy)

### 3. Sauvegarder aussi les rôles

Remplacez DB_USER. Protégez globals.sql, qui peut contenir des identifiants. Sauvegardez chaque bucket ou volume arrêté avec la procédure testée.

```sh
{{operator:upgrade-roles}}
```

![Sauvegarder aussi les rôles.](guide:operator-upgrade-roles)

### 4. Restaurer dans une destination isolée

Utilisez une base vide isolée, jamais la production. Restaurez les rôles et résolvez les conflits initiaux. Copiez la sauvegarde sur cet hôte. Une liste seule ne prouve rien. Restaurez les fichiers, comparez sommes et données, déchiffrez des secrets avec les clés conservées et vérifiez les liens vers les fichiers avant migration.

```sh
{{operator:upgrade-restore}}
```

![Restaurer dans une destination isolée.](guide:operator-upgrade-restore)

## Préparer les anciennes installations MinIO

Ignorez si Garage est déjà utilisé. Avant migration, récupérez Compose et configuration de la version cible et réintégrez le service sauvegardé. Gardez image exacte, volume et anciens identifiants.

### 1. Conserver le service source ancien

Remplacez tous les marqueurs par la configuration sauvegardée. Reprenez le vrai volume si différent de miniodata. Les anciens identifiants explicites restent valides après changement S3. Ne tirez pas une image latest supposée.

```text
{{operator:upgrade-minio-config}}
```

![Conserver le service source ancien.](guide:operator-upgrade-minio-config)

### 2. Générer les nouvelles valeurs Garage

Préfixez les 24 caractères hexadécimaux par GK. Générez séparément 64 caractères pour secret S3, secret RPC et jeton admin. Gardez-les privés.

```sh
{{operator:upgrade-garage-key}}
```

![Générer les nouvelles valeurs Garage.](guide:operator-upgrade-garage-key)

### 3. Écrire les nouveaux paramètres de stockage

Remplacez tous les marqueurs. Incluez config/garage.toml et les fichiers Compose cibles. Compose refuse les secrets Garage absents. Ne démarrez pas encore l’API.

```text
{{operator:upgrade-garage-config}}
```

![Écrire les nouveaux paramètres de stockage.](guide:operator-upgrade-garage-config)

## Migrer avec l’image API choisie

Gardez les bases disponibles et tous les anciens écrivains arrêtés. Préservez les versions des moteurs et du stockage.

### 1. Fixer la version applicative choisie

Utilisez la version concrète choisie dans les notes, pas le marqueur. Ne changez ni émetteur ni clé de chiffrement.

```text
{{operator:upgrade-version}}
```

![Fixer la version applicative choisie.](guide:operator-upgrade-version)

### 2. Télécharger seulement les images applicatives

Utilisez toutes les surcharges existantes. Conservez les anciennes images pour récupération. Cela ne met pas à niveau PostgreSQL ou Garage.

```sh
{{operator:upgrade-pull}}
```

![Télécharger seulement les images applicatives.](guide:operator-upgrade-pull)

### 3. Exécuter les migrations une fois

Exigez code 0 et migrations interne et cible réussies. Cela ne lance ni dépendances ni serveur API. En cas d’échec, arrêtez. Des changements peuvent déjà être validés. Ne lancez pas d’anciens binaires sur un schéma modifié. Restaurez ensemble bases, fichiers, clés et images si nécessaire.

```sh
{{operator:upgrade-migrate}}
```

![Exécuter les migrations une fois.](guide:operator-upgrade-migrate)

## Copier les anciens fichiers avant les écritures

Seulement pour MinIO vers Garage. Gardez l’API arrêtée. Les bases doivent rester disponibles pour le CLI de maintenance.

### 1. Démarrer les stockages source et cible

Utilisez les vrais noms de la configuration fusionnée. N’ajoutez pas api à cette commande.

```sh
{{operator:upgrade-stores}}
```

![Démarrer les stockages source et cible.](guide:operator-upgrade-stores)

### 2. Copier et vérifier les objets

Remplacez OLD_KEY, OLD_SECRET et SOURCE_BUCKET. Ces secrets apparaissent dans arguments et historique. MinIO reste inchangé. Répétez après échec. Les objets de même taille sont ignorés ; taille égale ne prouve pas contenu égal. Exigez vérification réussie, comparez des sommes et ouvrez des fichiers. Conservez l’ancien volume. Sa suppression ultérieure est facultative.

```sh
{{operator:upgrade-storage-copy}}
```

![Copier et vérifier les objets.](guide:operator-upgrade-storage-copy)

## Installations qui utilisent Keycloak

Faites-le avant de démarrer le nouveau fichier compose. Si le service `keycloak` du `docker-compose.yml` vers lequel vous passez a une ligne `profiles`, ajoutez cette ligne au fichier `.env` de l'installation :

```sh
COMPOSE_PROFILES=keycloak
```

Sans elle, Keycloak ne démarre pas et personne ne peut se connecter. Si `.env` a déjà une ligne `COMPOSE_PROFILES`, ajoutez-y `keycloak` après une virgule. Relancer l'installateur en une ligne ajoute la ligne pour vous. Une installation en connexion locale n'a rien à faire ici.

## Installations antérieures à Paramètres > Réseau

À partir de 0.1.14, le fichier compose ajoute un dossier `config/trust` pour les certificats auxquels cet OpenLDR fait confiance, et un service `trust-init` qui le prépare. Ce service s'exécute une fois avant l'API puis s'arrête. Un `trust-init` arrêté est normal.

Vous n'avez rien à faire avant de démarrer le nouveau fichier compose. Un ancien `.env` désigne encore l'ancien fichier de certificat, et l'API continue de le lire. Paramètres > Réseau affiche alors les certificats de confiance sans vous laisser les modifier.

Pour les gérer sur cette page, relancez l'installateur dans le dossier d'installation. [Variables d'environnement](/docs/environment) indique ce qu'il déplace et ce qu'il laisse.

## Requêtes enregistrées issues de packs de contenu installés avant

Depuis cette version, une requête enregistrée peut être gardée comme jeu de données, mais pas une requête qu’un pack de contenu a ajoutée. La mise à niveau retrouve chaque requête de pack dans le journal d’audit, qui enregistre chaque installation de pack. Si le journal d’audit a été vidé avant la mise à niveau (Paramètres, Zone de danger), la requête d’un pack ne se distingue pas d’une requête écrite par une personne, et la page Query propose **Enregistrer comme jeu de données** pour elle. Laissez cette requête telle quelle, ou enregistrez-en une copie sous un autre nom et utilisez la copie.

## Vérifier avant de reprendre le trafic

Démarrez la nouvelle API seulement après migration et copie réussies. Si le trafic avait repris, réconciliez livraisons et effets externes avant une restauration ancienne.

### 1. Démarrer les services choisis et contrôler l’état

Gardez versions et surcharges. Consultez journaux et données représentatives avant de rouvrir le trafic.

```sh
{{operator:upgrade-start}}
```

![Démarrer les services choisis et contrôler l’état.](guide:operator-upgrade-start)

### 2. Vérifier santé et travaux en attente

HTTP 202 signifie accepté, pas terminé. Examinez reçus webhook et exécutions liées. Réessayez une demande interrompue avec sa clé Idempotency-Key et entrée d’origine. La santé seule ne prouve ni restauration ni effets externes.

```sh
{{operator:upgrade-health}}
```

![Vérifier santé et travaux en attente.](guide:operator-upgrade-health)

### 3. Remplacer le script openldr

Lancez ceci une fois les images passées à la nouvelle version. Cela réécrit seulement le script `openldr` de ce dossier, et `openldr.ps1` là où l'installateur en écrit un. Rien d'autre ne change. Sans cela, l'ancien script n'envoie aucune connexion, et chaque commande qui passe par l'application répond `Sign in first: openldr login, or set OPENLDR_KEY.` Connectez-vous ensuite avec `./openldr login`, ou définissez `OPENLDR_KEY`. Sous Windows, `.\openldr.ps1` se connecte uniquement avec une clé, donc définissez `OPENLDR_KEY`. Voir [Connexion du CLI et clés d'accès](/docs/cli-access). Aucune des deux formes n'a été lancée sur une vraie installation. La forme PowerShell n'a pas été lancée sous Windows.

```sh
{{operator:upgrade-wrapper}}
```

![Remplacer le script openldr.](guide:operator-upgrade-wrapper)

### 4. Reconstruire les anciennes projections seulement si nécessaire

Pour versions antérieures au statut de résultat, index patient ou doublons, cela remplit les nouveaux champs. Cette reconstruction exige --force. Elle passe par l'application en marche, donc connectez-vous d'abord avec un compte qui a la permission `settings.danger_zone`. Ignorez si inutile. Gardez sauvegarde vérifiée et anciennes images selon votre politique.

```sh
{{operator:upgrade-reproject}}
```

![Reconstruire les anciennes projections seulement si nécessaire.](guide:operator-upgrade-reproject)

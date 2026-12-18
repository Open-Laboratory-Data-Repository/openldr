# Interface en ligne de commande (CLI)

<!-- operator-platform -->

Effectuez la maintenance sur l'hôte OpenLDR, dans le dossier Compose installé. Les exemples utilisent `~/Downloads/openldr_ce` sous Linux/macOS et `C:\openldr_ce` dans PowerShell. Remplacez ces chemins. Le terminal affiche déjà l'invite bleue ; saisissez seulement la commande. Les illustrations de fichiers montrent le texte à modifier dans le fichier indiqué. Ces images ne prouvent pas une opération réussie. Les données de démonstration sont facultatives.

## Utiliser le lanceur installé

Exécutez sur l’hôte OpenLDR. Un navigateur via Tailscale n’est pas un terminal sur cet hôte. Utilisez votre accès distant ou SSH configuré.

### 1. Trouver le vrai dossier installé

Remplacez le chemin. Vérifiez docker-compose.yml, data et openldr ou openldr.ps1. Ne supposez pas un exécutable global.

```sh
{{operator:cli-find}}
```

![Trouver le vrai dossier installé.](guide:operator-cli-find)

### 2. Lire l’aide du lanceur

L’aide liste les commandes sans modifier les données. Le lanceur exécute dans le conteneur api ; ce service et Docker doivent être disponibles.

```sh
{{operator:cli-help}}
```

![Lire l’aide du lanceur.](guide:operator-cli-help)

### 3. Lire les options de la commande choisie

Utilisez --help à chaque niveau. Les lectures proposent souvent --json. Les exemples de modification ci-dessous sont des alternatives, pas un script successif. La plupart des commandes passent par le serveur en marche, donc connectez-vous d'abord avec ./openldr login ou une clé d'accès. Sous Windows, .\openldr.ps1 se connecte uniquement avec une clé d'accès, donc définissez OPENLDR_KEY. Cela n'a pas été lancé sous Windows. Voir [Connexion du CLI et clés d'accès](/docs/cli-access).

```sh
{{operator:cli-group-help}}
```

![Lire les options de la commande choisie.](guide:operator-cli-group-help)

## Fournir un fichier au CLI installé

Les fichiers du conteneur api doivent utiliser le dossier partagé data. Entrées et sorties restent sous data/. Un chemin hôte externe n’est pas le même chemin dans le conteneur.

### 1. Copier votre fichier approuvé dans data

Remplacez chemin et nom. Le compte doit pouvoir écrire dans ce dossier. Une installation sous sudo peut appartenir à root ; utilisez le bon propriétaire ou corrigez-le délibérément, pas avec des droits globaux.

```sh
{{operator:cli-file}}
```

![Copier votre fichier approuvé dans data.](guide:operator-cli-file)

### 2. Valider sans importer

La validation lit sans importer. Corrigez les erreurs avant de poursuivre. Ne partagez pas d’identifiants patients réels dans les captures.

```sh
{{operator:cli-validate}}
```

![Valider sans importer.](guide:operator-cli-validate)

### 3. Importer seulement si l’écriture est voulue

Cela écrit dans la base configurée. Lisez le résultat et les commandes pipeline dans Charger et envoyer. Utilisez aussi data/ pour --out, même sous root, sinon les fichiers peuvent disparaître avec le conteneur.

```sh
{{operator:cli-import}}
```

![Importer seulement si l’écriture est voulue.](guide:operator-cli-import)

## Utiliser le lanceur de développement

Utilisez un dépôt source avec dépendances et .env configurés. Ce n’est pas le dossier Compose installé. Consultez Développement.

### 1. Lancer l’aide depuis la racine du dépôt

La racine contient package.json, pnpm-workspace.yaml, apps et packages. Les commandes de récupération comme db migrate et health utilisent les services de .env. Toutes les autres commandes vont à l'API à l'adresse OPENLDR_URL, par défaut http://127.0.0.1:3000, donc démarrez d'abord l'API. Avec AUTH_DEV_BYPASS=true, l'API connecte ces commandes pour vous.

```sh
{{operator:cli-dev-help}}
```

![Lancer l’aide depuis la racine du dépôt.](guide:operator-cli-dev-help)

### 2. Utiliser un chemin de fichier hôte

Remplacez par votre chemin hôte réel. Le développement n’est pas limité au partage data installé. Le chargement d’exemples reste facultatif.

```sh
{{operator:cli-dev-validate}}
```

![Utiliser un chemin de fichier hôte.](guide:operator-cli-dev-validate)

## Corriger une erreur de la CLI installée

Ces cas ont été reproduits sous Linux avec le lanceur installé et la véritable CLI dans une installation isolée. Windows et macOS n'ont pas été testés nativement. Commencez dans votre dossier d'installation et identifiez l'erreur.

| Erreur | Correction vérifiée pendant l'essai |
| --- | --- |
| `./openldr: not found` ou `no configuration file provided: not found` | Revenez dans le véritable dossier d'installation, puis exécutez `./openldr --help`. Vérifiez la présence du lanceur et du fichier Compose. |
| `failed to connect to the docker API` avec une adresse `DOCKER_HOST` incorrecte | Exécutez `docker info`. Si cette valeur forcée est incorrecte, retirez-la avec `unset DOCKER_HOST`, puis réessayez `docker info` et l'aide CLI. Sous PowerShell : `$env:DOCKER_HOST = $null`. Cela ne démarre pas Docker. |
| `service "api" is not running` | Vérifiez `docker compose ps -a api`, exécutez `docker compose up -d api`, puis réessayez l'aide. L'essai prouve la reprise du lanceur, pas le démarrage HTTP complet de l'application. |
| `ingest failed: ENOENT`, ou `Cannot find <file>.` depuis que les commandes passent par l'application, avec un fichier à côté du lanceur | Déplacez le fichier dans le dossier `data` de l'installation. Exécutez `./openldr fhir validate data/my-file.json`, puis importez ce chemin si vous le souhaitez. La CLI de développement lit les chemins locaux ordinaires. |
| `workflows` | Voir `workflows --help` pour les options opérateur. |
| `connectors` | Voir `connectors --help` pour les options opérateur. |
| `import` | Voir `import --help` pour les options opérateur. |
| `doctor` | Voir `doctor --help` pour les options opérateur. |
| `auth` | Voir `auth --help` pour les options opérateur. |
| `roles` | Voir `roles --help` pour les options opérateur. |
| `data-exposure` | Voir `data-exposure --help` pour les options opérateur. |
| `layouts` | Voir `layouts --help` pour les options opérateur. |
| `report-design` | Voir `report-design --help` pour les options opérateur. |
| `report-def` | Voir `report-def --help` pour les options opérateur. |
| `export` | Voir `export --help` pour les options opérateur. |


## Groupes de commandes

| Groupe | Ce qu'il fait |
| --- | --- |
| `health` | Indique l'état des services (authentification, stockage, événements, stockage cible). |
| `db` | Applique les migrations (`migrate`), réinitialise (`reset`) et remplit (`seed`) la base de données ; reconstruit le modèle de lecture de l'entrepôt (`reproject`). |
| `patients` | Liste (`list`) et affiche (`show`) les patients (masqués sauf avec `--identifiers`, ce qui est audité) ; `identifier-systems list` et `set` pour les libellés. |
| `settings` | `flags list` / `flags set` pour les fonctionnalités, `danger <action>`, `sync show` / `sync set` (configuration de la synchronisation laboratoire⇄central), et `lab show` / `lab set` pour l'identité du laboratoire, avec son pays (`--country`). `update-check on` ou `off` active ou coupe la vérification automatique des mises à jour de cette installation. |
| `terminology` | Importe et interroge des CodeSystems, ValueSets, ConceptMaps et ontologies. `mapping add` relie un terme à un code d'un autre système. `term add`, `term set` et `term import` ajoutent, modifient et importent des termes. `valueset import` charge un value set FHIR que la page Terminologie liste. |
| `fhir` | Valide des ressources FHIR R4. |
| `dashboards` | `list` liste les tableaux de bord que vous pouvez voir avec leurs ids, `export` en écrit un dans un fichier JSON, `import` en ajoute un depuis un fichier, et `share` affiche ou choisit les rôles qui peuvent voir un tableau de bord et ses données. |
| `forms` | Liste les définitions de formulaires ; extrait les réponses d'une QuestionnaireResponse ; choisit les rôles qui peuvent ouvrir et soumettre un formulaire ; soumet une saisie ; importe, publie, archive, copie, supprime et exporte un formulaire. |
| `ingest` | Ingère un fichier par le pipeline (en option via un plugin). |
| `facilities` | Ajoute ou modifie un établissement : `add`, `set`. Importe un registre national d'établissements : `suggest-map`, `suggest-values`, `import` (correspondance des colonnes et des valeurs, voir **Établissements** dans la documentation du studio). |
| `test-catalog` | Le catalogue national des examens : `list` liste les examens, `import` importe une liste depuis un fichier CSV ou Excel, `export` l'exporte en CSV, `enable` ou `disable` active ou désactive un examen dans ce laboratoire, et `retire` ou `restore` retire ou rétablit un examen là où cette installation possède le catalogue, `set` règle le code du test (`--test-code`), les délais, la vérification et les codages supplémentaires (`--codings`) d'un examen, `params` lit ou remplace ses paramètres de résultat, `loinc-hints` lit les suggestions d'un code LOINC, et `result-fields` relie, ajoute ou crée depuis LOINC des champs de résultat. `add` ajoute un examen, et `lab` règle le nom local et les échantillons de ce laboratoire pour un examen. |
| `lab` | `requisitions rebuild --force` reconstruit l'index qui trouve une demande par son numéro de demande. Exige **Zone de danger**. |
| `query` | Requêtes personnalisées : `export` les exporte dans un fichier JSON, `import` les importe depuis un fichier (`--force` remplace les noms existants et exige **Gérer les requêtes enregistrées** ; sans cette permission, un import ajoute les nouvelles requêtes sans groupe). `dataset "<nom de la requête>" --name <nom>` enregistre une requête comme table d’entrepôt `dataset.q_<nom>`, comme Enregistrer comme jeu de données sur la page Query. `run "<nom de la requête>"` exécute une requête enregistrée et affiche ses lignes. |
| `pipeline` | Examine les lots d'ingestion : `status`, `retry`, `logs`. |
| `queue` | Examine la file d'événements. |
| `provenance` | Outils d'audit de provenance. |
| `plugin` | Gère les plugins d'ingestion WASM : `install`, `list`, `test`, `run`, `remove`, `call`. |
| `report` | `list` et `run` pour les rapports analytiques ; `glass-export`. |
| `audit` | Lit le journal d'audit, en ajout seul. |
| `user` | Gère les utilisateurs : `list`, `show`, `create`, `set-role`, `activate`, `deactivate`. Les changements de statut mettent aussi à jour les comptes liés chez le fournisseur. `export` est une commande de jeu de données de premier niveau. |
| `users` | Liste les utilisateurs ; affiche ou règle la limite de données d'un utilisateur (`scope`). |
| `market` | Artefacts de la marketplace : `verify`, `install`, `update`, `list`, `rollback`, `enable`, `disable`, `remove`. `registry list`, `registry add` et `registry set` gèrent les registres d'où viennent les paquets. |
| `artifact` | Création d'artefacts : `keygen`, `new`, `build`, `pack`, `sign`, `test`, `publish`. |
| `sync` | Synchronisation distribuée (laboratoire⇄central) : `status`, `now`, et côté central `enroll`, `list`, `rotate`, `revoke`. |
| `errors` | Liste le catalogue des codes d'erreur. |
| `update` | `check` vérifie si une version plus récente d'OpenLDR a été publiée (code de sortie 0 = à jour, 1 = une mise à jour est disponible, 2 = la vérification a échoué). |
| `storage` | `copy` copie les objets d'un autre compartiment S3 dans le stockage de cette installation. |
| `target-store` | Teste la connexion à l'entrepôt cible. |

Les commandes CLI qui modifient des données (`sync enroll/rotate/revoke`, `user create/set-role/activate/deactivate`, `settings … set`, `settings danger …`, `db reset`, `db reproject`, `terminology import/create`, `query import`) enregistrent un événement d'audit. Une commande qui passe par l'application enregistre le compte connecté, et `--actor` y est refusé. Une commande de récupération, comme `db reset`, enregistre le type d'acteur **`cli`** avec le nom de l'opérateur sur cette machine, ou l'option globale `--actor <name>`. Sur une installation Docker, ce nom est cherché dans le conteneur, donc c'est souvent `node` ou `cli`. Ces événements apparaissent sur la page Audit, à côté des actions faites dans l'interface. [Connexion du CLI et clés d'accès](/docs/cli-access) donne la sorte de chaque commande.

## Tâches courantes

Mettre une base de données à jour après avoir récupéré de nouvelles migrations (non destructif, garde les données) :

### 1. Appliquer les migrations en attente

```
{{operator:cli-fr-1}}
```

![Appliquer les migrations en attente.](guide:operator-cli-fr-1)

Réinitialiser et remplir une base de développement (`db reset` **supprime et recrée** le schéma) :

### 2. Réinitialiser seulement une base jetable voulue

```
{{operator:cli-fr-2}}
```

![Réinitialiser seulement une base jetable voulue.](guide:operator-cli-fr-2)

`db seed` refuse de s'exécuter quand des migrations sont en attente, et nomme ce qui manque. Lancez d'abord `db migrate`.

Reconstruire le modèle de lecture de l'entrepôt à partir du magasin FHIR canonique (`db reproject` **réécrit chaque ligne projetée**, donc la commande refuse de s'exécuter sans `--force`) :

### 3. Reconstruire l’entrepôt seulement si requis

```
{{operator:cli-fr-3}}
```

![Reconstruire l’entrepôt seulement si requis.](guide:operator-cli-fr-3)

Elle affiche deux comptes distincts : les ressources canoniques réécrites, et les arrivées enregistrées dans le registre d'ingestion (une par version d'une ressource clinique). Ce sont des unités différentes, pas le même nombre. Comme `db seed`, elle refuse de s'exécuter quand des migrations sont en attente, au lieu d'aller jusqu'au bout sur un schéma en retard. Utilisez-la pour compléter les données après une mise à niveau qui ajoute une table à l'entrepôt.

L'ancienne commande `terminology reproject` a été supprimée. Elle lançait la même reconstruction complète. Utilisez `db reproject --force` à la place.

Installer et lancer un plugin d'ingestion, puis ingérer un fichier avec :

### 4. Installer un convertisseur approuvé et importer

```
{{operator:cli-fr-4}}
```

![Installer un convertisseur approuvé et importer.](guide:operator-cli-fr-4)

Créer un utilisateur local et lui attribuer des rôles :

### 5. Choisir l’opération utilisateur voulue

```
{{operator:cli-fr-5}}
```

![Choisir l’opération utilisateur voulue.](guide:operator-cli-fr-5)

Basculer un indicateur de fonctionnalité :

### 6. Lire ou modifier un indicateur choisi

```
{{operator:cli-fr-6}}
```

![Lire ou modifier un indicateur choisi.](guide:operator-cli-fr-6)

Lancer un rapport :

### 7. Exécuter un rapport ou exporter dans le partage

```
{{operator:cli-fr-7}}
```

![Exécuter un rapport ou exporter dans le partage.](guide:operator-cli-fr-7)

Pour un rapport avec un filtre Date range, fournissez les deux dates avec `--param from=2026-01-01 --param to=2026-11-12`. Le service de rapports associe ces valeurs à la plage de dates déclarée par la requête enregistrée. Choisissez les dates de votre rapport.

`--lang` imprime les traductions enregistrées dans la conception du rapport, y compris les dates. Les rapports intégrés sont fournis avec le français et le portugais, donc cela fonctionne pour eux sans configuration. Un texte sans traduction dans cette langue s'imprime tel qu'il a été écrit, et les données ne sont jamais traduites.

Inscrire un laboratoire sur le serveur central, puis y connecter un laboratoire :

### 8. Configurer le partenaire de synchronisation

```
{{operator:cli-fr-8}}
```

![Configurer le partenaire de synchronisation.](guide:operator-cli-fr-8)

> La synchronisation distribuée relie des laboratoires à un serveur central : les données opérationnelles remontent vers un miroir en lecture seule, la configuration de référence et la terminologie descendent. L'inscription crée un client Keycloak par laboratoire. Elle exige que le compte de service d'administration du realm central ait `manage-clients`/`view-clients`.

> Tout ce qui se trouve sous `settings danger` est destructif (réinitialiser les tableaux de bord, effacer l'audit, réinitialisation d'usine). Ces commandes exigent `--force` et reprennent la zone dangereuse du Studio.

## Activer ou désactiver un flux de travail

`openldr workflows enable <id-du-flux>` et `openldr workflows disable <id-du-flux>` font ce que font **Enable** et **Disable** dans la liste des flux de travail du Studio. Seul cela change : les étapes, le nom et la description du flux restent tels quels. L'activation est refusée quand un autre flux activé utilise le même chemin de webhook, et le message nomme ce flux. Un webhook et une planification suivent le changement tout de suite. Redémarrez le serveur pour que les écouteurs, l'ingestion et les déclencheurs d'événements suivent. Lancée en local, la CLI enregistre l'acteur `cli`. Connectée, elle enregistre votre compte.

```
openldr workflows disable wf_example
openldr workflows enable wf_example
```

## Gérer les flux de travail

Ces commandes font ce que font les actions de la page Workflows, par le même code, et chaque changement est audité comme dans le Studio.

```text
Usage: openldr workflows list [options]
Usage: openldr workflows export [options] <workflowId>
Usage: openldr workflows import [options] <file>
Usage: openldr workflows copy [options] <workflowId>
Usage: openldr workflows delete [options] <workflowId>
Usage: openldr workflows reset [options] <workflowId>
Usage: openldr workflows run [options] <workflowId>
Usage: openldr workflows runs list [options] <workflowId>
Usage: openldr workflows runs show [options] <runId>
Usage: openldr workflows set-secret [options] <workflowId> <secretFile>
```

```
openldr workflows list
openldr workflows export wf_example --out example.workflow.json
openldr workflows import example.workflow.json
openldr workflows copy wf_example
openldr workflows delete wf_example --force
openldr workflows reset wf-ingest --force
openldr workflows run wf_example --input input.json
openldr workflows runs list wf_example --limit 25
openldr workflows runs show RUN_ID
openldr workflows set-secret wf-ingest secret.txt --force
```

- `workflows list` liste chaque flux avec son id, s'il est activé, et `system` pour un flux livré. Les secrets sont cachés. Demande `workflows.view`.
- `workflows export <id> --out <fichier>` écrit le flux dans un fichier `.workflow.json`, comme **Export**. Chaque secret est laissé de côté, et la commande nomme les champs retirés. Demande `workflows.view`.
- `workflows import <fichier>` ajoute un flux depuis un tel fichier, comme **Import**. Un secret écrit dans le fichier est enregistré scellé. Un secret scellé venu d'un autre flux est retiré, car il ne marche que là ; le flux est alors importé désactivé, et la commande nomme ce qui a été retiré. Un webhook sans secret refuse toute requête jusqu'à ce que vous en définissiez un. Demande `workflows.edit`.
- `workflows copy <id>` fait une copie, comme **Duplicate**. La copie démarre désactivée, avec un nouveau secret de webhook. Changez son chemin de webhook, puis lancez `workflows enable`. Demande `workflows.edit`.
- `workflows delete <id>` supprime un flux avec ses secrets et ses planifications. Sans `--force`, rien ne change. Un flux livré est refusé ; réinitialisez-le plutôt. Demande `workflows.edit`.
- `workflows reset <id>` remet un flux livré à son état par défaut, comme **Reset to default**. Sans `--force`, rien ne change. Il garde le secret du webhook quand il y en a un. Sinon il affiche un avertissement : un nouveau secret est en vigueur, définissez-en un que vous pouvez donner aux expéditeurs. Demande `workflows.edit`.
- `workflows run <id>` lance un flux enregistré tout de suite, comme **Run**, avec les mêmes limites. `--input <fichier>` passe un fichier JSON comme entrée du déclencheur. Ses étapes font ce qu'elles font toujours : une étape qui enregistre des données ou appelle un autre système le fait. Il affiche l'id de l'exécution et sort avec 1 quand l'exécution a échoué. Demande `workflows.run`.
- `workflows runs list <id>` liste les exécutions d'un flux, la plus récente d'abord, 1 à 100 à la fois avec `--limit` et `--offset`. `workflows runs show <id d'exécution>` affiche une exécution avec le résultat de chaque étape. Les deux demandent `workflows.view`.
- `workflows set-secret <id> <fichier>` donne au déclencheur webhook un nouveau secret, lu dans le fichier. Un saut de ligne final est ignoré. Un expéditeur qui utilise encore l'ancien secret est refusé dès la requête suivante, d'où `--force`. Quand un flux a plus d'un déclencheur webhook, nommez-le avec `--node`. Le secret n'est jamais affiché ni écrit dans le journal d'audit. Demande `workflows.edit`.

Après import, copie, suppression et réinitialisation, les webhooks et les planifications suivent tout de suite. Redémarrez le serveur pour que les écouteurs, l'ingestion et les déclencheurs d'événements suivent. `--json` affiche le résultat en JSON.

## Gérer la bibliothèque de rapports

Ces commandes font ce que font la page Rapports et le Report Designer, par le même code. Chaque changement est audité comme dans le Studio.

```text
Usage: openldr report-def add [options]
Usage: openldr report-def set-status [options] <id> <status>
Usage: openldr report-def categories list [options]
Usage: openldr report-def categories add [options] <categoryId> <label>
Usage: openldr report-def categories remove [options] <categoryId>
Usage: openldr report-design copy [options] <id>
```

```
openldr report-design copy DESIGN_ID --name "Monthly TB summary"
openldr report-def categories list
openldr report-def categories add tb "TB programme"
openldr report-def add --name "Monthly TB summary" --design DESIGN_ID --query QUERY_ID --category tb
openldr report-def set-status REPORT_ID draft
openldr report-def categories remove tb --force
```

- `report-def add` ajoute un rapport à la bibliothèque, comme **New report**. `--design`, `--query` et `--category` doivent nommer une conception, une requête enregistrée et une catégorie de cette installation, sinon rien n'est enregistré. Le rapport est publié tout de suite, comme dans le Studio. Ajoutez `--draft` pour le garder en brouillon. `--description` fixe le texte affiché sur la page Rapports. Demande `reports.edit_templates`.
- `report-def set-status <id> draft|published` dépublie ou publie un rapport de la bibliothèque. Seul son statut change, donc une modification enregistrée au même moment par quelqu'un d'autre est gardée. Demande `reports.edit_templates`.
- `report-def categories list` liste les catégories qui regroupent les rapports sur la page Rapports. Demande `reports.view`.
- `report-def categories add <id> <libellé>` ajoute une catégorie en fin de liste. Un id déjà pris est refusé. Demande `reports.edit_templates`.
- `report-def categories remove <id>` retire une catégorie. Sans `--force`, rien ne change. C'est refusé tant qu'un rapport utilise la catégorie, et le message nomme ces rapports. Changez d'abord leur catégorie dans le Studio, ou supprimez-les. Demande `reports.edit_templates`.
- `report-design copy <id>` copie une conception sous un nouvel id, comme **Duplicate**. La copie est un brouillon nommé « Copy of » suivi du nom d'origine, ou le nom donné avec `--name`. Elle passe les mêmes contrôles qu'une conception enregistrée dans le Studio. Demande `reports.edit_templates`.

`--json` affiche le résultat en JSON.

## Planifications de rapports

`openldr report schedules` fait ce que fait le volet Planifications de la page Rapports. `add` et `change` vérifient l'heure et le fuseau comme Studio. `add`, `change`, `remove` et `run` écrivent chacune une entrée d'audit ; `list` ne fait que lire. En local, la CLI enregistre l'acteur `cli`. Connectée, elle enregistre votre compte.

| Commande | Ce qu'elle fait |
| --- | --- |
| `list [--report <id>]` | Liste les planifications, avec l'heure, le fuseau et la prochaine exécution dans ce fuseau. |
| `add <report-id> --frequency <f> --format <fmt>` | Ajoute une planification. L'heure vaut 6 par défaut et le fuseau celui de cette machine. |
| `change <schedule-id>` | Ne change que les options données. Une nouvelle heure ou un nouveau fuseau recalcule la prochaine exécution. |
| `remove <schedule-id> --force` | Supprime une planification. Ses exécutions passées restent listées. |
| `run <schedule-id>` | Exécute la planification maintenant et attend son résultat. Le code de sortie est non nul si l'exécution a échoué. |

`add` et `change` acceptent `--hour <0-23>`, `--timezone <fuseau>`, `--day-of-week <0-6>` (0 est dimanche), `--day-of-month <1-28>` et `--param clé=valeur`. Un fuseau est un nom comme `Africa/Maputo`, jamais un décalage comme `+03:00`. `--param` remplace les paramètres de la planification : donnez tous ceux à garder. Ajoutez `--json` pour une sortie JSON.

```
openldr report schedules list --report r-monthly-tb
openldr report schedules add r-monthly-tb --frequency monthly --day-of-month 1 --format pdf --hour 7 --timezone Africa/Dar_es_Salaam
openldr report schedules change 6f1c2a9e-0000-4000-8000-000000000000 --hour 8
openldr report schedules run 6f1c2a9e-0000-4000-8000-000000000000
openldr report schedules remove 6f1c2a9e-0000-4000-8000-000000000000 --force
```

Utilisez `list` pour trouver l'identifiant d'une planification. `remove` refuse sans `--force`.

## Copier des fichiers entre stockages S3

`openldr storage copy` copie chaque objet d'un autre compartiment S3 dans le stockage de cette installation. Utilisez-la pour quitter MinIO, comme le décrit le [guide de mise à niveau](/docs/upgrading). Elle lit la source et ne la modifie jamais. Elle ignore une clé déjà présente sur la cible avec la même taille : vous pouvez donc la relancer pour reprendre. Un objet de même taille mais de contenu différent n'est pas recopié. Elle affiche le nombre d'objets et d'octets des deux côtés, puis vérifie que chaque objet de la source est sur la cible avec la même taille. Elle se termine avec un code non nul s'il en manque un. Des objets en plus sur la cible sont normaux tant que l'api tourne, car elle continue d'y écrire de nouveaux fichiers. Ils ne font pas échouer la vérification. La CLI enregistre l'acteur sous `cli`.

| Option | Ce qu'elle fait |
| --- | --- |
| `--from-endpoint <url>` | Point de terminaison du stockage source, par exemple `http://minio:9000`. |
| `--from-key <key>` | Clé d'accès du stockage source. |
| `--from-secret <secret>` | Clé secrète du stockage source. Elle apparaît dans l'historique du shell et dans la liste des processus. Effacez ensuite cette ligne de l'historique. |
| `--from-bucket <bucket>` | Compartiment à copier. |
| `--from-region <region>` | Région du stockage source. Par défaut `us-east-1`. |
| `--json` | Affiche le rapport en JSON. |

## Nouvelles tentatives de projection

Le worker de projection enregistre les écritures de ressources et du registre des arrivées qui ont échoué, pour les retenter automatiquement.
Les nouvelles tentatives survivent à un redémarrage et relisent la ressource canonique actuelle, suppressions comprises.
Un cycle retente au plus 100 ressources en file, puis traite les nouveaux changements.
Les échecs répétés attendent 1, 2, 4 secondes et ainsi de suite, jusqu'à cinq minutes.
Les tentatives continuent jusqu'à la réussite. Une ressource en échec ne bloque pas les changements valides suivants.
Un nouveau changement de cette ressource peut déclencher une tentative avant la fin du délai.
Si l'enregistrement d'une tentative échoue, le worker laisse son curseur inchangé.
Une projection réussie efface la tentative. Les erreurs des hooks de capture annexes sont journalisées sans planifier de nouvelle tentative.
Aucune action de l'opérateur n'est nécessaire une fois une panne temporaire terminée.
Pour une reconstruction complète volontaire, utilisez `openldr db reproject --force`.

## Désactiver ou activer l'accès

Ouvrez le menu **Actions** de la ligne du compte pour le désactiver ou l'activer. La désactivation écrit le blocage d'accès local avant de mettre à jour le fournisseur d'identité. La requête API authentifiée suivante renvoie `403 account disabled`, y compris pour les requêtes avec un jeton déjà émis. Un écran déjà chargé dans le navigateur peut rester visible.

Les comptes qui ne se sont jamais connectés reçoivent aussi un blocage local. L'activation met d'abord à jour le fournisseur, puis lève ce blocage. Si l'une des deux écritures échoue, l'action signale une erreur. Une désactivation échouée peut laisser le compte activé chez le fournisseur alors qu'OpenLDR bloque l'accès. Une activation échouée peut laisser le compte activé chez le fournisseur alors que le blocage local reste en place. Rétablissez la connexion en échec et relancez la même action. Les enregistrements d'audit utilisent `user.status.failed` pour les échecs et `user.status` pour les réussites.

Pour la CLI, utilisez `openldr user deactivate <local-id>` ou `openldr user activate <local-id>`. Trouvez l'ID local avec `openldr users list`. Les comptes liés mettent à jour les deux systèmes avec leur identifiant chez le fournisseur. Les comptes créés uniquement dans le stockage local changent localement. Les enregistrements d'audit nomment le compte connecté.

Si un autre changement de statut est en cours pour ce compte, l'API renvoie `409`. Attendez la fin de cette action, puis réessayez. Cela s'applique aussi quand Studio et la CLI modifient le même compte.

## Comptes de la connexion locale

Ces commandes servent à une installation avec `AUTH_ADAPTER=local`. Voir [Fournisseurs d'authentification](/docs/auth-providers). Les lignes d'usage ci-dessous sont copiées du `--help` de chaque commande :

```text
Usage: openldr auth setup-code [options]
Usage: openldr user create [options]
Usage: openldr user assign-role [options] <subject> <slug>
Usage: openldr user reset-password [options] <username>
Usage: openldr user end-sessions [options] <username>
```

- `openldr auth setup-code` affiche un code à usage unique pour créer le premier administrateur dans Studio. Il est valable 30 minutes, et un nouveau code remplace le précédent. Dès qu'un administrateur existe, la commande refuse avec `an administrator already exists`. Le code n'est jamais écrit dans le journal d'audit.
- `openldr user create --username <u>` crée un compte qui peut se connecter. La commande affiche l'ID du nouvel utilisateur et un mot de passe temporaire, une seule fois. La personne doit changer ce mot de passe à la première connexion. `--role` prend l'identifiant d'un rôle comme `lab_technician`. Un rôle qui n'existe pas fait refuser la commande avec `no role named <slug>`, et rien n'est créé. Elle passe par l'application, donc connectez-vous d'abord avec un compte qui a `users.manage`. Créez le premier administrateur dans Studio avec un code de configuration. `--no-password` crée un compte qui ne peut pas se connecter, pour une clé d'accès.
- `openldr user assign-role <subject> <slug>` ajoute un rôle. En connexion locale, le sujet est l'ID de l'utilisateur affiché par `user create`. Avec un nom qui ne correspond à aucun compte, la commande refuse et n'accorde rien. Un nouveau rôle passe après les autres rôles du compte, donc la fiche Utilisateurs de Studio continue d'afficher le rôle qu'elle a choisi.
- `openldr user reset-password <username> --force` définit un nouveau mot de passe temporaire, l'affiche une seule fois et ferme les sessions de l'utilisateur. Celui-ci doit choisir un nouveau mot de passe à la connexion suivante. Sans `--force`, la commande refuse et ne change rien. C'est ainsi qu'on récupère le mot de passe oublié d'un administrateur.
- `openldr user end-sessions <username>` déconnecte l'utilisateur partout. Le mot de passe ne change pas.

`reset-password` et `end-sessions` comparent le nom d'utilisateur exactement, majuscules comprises. Avec Keycloak ou OIDC, elles refusent avec `local sign-in is not enabled`. `reset-password` écrit un événement d'audit avec le type d'acteur `cli`. `user create` et `end-sessions` passent par l'application, et leurs événements d'audit nomment le compte connecté. Un mot de passe temporaire n'apparaît jamais dans le journal d'audit.

```
./openldr user create --username amina --name "Amina Hassan" --role lab_technician
./openldr user reset-password amina --force
./openldr user end-sessions amina
```

`user create` affiche trois lignes : `created amina (<id>)`, `temporary password: <password>` et `amina must change it at first sign-in.` Donnez le mot de passe directement à la personne.

## Comptes Keycloak et rôles

Avec Keycloak, `openldr user create --username <u>` crée le compte dans Keycloak, comme la page Utilisateurs de Studio. La commande affiche l'ID Keycloak du compte et un mot de passe temporaire, une seule fois. Chaque `--role` est enregistré dans OpenLDR sous cet ID. Le compte est créé désactivé, puis activé seulement quand ses rôles sont en place. Si une étape suivante échoue après que Keycloak a créé le compte, la commande affiche l'ID et dit si le compte est encore désactivé. Si Keycloak échoue, ou si sa réponse se perd, il peut n'y avoir aucun ID à afficher. Vérifiez la page Utilisateurs de Studio avant de réessayer. Vérifiez alors le compte et ses rôles sur la page Utilisateurs de Studio.

Si OpenLDR n'a pas d'accès administrateur au fournisseur d'identité (OIDC, ou Keycloak sans client admin), `user create` crée seulement la ligne utilisateur d'OpenLDR. Cette ligne se relie au compte de même nom d'utilisateur à la première connexion. La commande refuse alors `--role`, car ces rôles seraient perdus à la première connexion.

- `openldr user show <id>` et `openldr users list` affichent les rôles qui donnent les permissions. `<id>` est l'ID utilisateur OpenLDR ou l'ID Keycloak. Un compte apparaît après sa première connexion, ou dès que Studio lui crée une clé d'accès. `set-role` attend quand même la première connexion.
- `openldr user set-role <id> <slug>... --force` remplace tous les rôles de l'utilisateur. Sans `--force`, la commande refuse. Elle refuse aussi un compte qui ne s'est pas encore connecté, car la première connexion peut ajouter des rôles. Elle refuse un changement qui ne laisserait personne capable de gérer les rôles.

## Pagination de l'annuaire des utilisateurs

Utilisateurs affiche d'abord les comptes actifs. La recherche porte sur les noms d'utilisateur du fournisseur, les noms et les adresses e-mail de tout l'annuaire. Choisissez Tous les statuts pour inclure les comptes désactivés. Changer la recherche, le statut ou la taille de page ramène à la première page.

Utilisez Suivant pour atteindre les comptes au-delà des 100 premiers. Chaque requête renvoie au plus 100 comptes. Le pied de tableau affiche la plage visible sans annoncer de total. Les colonnes restent configurables. Les filtres de colonne libres et le tri ne sont pas disponibles, car le fournisseur ne les prend pas en charge. Le fournisseur contrôle l'ordre. Des comptes ajoutés ou supprimés entre deux requêtes peuvent décaler les pages.

Pour un accès sans interface, lancez :

### 9. Choisir l’opération utilisateur voulue

```sh
{{operator:cli-fr-9}}
```

![Choisir l’opération utilisateur voulue.](guide:operator-cli-fr-9)

Le JSON contient `rows`, `offset`, `limit`, `total: null` et `hasMore`. Ajoutez `limit` à `offset` tant que `hasMore` vaut true. Omettez `--enabled` pour inclure les deux statuts. `openldr user list` liste toujours les comptes locaux.

Quand l'administration du fournisseur n'est pas configurée, la liste de l'annuaire utilise les comptes locaux. La recherche locale trouve le nom d'utilisateur, le nom affiché et l'e-mail comme sous-chaînes. Les résultats locaux sont triés par nom d'utilisateur puis par ID. La recherche chez le fournisseur suit les règles de recherche du fournisseur d'identité.

## Catalogue des examens

Le catalogue des examens est la liste nationale des examens. C'est un système de codes de la page Terminologie, **Test catalog**. Ses catégories forment un second système de codes, **Test categories**, avec cinq catégories au départ : Chemistry, Haematology, Microbiology, Serology et Molecular. Modifiez les catégories sur la page Terminologie.

Le central conserve le catalogue. Un laboratoire le reçoit par la synchronisation de la terminologie et ne peut pas modifier ses examens. Chaque laboratoire enregistre ses propres réglages pour un examen : s'il le réalise, une liste de prélèvements plus courte et un nom local. La synchronisation n'envoie jamais ces réglages.

Lister le catalogue en ligne de commande :

### 10. Utiliser le catalogue avec vos codes

```sh
{{operator:cli-fr-10}}
```

![Utiliser le catalogue avec vos codes.](guide:operator-cli-fr-10)

Les examens retirés sont masqués, sauf si vous passez `--status retired` ou `--status all`. `--loinc none` liste les examens sans code LOINC. `--limit` vaut 25 par défaut et 200 au plus. Paginez avec `--offset`. Le JSON contient `rows`, `total` et `ownedHere`. `ownedHere` vaut false quand cette installation a reçu son catalogue du central.

Activer ou désactiver un examen dans ce laboratoire, ou le retirer et le rétablir, par son code :

### 11. Utiliser le catalogue avec vos codes

```sh
{{operator:cli-fr-11}}
```

![Utiliser le catalogue avec vos codes.](guide:operator-cli-fr-11)

`enable` et `disable` fonctionnent sur toute installation. `retire` et `restore` ne fonctionnent que là où cette installation possède le catalogue. Le retrait est réversible, donc aucune de ces commandes ne prend `--force`. Chacune est enregistrée dans le journal d'audit au nom du compte connecté.

Importer une liste d'examens depuis un fichier CSV ou Excel (.xlsx) :

### 12. Utiliser le catalogue avec vos codes

```sh
{{operator:cli-fr-12}}
```

![Utiliser le catalogue avec vos codes.](guide:operator-cli-fr-12)

Sans `--apply`, rien n'est écrit. La commande affiche le nombre de lignes nouvelles, modifiées, inchangées et refusées, chaque refus avec son numéro de ligne, ainsi que tout texte de catégorie ou de prélèvement qui ne correspond à rien. Les colonnes sont reconnues par leur en-tête. Pour les nommer vous-même, passez `--column-map` avec un fichier JSON comme `{"code": "Test code", "name": "Test name"}`. Répondez au texte non reconnu avec `--value-map` :

### 13. Enregistrer la correspondance dans le fichier JSON

```json
{{operator:cli-fr-13}}
```

![Enregistrer la correspondance dans le fichier JSON.](guide:operator-cli-fr-13)

Une réponse de catégorie est `"kind": "existing"` avec un `code`, ou `"kind": "new"` avec un `code` et un `display`. Seule une installation qui possède le catalogue peut importer. Un import appliqué est enregistré dans le journal d'audit au nom du compte connecté. Exportez les examens actifs en CSV, vers la sortie standard ou vers un fichier :

### 14. Utiliser le catalogue avec vos codes

```sh
{{operator:cli-fr-14}}
```

![Utiliser le catalogue avec vos codes.](guide:operator-cli-fr-14)

La colonne `id` contient l'identifiant interne de chaque examen, qui ne change jamais. La colonne `code` contient son code du test, qui peut changer. Une importation associe une ligne par `id` quand le fichier en a un, sinon par le code du test. Un ancien code du test reste réservé à son examen.

Associer les codes d'examen du laboratoire aux examens du catalogue. Voir **Associer les codes de test du laboratoire** dans le guide Catalogue des examens de l'application. Le système est une URN, comme le montre la colonne Système de l'onglet Observés. Pour les données DISA, c'est `urn:openldr:disa` :

### 15. Utiliser le catalogue avec vos codes

```sh
{{operator:cli-fr-15}}
```

![Utiliser le catalogue avec vos codes.](guide:operator-cli-fr-15)

- `map list` liste les codes d'examen du laboratoire présents dans l'entrepôt, avec leur correspondance dans le catalogue. Un examen du catalogue apparaît par son code du test. `--status` accepte `unmapped`, `mapped`, `ambiguous` ou `all`. `--search`, `--limit` (de 1 à 200, 25 par défaut) et `--offset` filtrent et paginent la liste.
- `map set <system> <code> <catalog-code>` associe un code à un examen du catalogue.
- `map clear <system> <code>` supprime une correspondance. La commande refuse de s'exécuter sans `--force`.
- `map export` écrit en CSV chaque code observé et sa correspondance, dans le format que lit `map import`. `--out` nomme un fichier. Sans cette option, le CSV va vers la sortie standard.
- `map import <file>` montre ce qui changerait et n'écrit rien. `--apply --force` écrit les changements. La commande refuse d'écrire sans les deux.
- `map rebuild` montre ce que contiendrait la copie `test_map` de l'entrepôt. `--apply` l'écrit.

Les codes de résultat utilisent les mêmes commandes avec `--level result`. La cible est un code de champ de résultat :

### 16. Utiliser le catalogue avec vos codes

```sh
{{operator:cli-fr-16}}
```

![Utiliser le catalogue avec vos codes.](guide:operator-cli-fr-16)

- `--level result` sur `map list`, `set`, `clear`, `export` et `import` agit sur les codes de résultat. Le CSV des résultats a les colonnes `system, code, description, results, parameter_code, loinc`.
- `map match <system>` liste chaque code de résultat non associé de ce système de laboratoire qui est égal à un code de champ de résultat. `--apply --force` les associe. La commande refuse `--apply` sans `--force`.

Lier les champs de résultat à LOINC :

### 17. Utiliser le catalogue avec vos codes

```sh
{{operator:cli-fr-17}}
```

![Utiliser le catalogue avec vos codes.](guide:operator-cli-fr-17)

- `result-fields list` liste les champs avec leur rôle, leurs unités et leur lien LOINC. `--loinc` accepte `linked`, `none` ou `all`, et `--role` accepte `result`, `specimen`, `metadata` ou `admin`.
- `result-fields unlink` refuse de s'exécuter sans `--force`. `result-fields import` affiche un aperçu, sauf si `--apply --force` est donné. Un laboratoire qui reçoit son dictionnaire du central ne peut pas modifier les liens.
- `openldr terminology import resource <file>` charge un CodeSystem FHIR. Quand son `url` est `urn:openldr:default_result`, c’est le dictionnaire de résultats : chaque concept porte une propriété `result_role`, et peut porter `parm_units`. La commande reconstruit alors `test_map`.

Chaque changement est enregistré dans le journal d'audit au nom du compte connecté.

Régler les délais et la vérification d'un examen :

### 18. Régler le délai et la vérification d'un examen

```sh
{{operator:cli-fr-19}}
```

![Régler le délai et la vérification d'un examen.](guide:operator-cli-fr-19)

- `--expected-tat` donne les heures visées entre la réception et la validation. `--critical-tat` donne les heures après lesquelles l'examen est en retard. Chacun prend un nombre supérieur à 0, ou `none` pour l'effacer.
- `--requires-verification` prend `true` ou `false`. Un examen sans valeur lit `true`.
- `set` ne change que les options données. Il ne fonctionne que là où cette installation possède le catalogue. CE enregistre ces valeurs. Le plugin de laboratoire ne les utilise pas encore.
- `export` et `import` portent les mêmes valeurs dans les colonnes `expected_tat_hours`, `critical_tat_hours` et `requires_verification`. La vérification s'écrit `yes` ou `no`. Une importation lit yes, no, true ou false.
- `--codings <fichier.json>` remplace les codages supplémentaires de l'examen par la liste JSON du fichier. Chaque entrée a un `system`, un `code`, un `purpose` et une `note` facultative. L'usage est `ADDITIONAL`, `INDICATION`, `PROCEDURE` ou `CATEGORY`, et `ADDITIONAL` s'il manque. Le système doit être chargé sur cette installation et contenir le code. `[]` les efface. `export` et `import` les portent dans la colonne `codings`, sous la même liste JSON.

Les suggestions LOINC et les champs de résultat créés depuis LOINC exigent LOINC chargé, avec son ontologie construite. Chargez-le depuis un dossier qui contient la version LOINC décompressée :

### 19. Charger LOINC et construire son ontologie

```sh
{{operator:cli-fr-20}}
```

![Charger LOINC et construire son ontologie.](guide:operator-cli-fr-20)

Une installation qui a chargé LOINC avant l'ajout des suggestions LOINC doit l'importer de nouveau. Sinon, les suggestions ne donnent aucune unité.

Lire les suggestions d'un code LOINC, et créer des champs de résultat depuis LOINC :

### 20. Lire les suggestions LOINC et créer des champs de résultat

```sh
{{operator:cli-fr-21}}
```

![Lire les suggestions LOINC et créer des champs de résultat.](guide:operator-cli-fr-21)

- `loinc-hints <code>` affiche le nom LOINC, son nom court et son composant, la classe et la catégorie qui lui correspond, le type de résultat et l'unité, les prélèvements, les réponses et, pour un panel, ses examens membres. `--json` affiche la même chose en JSON. Sans LOINC et son ontologie, la commande indique qu'il n'y a aucune suggestion. Une installation qui a chargé LOINC avant l'ajout des noms courts n'affiche aucun nom court avant d'avoir relancé `terminology import loinc`.
- `result-fields from-loinc <code...>` crée un champ de résultat pour chaque code. Avec `--panel`, il en crée un pour chaque examen membre de chaque panel. Un champ ou un jeu de réponses déjà présent est réutilisé, donc une nouvelle exécution ne crée rien de nouveau.
- `result-fields add --display <texte>` ajoute un champ au dictionnaire des résultats. `--code` fixe son code. Sans lui, le code est fait à partir du nom, par exemple `HAEMOGLOBIN_A1C`. `--unit` fixe son unité UCUM. Un code déjà présent est refusé.
- Aucune de ces commandes ne coche le champ sur un examen. Cochez-le dans le panneau de l'examen, ou avec `test-catalog params --set`. Un laboratoire qui reçoit son dictionnaire du central ne peut pas ajouter de champ.

`test-catalog params <code>` affiche les paramètres de résultat d'un examen avec leur type, s'ils sont obligatoires, et leurs paramètres. `--set <fichier>` les remplace depuis une liste JSON. Chaque entrée peut porter :

- `resultType` : `numeric`, `coded`, `text`, `boolean` (oui/non), `date` ou `multicoded` (plusieurs réponses). `coded` et `multicoded` exigent un `valueSetUrl`.
- `required` : `false` pour un champ qui peut rester vide. S'il manque, le champ est obligatoire.
- Les limites de saisie du type : `min`, `max` et `decimals` pour `numeric`, `minLength` et `maxLength` pour `text`, et `dateLimit` (`any`, `past` ou `future`) pour `date`. Les limites d'un autre type sont refusées.
- Sur chaque intervalle de `bands` : `pregnancy` (`pregnant` ou `not-pregnant`), `country` (un code alpha-3 de la liste des pays, comme `TZA`), `validFrom` et `validTo` (`AAAA-MM-JJ`), `source` (`WHO`, `CLSI`, `EUCAST`, `national` ou `facility`) et `scope` (`global`, `national` ou `facility`).

Un intervalle avec un pays ne convient que si le pays du laboratoire correspond. Réglez-le avec `openldr settings lab set --country TZA`, avec votre propre code. Une chaîne vide l'efface.

## Ajouter un examen et régler les choix de ce laboratoire

```text
Usage: openldr test-catalog add [options]
Usage: openldr test-catalog lab [options] <code>
```

```
./openldr test-catalog add --test-code <code> --display "<name>" --category <category code> --specimens <specimen code>,<specimen code>
./openldr test-catalog lab <code> --local-display "<local name>" --specimens <specimen code>
```

- `test-catalog add` demande `--test-code` et `--display`. Il affiche l'identifiant du nouvel examen, son Test code et son nom. Il ne fonctionne que si cette installation possède le catalogue. Il refuse un Test code déjà utilisé, une catégorie absente de la liste des catégories et un échantillon absent de la liste des types d'échantillon, avec les mêmes mots que la fiche de l'examen.
- `--specimens` prend des codes d'échantillon séparés par des virgules. Si deux systèmes ont le même code, écrivez `système|code`. `--short-name`, `--loinc`, `--expected-tat`, `--critical-tat` et `--requires-verification` règlent les autres champs. Réglez ensuite les paramètres de résultat avec `test-catalog params --set`, et les codages supplémentaires avec `test-catalog set --codings`.
- `test-catalog lab <code>` ne change que les options données. `--local-display` règle le nom affiché par ce laboratoire, et `none` l'efface. `--specimens` prend des codes de la liste du catalogue pour cet examen. Un laboratoire peut réduire cette liste, mais pas y ajouter. `catalog` revient à toute la liste du catalogue. `none` enregistre une liste vide : le laboratoire n'en prend aucun.
- `lab` fonctionne sur toute installation, y compris un laboratoire qui reçoit son catalogue du central. Activez ou coupez l'examen avec `test-catalog enable` ou `disable`.
- Chaque commande est inscrite au journal d'audit sous le compte connecté, avec la même entrée que le même changement dans Studio.

## Ajouter ou modifier un établissement

```text
Usage: openldr facilities add [options]
Usage: openldr facilities set [options] <id>
```

```
./openldr facilities add --set facilitySystem=<register url> --set facilityCode=<code> --set name="<name>" --set district=<district>
./openldr facilities set <facility id> --set name="<new name>" --clear council --force
```

- Les deux commandes lisent l'unique formulaire publié qui cible la page Établissements, comme les volets Ajouter et Modifier. Si aucun formulaire ne cible la page, ou s'il y en a plusieurs, elles refusent et nomment les formulaires.
- `--set <champ>=<valeur>` désigne un champ par son id dans le formulaire ou par son `apiProperty` (par exemple `name`, `facilityCode` ou `district`). Répétez-le pour chaque champ. Une clé qui correspond à deux champs est refusée : utilisez l'id du champ. Un champ numérique prend un nombre, un champ oui/non prend `true` ou `false`, et un champ à choix multiples prend des valeurs séparées par des virgules. Une latitude ou une longitude qui n'est pas un nombre est refusée. Un champ à sélection, comme le pays, le statut ou le niveau, prend un code de sa liste. Si la liste contient ce code sous plusieurs systèmes, donnez `<système>|<code>`. Un champ qui pointe vers un autre enregistrement ne peut pas être rempli depuis la CLI : remplissez-le sur la page Établissements. Les contrôles du formulaire (options permises, limites des nombres, longueur du texte) s'appliquent aux champs donnés, comme dans le volet. Deux options qui modifient le même champ enregistré sont refusées.
- `facilities add` demande tous les champs obligatoires du formulaire. Un établissement avec un registre et un code reçoit le même id qu'un import lui donnerait. La commande ne remplace jamais un établissement déjà présent : si le registre contient déjà ce code, elle refuse.
- `facilities set` ne modifie que les champs nommés. `--clear <champ>` vide un champ. Les autres champs, et les changements faits entre-temps par quelqu'un d'autre, restent tels quels. Le nom, le code de l'établissement et les champs obligatoires ne peuvent pas être vidés. La commande modifie un établissement enregistré : elle refuse donc sans `--force`.
- Chaque commande est enregistrée dans le journal d'audit au nom du compte connecté, avec la même entrée que la même modification dans le studio.

## Exécuter une requête enregistrée

```text
Usage: openldr query run [options] <query>
```

```
./openldr query run "<nom de la requête>" --param "<id>=<valeur>"
./openldr query run "<nom de la requête>" --param when=2026-01-01..2026-06-30 --limit 100 --offset 100 --csv > page.csv
```

- `<query>` est le nom ou l'id d'une requête enregistrée sur la page Query. Elle s'exécute sur son propre connecteur, comme Exécuter sur la page Query. Seul un SELECT s'exécute, et 1000 lignes au plus reviennent à la fois.
- `--param <id>=<valeur>` remplit un paramètre. Répétez-le pour chacun. Une plage de dates prend `<id>=<début>..<fin>`, et l'un des deux côtés peut rester vide. Un id que la requête ne déclare pas est refusé, et le message liste ses ids. Un paramètre obligatoire absent est refusé.
- `--limit` fixe la taille de la page, de 1 à 1000. La valeur par défaut est 1000. `--offset` saute ce nombre de lignes.
- La pagination avec `--offset` n'est stable que si la requête enregistrée a un `ORDER BY` qui finit par une colonne unique, comme un id. Sans cela, la base peut renvoyer les lignes dans un autre ordre à chaque exécution, et une page peut répéter ou sauter des lignes.
- Le tableau se termine par une ligne qui dit combien de lignes sont revenues. S'il en existe d'autres, elle le dit et donne le `--offset` de la page suivante. Sur SQL Server, le total n'est pas compté, donc la ligne dit seulement que d'autres lignes suivent.
- `--json` affiche les colonnes, les lignes et les comptes. `--csv` affiche les lignes en CSV. Donnez l'un ou l'autre, pas les deux.
- Elle exige la permission `query.run`, comme la page Query. Elle ne fait que lire, donc elle n'écrit rien dans le journal d'audit.

## Termes et value sets

```text
Usage: openldr terminology term add [options] <system> <code>
Usage: openldr terminology term set [options] <system> <code>
Usage: openldr terminology term import [options] <system> <file>
Usage: openldr terminology valueset import [options] <file>
```

```
./openldr terminology term add <system> <code> --display "<name>"
./openldr terminology term set <system> <code> --status DEPRECATED --unit none --force
./openldr terminology term import <system> <file.csv> --force
./openldr terminology valueset import <valueset.json> --publisher <publisher id> --force
```

- `<system>` est l'identifiant du système de codes, tel que la page Terminologie le liste, ou son URL canonique.
- `term add` ajoute un terme seulement si le système n'a pas encore ce code. Il ne modifie jamais un terme déjà présent, et le dit. `--status` vaut `ACTIVE` par défaut. `--short-name`, `--class`, `--unit` et `--replaced-by` sont facultatifs.
- `term set` ne change que les options données. `none` efface `--short-name`, `--class`, `--unit` ou `--replaced-by`. Les autres champs, et les changements faits entre-temps par quelqu'un d'autre, restent tels quels. La commande modifie un terme enregistré : elle refuse donc sans `--force`.
- `term import` lit les fichiers que la page Terminologie importe : un CSV avec les colonnes `code` et `display`, ou un fichier LOINC, SNOMED ou RxNorm. Une ligne ajoute un terme ou remplace le terme de même code : la commande refuse donc sans `--force`. Elle affiche le nombre de termes importés.
- `valueset import` lit un fichier FHIR ValueSet, ou un catalogue avec une liste `valueSets`. Le value set apparaît ensuite sur la page Terminologie. `--publisher` le range sous cet éditeur. Un catalogue saute les value sets déjà présents. Un value set seul remplace celui de même URL, s'il existe : la commande refuse donc sans `--force`.
- Chaque commande est inscrite au journal d'audit sous le compte connecté, avec la même entrée que le même changement dans Studio.

## Relier un terme à un autre code

```text
Usage: openldr terminology mapping add [options] <system> <code>
```

```
./openldr terminology mapping add <source system url> <source code> --to-system <target system url> --to-code <target code>
```

- `<system>` et `<code>` désignent le terme source. `--to-system` et `--to-code` désignent la cible. `--to-display`, `--relationship` et `--owner` sont facultatifs.
- `--map-type` vaut `SAME-AS` par défaut. Il accepte aussi `NARROWER-THAN`, `BROADER-THAN`, `RELATED-TO` et `UNMAPPED-FROM`. `--inactive` enregistre la correspondance désactivée.
- Une correspondance d'établissement relie un code d'établissement reçu dans les données de laboratoire à un établissement d'un registre. Son `--to-system` est toujours `urn:openldr:cs:facility-registry`, quel que soit le registre qui contient l'établissement. Utilisez-le plutôt que l'URL du registre.
- `--to-code` est le code de l'établissement, tel que `facilities list` l'affiche. Si un autre établissement de l'installation a le même code, dans n'importe quel registre, utilisez plutôt l'`id` de l'établissement donné par `facilities list --json`. Le terme source est le code reçu et le système sous lequel il est arrivé, tels que l'onglet Observés de la page Établissements les liste.
- Une correspondance d'établissement doit être `SAME-AS`, car la reconnaissance des établissements ne lit que `SAME-AS`. Tout autre type est refusé avec `FAC0010`. Une correspondance d'établissement remplace ou modifie celle qui est active pour ce code, s'il en a une : la commande refuse donc toute correspondance d'établissement sans `--force`. Elle nomme ensuite celle qu'elle a remplacée.
- Une correspondance vers l'URL du registre avec le code de l'établissement est lue aussi, mais elle ne remplace pas les autres correspondances du code. Deux correspondances de ce genre qui désignent des établissements différents laissent le code sans établissement. Une correspondance vers `urn:openldr:cs:facility-registry` l'emporte sur une correspondance vers l'URL d'un registre.
- Pour vérifier une correspondance d'établissement, ouvrez l'onglet Observés. La ligne du code nomme l'établissement qu'il désigne désormais. `facilities link-matching --register <url du registre> --json` liste le code comme `already-linked` quand il désigne l'établissement de même code dans ce registre. Il le liste comme `kept` quand il a une autre correspondance active, y compris une qui ne désigne aucun établissement : `kept` seul ne prouve donc pas que la correspondance fonctionne.
- Elle enregistre la correspondance comme la page Terminologie, et inscrit la même entrée d'audit sous le compte connecté.

Par exemple, les données de laboratoire d'exemple envoient le code `SAMPLE-LAB` sous `urn:openldr:sample:facility`. Pour le relier à `EXAMPLE-LAB` dans le registre Example facility register :

```
./openldr terminology mapping add urn:openldr:sample:facility SAMPLE-LAB --to-system urn:openldr:cs:facility-registry --to-code EXAMPLE-LAB --force
```

## Registres de la marketplace

```text
Usage: openldr market registry list [options]
Usage: openldr market registry add [options]
Usage: openldr market registry set [options] <id>
```

```
./openldr market registry list
./openldr market registry add --name "<name>" --kind http --location <address>
./openldr market registry set <id> --enabled false
```

- `list` affiche l'identifiant, le nom, le type, l'emplacement de chaque registre et s'il est actif. Il demande **View marketplace**. `add` et `set` demandent **Manage marketplace**.
- `--kind` vaut `http` ou `local`. Pour `local`, `--location` est un dossier du serveur, pas de l'ordinateur qui lance la commande. Si `MARKETPLACE_LOCAL_REGISTRY_ROOT` est défini, le dossier doit s'y trouver.
- `add --disabled` ajoute le registre désactivé. `set` ne change que les options données : `--name`, `--kind`, `--location` et `--enabled true` ou `false`.
- Ajouter un registre n'installe rien. Chaque changement est inscrit au journal d'audit sous le compte connecté.

## Vérification automatique des mises à jour

```
./openldr settings update-check off
./openldr settings update-check on
```

- C'est l'interrupteur **Auto update check** de Studio, dans Settings, About. `on` permet à ce serveur de chercher les nouvelles versions. Il n'en installe jamais.
- Quand la vérification est coupée, `openldr update` le dit et nomme cette commande. Le changement est inscrit au journal d'audit sous le compte connecté.

## Installer un pack de contenu

### 21. Prévisualiser un pack approuvé avant installation

```sh
{{operator:cli-fr-18}}
```

![Prévisualiser un pack approuvé avant installation.](guide:operator-cli-fr-18)

`--dry-run` lance les vérifications et affiche les étapes. Pour chaque étape de liaison de codes, elle affiche combien de codes elle lierait. Pour chaque étape test-mappings ou result-mappings, elle liste les correspondances qu'elle créerait, garderait et ignorerait. Elle n'écrit rien. Un pack de contenu doit être signé par un éditeur. Réinstaller un pack déjà installé demande `--force`. Un pack dont la dernière installation a échoué s'installe de nouveau sans cette option. `openldr market update` accepte les mêmes options. Elle installe une version plus récente d'un pack installé sans `--force`. Elle refuse la même version ou une version plus ancienne, ainsi qu'un pack non installé, sauf si vous passez `--force`. `--json` affiche une sortie lisible par une machine. `openldr market list` affiche les packs avec leur statut. Le journal d'audit nomme le compte connecté.

## Préférences personnelles

Le guide **Vos préférences** de Studio se trouve dans **Préférences personnelles**. Il montre les choix de langue, thème, page de démarrage et barre latérale, avec une capture pour chaque étape. Les préférences sont enregistrées dans le compte de chaque utilisateur. Une page de démarrage personnelle passe avant celle de la disposition. Le tableau de bord est le dernier choix par défaut.

Pour les opérateurs, `user preferences show <user-id>` lit les valeurs enregistrées et `user preferences set <user-id> startPage none` efface le choix personnel de page de démarrage. Utilisez la commande de l'installation ou de développement décrite plus haut. Effacer le choix permet de réutiliser la page de démarrage de la disposition lorsqu'elle est configurée.

## Où en est une copie

`openldr import copy status <plugin> [copy]` affiche une ligne par copie. Tant qu'une copie n'est pas finie, la ligne donne la part des clés de la source déjà lue, en pourcentage, par exemple `45.2% of 2342719 keys`. Pendant qu'elle tourne, elle ajoute le temps restant, par exemple `about 31 min left`. Chaque ensemble affiche `total=` à côté de ses propres nombres. `--json` donne les mêmes nombres dans `estimate` : `done`, `total`, `percent` et `secondsLeft`.

CE compte les clés de chaque ensemble sur la source quand une copie démarre ou reprend. Le temps restant est le nombre de clés encore à lire, à la vitesse moyenne depuis ce moment. C'est une estimation. Elle n'apparaît qu'après une minute de lecture. Elle change quand la source est plus chargée, quand les demandes anciennes et récentes ont un nombre de lignes différent, et après un redémarrage, qui recommence la moyenne. Quand la source n'a pas pu compter un ensemble en 30 secondes, la ligne ne donne pas de pourcentage et la copie continue.

## Tâches interrompues

Une tâche longue coupée par un redémarrage l’enregistre. La plupart reprennent toutes seules ; ces commandes montrent l’enregistrement et reprennent une tâche qui attend.

- `openldr terminology job <system>` affiche le dernier import de distribution et ses interruptions. `openldr terminology job-continue <id>` reprend celui qui attend après trois coupures.
- `openldr workflows receipts list <workflowId>` affiche les interruptions de chaque exécution. `openldr workflows run-continue <workflowId> <requestId>` lance une nouvelle exécution à partir d’une exécution interrompue ; une exécution de workflow ne redémarre jamais toute seule.
- `openldr facilities jobs --retry <id>` reprend une reconstruction de la carte des établissements interrompue.
- `openldr facilities import-run-continue <runId>` reprend un import de registre en attente depuis son fichier enregistré. Ajoutez `--json` pour une sortie JSON. Une application déjà confirmée reprend sans nouvelle confirmation. Une vérification du fichier s'arrête à la confirmation habituelle.
- `openldr import status`, `import copy status`, `import check status`, `facilities import-run <id>` et `pipeline status` listent les interruptions de chaque exécution.

## Corriger les demandes retenues

Une vérification de source retient une demande quand ses règles trouvent une erreur. Une personne qui a la permission **Corriger les demandes retenues** peut corriger les champs de la demande et la vérifier à nouveau. Les lignes de la source ne changent pas ; la correction est gardée à côté, avec qui, quand et pourquoi.

- `openldr import check correct <plugin> <copy> <key> --set champ=valeur --reason "pourquoi"` corrige un ou plusieurs champs. Répétez `--set` pour chaque champ. Une valeur vide efface le champ. Le plugin décide quels champs peuvent être corrigés.
- `openldr import check choices <plugin> <copy> [--field specimen]` liste les valeurs possibles d'un champ, par exemple les codes de prélèvement de la source. Utilisez un de ces codes dans `--set`.
- `openldr import check recheck <plugin> <copy> <key>` vérifie à nouveau la demande dans l'exécution qui l'a retenue. Si elle passe, elle est enregistrée et quitte la liste des demandes retenues. Lancez `import check held` pour voir le résultat.
- `openldr import check codes <plugin> <copy>` liste les codes de constat des demandes retenues, chacun avec le nombre de demandes qui le portent. `openldr import check held <plugin> <copy> --finding <code>` ne liste que les demandes qui portent l'un d'eux.

## Qui peut ouvrir et soumettre un formulaire

`openldr forms access <form-id>` affiche les rôles qui peuvent ouvrir et soumettre un formulaire. C'est le pendant CLI du panneau **Accès** du constructeur de formulaires. Une liste vide signifie tous les rôles qui ont la permission. Pour soumettre, il faut aussi pouvoir ouvrir le formulaire. Un gestionnaire des rôles ouvre toujours tous les formulaires. Il faut la permission `forms.edit`.

| Option | Effet |
| --- | --- |
| `--open <roles>` | Rôles qui peuvent ouvrir le formulaire, en slugs ou identifiants séparés par des virgules. Remplace la liste d'ouverture. |
| `--submit <roles>` | Rôles qui peuvent soumettre le formulaire, en slugs ou identifiants séparés par des virgules. Remplace la liste de soumission. |
| `--clear` | Vide les deux listes : tous les rôles qui ont la permission peuvent de nouveau ouvrir et soumettre. |
| `--json` | Affiche les listes en JSON, avec les identifiants des rôles. |

Une liste que vous ne nommez pas reste telle quelle. Un rôle ou un formulaire inconnu est refusé et rien ne change. Chaque modification est auditée comme `form.access.set`. En local, la CLI enregistre l'acteur `cli`.

```
openldr forms access form-sample-order
openldr forms access form-sample-order --open lab_technician,lab_manager --submit lab_manager
openldr forms access form-sample-order --clear
```

## Ajouter, publier et retirer des formulaires

Ces commandes font ce que font les actions de la page Formulaires, avec le même code, et chaque modification est auditée comme dans Studio.

```text
Usage: openldr forms import [options] <file>
Usage: openldr forms publish [options] <id>
Usage: openldr forms set-status [options] <id> <state>
Usage: openldr forms copy [options] <id>
Usage: openldr forms delete [options] <id>
Usage: openldr forms export [options] <id>
Usage: openldr forms export-bundle [options] <id>
```

```
openldr forms import lab-order.form.json
openldr forms publish form-sample-order --label v2
openldr forms set-status form-sample-order archived --force
openldr forms copy form-sample-order
openldr forms delete FORM_ID --force
openldr forms export form-sample-order --out lab-order.questionnaire.json
openldr forms export-bundle form-sample-order --out lab-order.zip
```

- `forms import <file>` ajoute un formulaire depuis un fichier de définition, comme **Importer**. Le fichier doit avoir un `name` texte et les listes `fields` et `sections`, comme dans [examples/forms](https://github.com/Open-Laboratory-Data-Repository/openldr/tree/v{{version}}/examples/forms). Le formulaire arrive en brouillon. Il faut `forms.edit`.
- `forms publish <id>` publie le brouillon actuel comme nouvelle version. `--label` donne le libellé de version. Il faut `forms.publish`.
- `forms set-status <id> <state>` remet un formulaire en `draft`, ou le passe en `archived`. Archiver retire le formulaire de tous les laboratoires qui synchronisent les formulaires depuis ce serveur, donc il faut `--force` ; sans lui, rien ne change. Utilisez `forms publish` pour publier. Il faut `forms.publish`.
- `forms copy <id>` copie un formulaire dans un nouveau brouillon. Il faut `forms.edit`.
- `forms delete <id>` supprime un formulaire. Sans `--force`, rien ne change. Il faut `forms.edit`.
- `forms export <id> --out <file>` écrit le formulaire comme Questionnaire FHIR. Les codes permis de chaque champ à liste sont dans le fichier : le `answerValueSet` de l'élément vaut par exemple `#vs-1`, et le ValueSet `contained` qui porte cet id liste les codes sous `expansion.contains`. L'import relit le fichier avec les mêmes listes. Un formulaire que vous ne pouvez pas ouvrir est refusé comme absent. Il faut `forms.view`.
- `forms export-bundle <id> --out <file>` écrit la dernière version publiée en zip de modèle de formulaire, comme **Exporter en paquet marketplace**. Un formulaire jamais publié est refusé. Il faut `forms.edit`.

`--json` affiche le formulaire en JSON. Pour les deux exports, il affiche où le fichier a été écrit.

## Soumettre une saisie de formulaire

```text
Usage: openldr forms submit [options] <id> <answersFile>
```

```
openldr forms submit form-sample-order answers.json
```

- `forms submit` enregistre une saisie dans un formulaire, comme la page du formulaire quand vous le soumettez. `<id>` est l'identifiant du formulaire affiché par `forms list`. `<answersFile>` est un fichier JSON avec un objet de réponses indexé par identifiant de champ, par exemple `{"fld-ord-priority": "routine", "fld-ord-notes": "Repeat sample"}` pour une partie du formulaire Lab order fourni, `form-sample-order`. Les identifiants de champ sont les `id` de la liste `fields` de la définition du formulaire. Les formulaires fournis sont dans [packages/forms/src/samples/forms.ts](https://github.com/Open-Laboratory-Data-Repository/openldr/blob/v{{version}}/packages/forms/src/samples/forms.ts). Un test d'une demande se répond avec l'identifiant du catalogue, pas le code court du test : `{"system": "urn:openldr:codesystem:test-catalog", "code": "tst-..."}`. `openldr test-catalog list --json` l'affiche dans `code`, à côté du code court dans `testCode`. Sur un serveur installé, copiez d'abord le fichier dans le dossier data, comme indiqué plus haut pour passer un fichier à la CLI installée.
- Les réponses sont vérifiées comme dans Studio : champs obligatoires, options, codes et plages de référence. Une réponse refusée affiche chaque champ et sa raison, et rien n'est enregistré. Une clé qui n'est pas un identifiant de champ du formulaire est aussi refusée, pour qu'une faute de frappe ne soit pas ignorée en silence.
- Un numéro de demande déjà saisi est refusé. Le message dit qui l'a saisi et quand.
- Si l'enregistrement échoue en cours de route, le message dit combien d'enregistrements ont été stockés et donne l'identifiant de l'exécution. Quand il dit de ne pas soumettre à nouveau, ne le faites pas : une deuxième soumission stocke une deuxième copie.
- Il faut la permission `forms.submit`, et le formulaire doit accepter un de vos rôles (voir la section sur qui peut ouvrir et soumettre un formulaire). Connecté, la saisie est à vous et votre limite de données s'applique. En local sur le serveur, la saisie est enregistrée comme `<utilisateur OS> (CLI)` et tous les formulaires l'acceptent. Chaque saisie enregistrée est auditée comme `form.response.submit`. `--json` affiche le résultat en JSON.

## Lister, exporter et importer des tableaux de bord

```text
Usage: openldr dashboards list [options]
Usage: openldr dashboards export [options] <id>
Usage: openldr dashboards import [options] <file>
```

```
openldr dashboards list
openldr dashboards export "<id du tableau de bord>" --out general.json
openldr dashboards import general.json
```

- `dashboards list` affiche les tableaux de bord que vous pouvez voir : l'id, le nom et le nombre de widgets. Le tableau de bord par défaut est marqué. L'id est ce que prennent `dashboards share` et `dashboards export`. Exécutée en local sur le serveur, la commande liste tous les tableaux de bord.
- `dashboards export <id> --out <fichier>` écrit un tableau de bord dans un fichier JSON, le même fichier que **Exporter** sur la page du tableau de bord. Le fichier contient le nom, la disposition, les widgets, les filtres et le délai d'actualisation. Il ne contient ni l'id, ni le propriétaire, ni qui peut le voir. Un tableau de bord que vous ne pouvez pas voir est refusé comme absent.
- `dashboards import <fichier>` ajoute un tableau de bord depuis un tel fichier, comme **Importer** sur la page du tableau de bord. Il reçoit un nouvel id. Si vous voyez déjà un tableau de bord de ce nom, il reçoit « (2) » ou le numéro libre suivant. La commande ne remplace jamais un tableau de bord. Un fichier exporté depuis Corlix est lu aussi. Un fichier sans `name` texte et sans liste `widgets` est refusé, si bien qu'un autre fichier JSON ne devient jamais un tableau de bord vide.
- Connecté, vous êtes propriétaire du tableau de bord importé. Exécuté en local sur le serveur, il n'a pas de propriétaire. L'import exige la permission `dashboards.create`. Tant que le drapeau `dashboard.raw_sql` est désactivé, un fichier avec des widgets SQL ou du SQL d'options de filtre est refusé, comme dans Studio. Chaque import est audité comme `dashboard.create`.

## Qui peut voir un tableau de bord

`openldr dashboards share <dashboard-id>` affiche les rôles qui peuvent voir un tableau de bord et ses données. C'est le pendant CLI du panneau **Partager** du tableau de bord. Une liste vide signifie tous les rôles qui ont la permission. Le propriétaire et les administrateurs le voient toujours.

| Option | Effet |
| --- | --- |
| `--roles <roles>` | Rôles qui peuvent le voir, en slugs ou identifiants séparés par des virgules. Remplace la liste. |
| `--clear` | Vide la liste : tous les rôles qui ont la permission peuvent de nouveau le voir. |
| `--json` | Affiche la liste en JSON, avec les identifiants des rôles. |

Connecté, vous ne voyez que les tableaux de bord que vous pouvez voir, et seuls le propriétaire ou un administrateur peuvent modifier la liste. En local sur le serveur, la CLI agit comme un administrateur et enregistre l'acteur `cli`. Un rôle ou un tableau de bord inconnu est refusé et rien ne change. Chaque modification est auditée comme `dashboard.share.set`.

Une personne qui peut seulement consulter les tableaux de bord ne voit les données qu'à travers les tableaux de bord partagés avec elle. Ses widgets s'exécutent tels qu'enregistrés. Écrire sa propre requête demande `dashboards.edit`.

```
openldr dashboards share default
openldr dashboards share default --roles lab_manager,data_analyst
openldr dashboards share default --clear
```

## La limite de données d'un utilisateur

`openldr users scope <subject>` affiche la limite de données d'un utilisateur. C'est le côté CLI de la ligne **Données** de la feuille Users. Le sujet est le sujet de connexion de l'utilisateur, ou son id pour un compte qui n'en a pas. Avec une limite, les tableaux de bord ne comptent que les demandes envoyées depuis les lieux listés, ou analysées dans ces lieux.

| Option | Ce qu'elle fait |
| --- | --- |
| `--facility <ids>` | Ids d'établissements du registre, séparés par des virgules. |
| `--district <pairs>` | Districts sous la forme `Region/District`, séparés par des virgules, car des régions différentes ont des districts du même nom. |
| `--region <regions>` | Régions, séparées par des virgules. |
| `--none` | Limité sans aucun lieu : l'utilisateur ne voit aucun chiffre de tableau de bord. Il faut `--force`. |
| `--force` | Nécessaire pour poser une limite, car elle retire des droits. |
| `--all` | Retire la limite : l'utilisateur voit tout. |
| `--json` | Affiche la limite en JSON. |

Il faut `roles.manage`. Une limite liste au plus 300 lieux. Chaque lieu doit être dans le registre des établissements, sinon la commande est refusée et rien ne change. Lancée localement sur le serveur, l'acteur est enregistré comme `cli`. Chaque changement est audité comme `user.data_scope.set`.

Un utilisateur limité perd les rapports, les patients, les requêtes, les exports, les workflows, les connecteurs, l'audit, l'activité, les corrections en attente, le registre des établissements et la synchronisation, et ne peut ni créer ni modifier de tableau de bord. Il n'exécute jamais de widget SQL. Il garde les formulaires, y compris la recherche de patients dans un formulaire, que la limite ne couvre pas. Un nouveau code d'établissement ne compte qu'après la reconstruction de la table des établissements.

```
openldr users scope 3f2a9c1e
openldr users scope 3f2a9c1e --region Dodoma --district Arusha/Arumeru --force
openldr users scope 3f2a9c1e --all
```

## Reconstruire l'index des numéros de demande

OpenLDR garde un index qui trouve une demande par son numéro de demande. Il le tient à jour à l'arrivée des demandes, qu'elles viennent des formulaires ou d'autres systèmes. Reconstruisez-le seulement si une erreur a laissé une demande hors de l'index, ou après la suppression de demandes du stockage. Un plugin de laboratoire est prévu, qui utilisera cet index pour la réception.

```
openldr lab requisitions rebuild --force
```

La commande vide l'index et indexe de nouveau chaque demande actuelle. Elle affiche `Indexed <n> orders by requisition number.`, et `--json` affiche `{"indexed":<n>}`. Elle refuse sans `--force`, avec `Refusing to rebuild the requisition index without --force.`, car elle réécrit tout l'index. Connecté, le compte doit avoir **Zone de danger**. Chaque reconstruction est inscrite dans l'audit sous `lab.requisitions.rebuild`.

## Appeler une action d'un plugin

`openldr plugin call <plugin> <action> --input '<json>'` exécute une action d'un plugin installé, comme le fait la page du plugin. Utilisez-la pour les paramètres d'un plugin dans un laboratoire qui fonctionne sans navigateur. Par exemple, `openldr plugin call lab lab_settings_get` affiche les paramètres du plugin de laboratoire.

- La permission propre à l'action s'applique. Sur cette machine, la CLI a toutes les permissions. Par le serveur, elle n'a que les permissions et la limite de données du compte connecté, et le compte doit aussi avoir **View marketplace**.
- `--input` est l'entrée de l'action en JSON. Sans elle, l'action reçoit `{}`.
- La commande affiche la réponse du plugin. Elle se termine avec le code 1 quand le plugin ou CE refuse, et dit pourquoi. `--json` affiche la réponse en JSON.

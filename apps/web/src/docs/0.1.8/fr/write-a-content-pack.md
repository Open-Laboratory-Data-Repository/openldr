# Écrire un pack de contenu

Un pack de contenu configure un OpenLDR CE sans code. Une seule installation signée peut ajouter des systèmes de codes et des jeux de valeurs, un registre d'établissements, des correspondances de tests et de résultats, des jeux de données, des requêtes enregistrées, des rôles, des dispositions de la barre latérale et des formulaires.

Un pack se compose de deux fichiers : `pack.json`, qui liste les étapes, et `manifest.json`, qui nomme le pack et son éditeur. Vous les signez avec les mêmes commandes `openldr` qu'un plugin.

[Packs de profil](/docs/profile-packs) traite en détail les quatre étapes de profil : `needs`, `role`, `layout` et `form`. Cette page liste chaque type d'étape et montre comment construire, tester et diffuser un pack.

## Ce qu'il vous faut

- La ligne de commande `openldr`.
- Une clé d'éditeur. L'étape 1 de [Écrire un plugin](/docs/write-a-plugin) en crée une. Utilisez la même clé pour chaque pack et chaque plugin que vous publiez.
- Une installation de test de CE pour essayer le pack.

## 1. Écrire pack.json

`pack.json` est un objet avec `"formatVersion": 1` et une liste `steps`. Les étapes s'exécutent dans l'ordre de la liste.

```json
{
  "formatVersion": 1,
  "steps": [
    { "kind": "code-system", "resource": { "resourceType": "CodeSystem", "url": "urn:my-lab:cs:sample-quality", "name": "SampleQuality", "status": "active", "content": "complete", "concept": [] } }
  ]
}
```

Un CE qui ne connaît pas un type d'étape refuse tout le pack avec `this pack needs a newer CE`, avant d'écrire quoi que ce soit.

## Les types d'étapes

### code-system et value-set

Chacune charge une ressource FHIR dans le service de terminologie. `resource` est le CodeSystem ou le ValueSet complet, avec son `url`.

```json
{ "kind": "code-system", "resource": {
  "resourceType": "CodeSystem", "url": "urn:my-lab:cs:sample-quality", "name": "SampleQuality",
  "title": "Sample quality", "status": "active", "content": "complete",
  "concept": [ { "code": "OK", "display": "Good" }, { "code": "HEM", "display": "Haemolysed" } ] } }
```

```json
{ "kind": "value-set", "resource": {
  "resourceType": "ValueSet", "url": "urn:my-lab:vs:sample-quality", "name": "SampleQuality",
  "title": "Sample quality", "status": "active",
  "compose": { "include": [ { "system": "urn:my-lab:cs:sample-quality" } ] },
  "expansion": { "timestamp": "2026-12-01T00:00:00Z", "contains": [
    { "system": "urn:my-lab:cs:sample-quality", "code": "OK", "display": "Good" },
    { "system": "urn:my-lab:cs:sample-quality", "code": "HEM", "display": "Haemolysed" } ] } } }
```

Indiquez les codes dans `expansion.contains` en plus de `compose`. La table `terminology_codes` de l'entrepôt reçoit ses lignes uniquement depuis `expansion.contains`. Un ValueSet avec seulement `compose` n'y ajoute aucune ligne : une requête SQL ou un tableau de bord sur l'entrepôt ne trouve aucun de ses codes.

### facility-register

Charge une liste d'établissements comme registre. `url` nomme le registre, et `name` et `code` l'étiquettent. `csv` contient tout le fichier sous forme de texte.

```json
{ "kind": "facility-register", "url": "urn:my-lab:facilities", "name": "My lab's facilities", "code": "MYFAC",
  "csv": "national_code,name,region,district\nF001,Central Clinic,North,City\nF002,River Health Post,North,Riverside\n" }
```

Le fichier doit avoir une colonne `national_code` et une colonne `name`. Il peut aussi avoir `level`, `ownership`, `status`, `country`, `zone`, `region`, `district`, `council`, `ward`, `village`, `address`, `phone`, `latitude` et `longitude`. Toute autre colonne est refusée, sauf si vous la listez dans `extraColumns`. Ses valeurs sont alors gardées avec chaque ligne.

Installer une version plus récente du fichier signale les établissements qu'il ne liste plus. Elle ne les retire pas.

### link-matching

Relie au registre, par code, les codes d'établissement que vos données utilisent déjà. Placez-la après l'étape `facility-register` qu'elle nomme.

```json
{ "kind": "link-matching", "registerUrl": "urn:my-lab:facilities" }
```

### test-mappings et result-mappings

Font correspondre les codes de tests de votre laboratoire aux tests du catalogue de tests, et vos codes de résultats aux champs de résultat, par code LOINC.

```json
{ "kind": "test-mappings", "mappings": [ { "system": "urn:my-lab:tests", "code": "HB", "loinc": "718-7" } ] }
```

`result-mappings` a la même forme. Un code n'est mis en correspondance que si un test du catalogue, ou un champ de résultat, est déjà lié à ce code LOINC. Les autres codes sont ignorés et listés, et l'installation continue.

### datasets

Chaque jeu de données est un nom et un seul `SELECT` sur l'entrepôt. CE garde le résultat dans une table, `dataset.<name>`, et la reconstruit après les changements de l'entrepôt. Une requête peut alors lire la table au lieu de refaire le même travail lourd à chaque exécution.

```json
{ "kind": "datasets", "tables": [ {
  "name": "my_requests_by_month",
  "sql": "select left(authored_at, 7) as month, count(*) as requests from lab_requests group by 1",
  "indexes": [ ["month"] ] } ] }
```

Un nom compte de 3 à 48 caractères : lettres minuscules, chiffres et tirets bas, commence par une lettre, jamais deux tirets bas de suite. `indexes` est facultatif, une liste de colonnes par index. Plusieurs colonnes de date de l'entrepôt sont du texte, comme `authored_at` : utilisez des fonctions de texte, ou convertissez-les d'abord.

### custom-queries

Des requêtes enregistrées pour la page Query et pour les rapports. `file` est un fichier exporté depuis la page Query, tel quel :

```json
{ "kind": "custom-queries", "file": {
  "format": "openldr.custom-queries", "version": 1, "exportedAt": "2026-12-04T00:00:00.000Z",
  "queries": [ { "name": "Requests by month", "sql": "select month, requests from dataset.my_requests_by_month order by month", "params": [] } ] } }
```

Chaque requête a besoin de `params`, même vide. Une requête remplace la requête de même nom. Une requête sans `group` va dans un groupe de la page Query qui porte l'identifiant du pack. Une requête qui nomme un groupe le garde.

### needs, role, layout et form

Les étapes de profil. `needs` liste les plugins et les packs à installer avant. `role` crée un rôle à partir de capacités, `layout` fixe les pages qu'un rôle voit dans la barre latérale, et `form` installe un formulaire et dit qui peut l'ouvrir et le soumettre.

```json
{ "kind": "needs", "bundles": [ { "id": "lab-hello", "version": ">=0.1.0" } ] }
```

```json
{ "kind": "role", "slug": "report-reader", "name": "Report reader", "capabilities": ["reports.view", "reports.run"] }
```

```json
{ "kind": "layout", "key": "reports-desk", "name": "Reports desk", "startPage": "/reports", "pages": ["/reports"], "roles": ["report-reader"] }
```

Une étape `form` contient tout un Questionnaire FHIR, et ses règles demandent une page à elles seules. [Packs de profil](/docs/profile-packs) montre une étape `form` complète, et les règles des quatre étapes de profil.

## 2. Écrire manifest.json

```json
{
  "schemaVersion": 1,
  "type": "content-pack",
  "id": "my-pack",
  "version": "0.1.0",
  "description": "What the pack sets up.",
  "license": "UNLICENSED",
  "publisher": { "id": "my-lab", "name": "My lab", "keyFingerprint": "0000000000000000000000000000000000000000000000000000000000000000" },
  "compatibility": { "ceVersion": "*" },
  "capabilities": [],
  "payload": {
    "kind": "content-pack",
    "steps": [
      { "kind": "code-system", "label": "SampleQuality", "count": 1 }
    ]
  }
}
```

Un pack de contenu ne déclare aucune capacité et doit nommer un éditeur. L'empaquetage remplit `keyFingerprint` et l'empreinte de `pack.json`.

`payload.steps` reprend chaque étape sur une ligne, dans le même ordre que `pack.json`. L'écran d'installation affiche cette liste. CE la recalcule à partir de `pack.json`, et refuse le pack avec `step list does not match pack.json` quand les deux diffèrent.

| Étape | `label` | `count` |
| --- | --- | --- |
| `code-system`, `value-set` | Le `name` de la ressource, sinon son `url` | 1 |
| `facility-register` | Le `name` du registre | Les lignes de `csv`, sans l'en-tête ni les lignes vides |
| `link-matching` | Le `registerUrl` | 1 |
| `test-mappings` | `Test mappings` | Le nombre de correspondances |
| `result-mappings` | `Result mappings` | Le nombre de correspondances |
| `datasets` | Les noms des jeux de données, joints par `, ` | Le nombre de jeux de données |
| `custom-queries` | Les noms des requêtes, joints par `, ` | Le nombre de requêtes |
| `needs` | Les identifiants des paquets, joints par `, ` | Le nombre de paquets |
| `role` | Le `name` du rôle | Le nombre de capacités |
| `layout` | Le `name` de la disposition | Le nombre de pages |
| `form` | Le `title` du Questionnaire, sinon la `key` du formulaire | 1 |

## 3. L'empaqueter et le signer

Placez `pack.json` et `manifest.json` dans un dossier, puis :

```shell
openldr artifact pack my-pack --key keys/publisher.priv --out dist
```

`dist` contient le paquet signé : `manifest.json`, `pack.json` et `publisher.pub`.

## 4. L'essayer sur une installation de test

Connectez-vous avec `openldr login`, avec un compte qui peut gérer le marketplace. Vérifiez d'abord le pack :

```shell
openldr market install dist --dry-run
```

`--dry-run` n'écrit rien. Il liste chaque étape avec son nombre, et dit quelles correspondances seraient ignorées et pourquoi. Puis installez-le :

```shell
openldr market install dist
```

Regardez ce qu'il a créé : les requêtes sur la page Query, les jeux de données, le registre sur la page des établissements, les rôles et les dispositions.

## Quand une étape échoue

Les étapes précédentes restent installées, et le pack est marqué en échec avec le numéro de l'étape et la raison, par exemple `failed at step 8: dataset my_requests_by_month: ...`. `openldr market list` l'affiche. Corrigez le pack, empaquetez-le de nouveau, et installez de nouveau la même version.

Chaque étape peut s'exécuter deux fois sans risque. Une requête remplace la requête de même nom, un jeu de données n'est reconstruit que si sa définition a changé, et un rôle, une disposition ou un formulaire est retrouvé par sa clé.

## Mettre à jour et retirer

Une version déjà installée ne se réinstalle qu'avec `--force`. Pour une version plus récente, augmentez `version` dans `manifest.json`, empaquetez de nouveau, et lancez :

```shell
openldr market update dist
```

`openldr market remove my-pack` liste ce qu'il retirerait et ne change rien. Ajoutez `--force` pour le retirer. Retirer un pack retire ses rôles et ses dispositions. Ses formulaires, requêtes, jeux de données, systèmes de codes et registre restent.

## Le publier

Copiez le paquet dans un dossier de registre, comme pour un plugin :

```shell
openldr artifact publish dist --to registry
```

Les laboratoires qui ajoutent ce registre dans **Paramètres** peuvent installer le pack depuis **Marketplace**, ou avec `openldr market add my-pack`.

## Dépannage

**`step list does not match pack.json`.** Une ligne de `payload.steps` manque, est hors d'ordre, ou a un autre libellé ou un autre nombre. Suivez le tableau de l'étape 2.

**`invalid custom query file: queries.0.params: Required`.** Ajoutez `"params": []` à la requête.

**`the form ... could never be saved`.** Un formulaire doit être lié à une demande, ou marquer un champ comme résultat. [Packs de profil](/docs/profile-packs) montre un formulaire lié à une demande.

**`... is already installed; use --force to install again`.** Ajoutez `--force`, ou augmentez la version et utilisez `market update`.

**`this pack needs a newer CE`.** Le pack utilise un type d'étape que ce CE ne connaît pas. Mettez d'abord CE à jour.

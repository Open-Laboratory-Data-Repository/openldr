# Écrire un plugin d'import

Un plugin d'import lit la base SQL Server d'un système de laboratoire et transforme ses lignes en FHIR. CE exécute le SQL du plugin par un connecteur, parcourt les lignes page par page, et enregistre ce que le plugin renvoie. Le plugin ne voit jamais le mot de passe de la base.

Lisez d'abord [Écrire un plugin](/docs/write-a-plugin). Cette page ne couvre que ce qui change pour un plugin d'import : le manifeste, deux points d'entrée et les commandes `openldr import`.

## Ce qu'il vous faut

- Tout ce que liste [Écrire un plugin](/docs/write-a-plugin).
- Une base SQL Server à lire, et un compte qui peut seulement la lire.
- Le droit de gérer les connecteurs et de lancer l'ingestion sur votre CE. [Connexion du CLI et clés d'accès](/docs/cli-access) dit qui peut lancer `import start`.

## Déroulement d'un import

1. CE appelle une fois le point d'entrée `queries` du plugin. Il renvoie une requête de clés et jusqu'à 12 requêtes de détail.
2. CE exécute la requête de clés. Elle renvoie la page de clés suivante, une clé par enregistrement source.
3. CE exécute chaque requête de détail pour les clés de cette page.
4. CE appelle le point d'entrée `map` du plugin avec les clés et les lignes. Il renvoie des ressources FHIR pour chaque clé.
5. CE enregistre les ressources de chaque clé séparément. Un enregistrement en échec n'échoue donc que lui-même.
6. CE passe à la page suivante, après la dernière clé lue, jusqu'à ce que la requête de clés ne renvoie plus rien.

CE retient la dernière clé lue. Un import arrêté ou en échec reprend à partir de là avec `openldr import resume`.

## 1. Créer le squelette du plugin

```shell
openldr artifact new plugin lab-import --publisher-id my-lab --sdk-git https://github.com/Open-Laboratory-Data-Repository/openldr
```

C'est le même squelette que pour un plugin convertisseur. Remplacez la fonction de départ `convert` de `src/lib.rs` par les deux points d'entrée ci-dessous.

Gardez les 64 zéros de `publisher.keyFingerprint`. `artifact pack` y écrit l'empreinte de votre clé. Sans ce champ, `artifact build` échoue avec `publisher.keyFingerprint: Required`.

## 2. Déclarer l'import dans le manifeste

Modifiez `capabilities` et `payload` dans `manifest.json` :

```json
"capabilities": [
  { "kind": "host:import" },
  { "kind": "emit-fhir", "resourceTypes": ["Patient", "ServiceRequest", "Specimen", "DiagnosticReport", "Observation"] }
],
"payload": {
  "kind": "plugin",
  "wasmSha256": "0000000000000000000000000000000000000000000000000000000000000000",
  "entrypoints": ["queries", "map"],
  "wasi": true,
  "importSource": {
    "connectorTypes": ["microsoft-sql"],
    "entrypoints": { "queries": "queries", "map": "map" },
    "sourceSystem": "lab-system"
  }
}
```

| Champ | Ce qu'il fait |
| --- | --- |
| `host:import` | Permet au plugin de mener un import. Un manifeste avec `importSource` en a besoin. |
| `emit-fhir` | Les types de ressources que `map` peut renvoyer. CE met en échec un enregistrement avec un autre type. |
| `payload.entrypoints` | Toutes les fonctions exportées par le plugin. Chaque nom de `importSource.entrypoints` doit figurer dans cette liste. |
| `connectorTypes` | Les types de connecteurs pour lesquels le SQL est écrit. Seul `microsoft-sql` est accepté. |
| `importSource.entrypoints` | La fonction exportée qui sert de `queries`, et celle qui sert de `map`. Donnez les deux. |
| `sourceSystem` | Enregistré sur chaque enregistrement comme son système source. Sans lui, CE utilise l'identifiant du plugin. |

## 3. Écrire le point d'entrée queries

`queries` reçoit `{ "options": { ... } }` et renvoie le SQL en JSON :

```json
{
  "keyQuery": { "sql": "SELECT TOP ({{limit}}) CAST(RequestID AS varchar(20)) AS k FROM dbo.Requests WHERE RequestID > CAST({{after}} AS int) ORDER BY RequestID" },
  "detailQueries": [
    { "name": "results", "sql": "SELECT CAST(RequestID AS varchar(20)) AS k, TestCode, Result, Units, ResultDate FROM dbo.Results WHERE RequestID IN ({{keys}})" }
  ]
}
```

Règles du SQL :

- Chaque instruction est un seul `SELECT`. CE refuse tout le reste avant d'ouvrir une connexion.
- Chaque instruction fait au plus 20 000 caractères. Le nom d'une requête de détail utilise lettres, chiffres et `_`, jusqu'à 40 caractères.
- La requête de clés renvoie une clé par enregistrement source dans sa première colonne, dans l'ordre des clés. Mettez-y `TOP ({{limit}})` et `> {{after}}`.
- Une clé est en ASCII imprimable et fait au plus 200 caractères.
- Chaque requête de détail lit les lignes d'une page avec `IN ({{keys}})`.

CE remplit lui-même les jetons :

| Jeton | Ce que CE y met |
| --- | --- |
| `{{limit}}` | La taille de page, un nombre. |
| `{{after}}` | La dernière clé lue, en chaîne entre guillemets. Sur la première page, c'est `''`. |
| `{{keys}}` | Les clés de la page, chacune en chaîne entre guillemets, séparées par des virgules. |

`{{after}}` est toujours une chaîne. Si votre clé est un nombre, convertissez-la comme dans l'exemple. Dans SQL Server, `CAST('' AS int)` vaut 0, donc la première page part de la plus petite clé.

Ne mettez pas de guillemets autour d'un jeton, ni de jeton dans un commentaire. CE refuse le SQL.

## 4. Écrire le point d'entrée map

`map` reçoit une page :

```json
{
  "keys": ["1001", "1002"],
  "rows": { "results": [ { "k": "1001", "TestCode": "HB", "Result": "12.1", "Units": "g/dL", "ResultDate": "2026-11-03T14:05:30.250" } ] },
  "options": {}
}
```

`rows` contient les lignes de chaque requête de détail, sous son nom. Toutes les lignes de la page arrivent ensemble. Mettez donc la clé dans la première colonne de chaque requête de détail, et regroupez les lignes par clé.

Il renvoie un groupe par clé :

```json
{
  "groups": [
    { "key": "1001", "resources": [ { "resourceType": "Patient", "id": "..." } ] },
    { "key": "1002", "error": "MISSING_RESULT_DATE" }
  ]
}
```

- Un groupe avec `resources` est enregistré. Un groupe avec `error` est noté comme un échec.
- Écrivez `error` comme un code en majuscules, chiffres et `_`, par exemple `MISSING_RESULT_DATE`. CE note tout autre texte comme `MAPPING_FAILED`. Ainsi, une erreur ne recopie jamais de données de patient dans le journal.
- Une clé sans groupe échoue avec `NO_GROUP`.
- Les dates arrivent telles qu'écrites dans la source, sans fuseau horaire. Ajoutez le décalage du serveur du laboratoire avant d'écrire une date et heure FHIR.

### Options

Un import peut passer des options aux deux points d'entrée, par exemple le fuseau horaire du laboratoire. `queries` et `map` les reçoivent sous `options`. Un import accepte jusqu'à 20 options. Un nom utilise lettres, chiffres et `_`, jusqu'à 40 caractères. Une valeur fait au plus 500 caractères.

## 5. Compiler, empaqueter et installer

Compilez, empaquetez et publiez comme aux étapes 3, 5 et 6 de [Écrire un plugin](/docs/write-a-plugin). `artifact test` appelle une fonction `convert`, il ne s'applique donc pas à un plugin d'import. Faites plutôt un essai à blanc, ci-dessous.

## 6. Connecter la base

Ajoutez la base dans Studio, sous **Paramètres**, **Connecteurs**, avec le type **Microsoft SQL**. CE garde le mot de passe. [Diagnostiquer les connexions](/docs/connector-diagnose) aide quand la connexion échoue.

Autorisez ensuite le plugin à la lire. Prenez l'identifiant du connecteur dans `openldr connectors list` :

```shell
openldr import allow lab-import <connector-id>
```

`openldr import allowed lab-import` liste les connecteurs que le plugin peut lire. `openldr import revoke` retire l'accès.

## 7. Lancer un import

Essayez d'abord quelques enregistrements, sans rien enregistrer :

```shell
openldr import start --plugin lab-import --connector <connector-id> --limit 50 --dry-run
```

Un essai à blanc lit et transforme les enregistrements, et les compte. Il n'enregistre rien. Quand les comptes semblent justes, lancez l'import pour de bon :

```shell
openldr import start --plugin lab-import --connector <connector-id> --option tz=+02:00
```

| Option | Ce qu'elle fait |
| --- | --- |
| `--option name=value` | Passe une option au plugin. Répétez-la pour en passer plusieurs. |
| `--limit <n>` | S'arrête après ce nombre d'enregistrements source. |
| `--page-size <n>` | Enregistrements source par page, de 1 à 2000. 500 par défaut. |
| `--dry-run` | Lit et transforme, n'enregistre rien. |
| `--json` | Affiche du JSON. |

La commande attend la fin de l'import et affiche sa progression : l'identifiant de l'import, son statut, puis `keys`, `imported`, `failed` et `resources`. Elle ne sort avec le code 0 que si l'import se termine sans aucun enregistrement en échec.

Ctrl+C arrête l'import à la page suivante. Reprenez plus tard avec :

```shell
openldr import resume lab-import <run-id>
```

`openldr import status lab-import` liste tous les imports du plugin. `openldr import stop lab-import <run-id>` arrête un import depuis un autre terminal.

## 8. Lire les échecs

```shell
openldr import failures lab-import <run-id>
```

La commande liste chaque clé source en échec avec son code d'erreur. La clé peut être un numéro de laboratoire : traitez la liste comme des données de patient.

| Code | Signification |
| --- | --- |
| `NO_GROUP` | `map` n'a renvoyé aucun groupe pour la clé. |
| `MAPPING_FAILED` | `map` a renvoyé une erreur qui n'était pas un simple code. |
| `RESOURCE_TYPE_NOT_ALLOWED` | `map` a renvoyé un type que la capacité `emit-fhir` ne liste pas. |
| `SAVE_FAILED` | CE n'a pas pu enregistrer les ressources. |
| `SOURCE_TIMEOUT` | La source a dépassé le délai trois fois sur cette seule clé, même lue seule. CE l'a passée. |
| Votre propre code | L'`error` renvoyée par votre `map`. |

## 9. Vérifier l'entrepôt

Les rapports et les tableaux de bord lisent l'entrepôt d'analyse, qui rattrape son retard après un import. Vérifiez ce retard :

```shell
openldr db warehouse-status
```

Un gros import peut le laisser en retard un moment.

## Dépannage

**`payload.importSource requires the host:import capability`.** Ajoutez `{ "kind": "host:import" }` à `capabilities`.

**`import entrypoint 'map' is not in payload.entrypoints`.** Listez aussi dans `payload.entrypoints` chaque fonction nommée dans `importSource.entrypoints`.

**`publisher.keyFingerprint: Required`.** Remettez les 64 zéros écrits par le squelette. Pack y met la vraie valeur.

**`import SQL has a token inside quotes, a comment or a quoted name`.** Retirez les guillemets autour du jeton. CE ajoute les siens.

**Tous les enregistrements échouent avec `NO_GROUP`.** Vérifiez que la `key` de chaque groupe correspond exactement à la clé envoyée par CE, en chaîne.

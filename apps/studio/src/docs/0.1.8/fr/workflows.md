# Flux de travail

Créez un workflow lorsque vous devez recevoir, vérifier, transformer, stocker ou livrer des données dans OpenLDR. Un nœud est une étape. Les lignes relient la sortie d'un nœud à l'entrée d'un autre.

Utilisez vos propres enregistrements et requêtes de rapport. Aucun jeu de données de documentation n'est nécessaire. Les images utilisent une installation de test distincte. Des fichiers fictifs facultatifs sont proposés à la fin.

**Voir les flux de travail** ouvre les définitions et exécutions. **Modifier les flux de travail** les crée et les modifie. **Exécuter des flux de travail** lance les exécutions manuelles. **Gérer les secrets des flux de travail** modifie les identifiants webhook.

Le workflow fourni **Ingest** traite aussi les soumissions Formulaires. Sur une nouvelle installation, il fait passer ce qu'il reçoit par [Mapper vers FHIR](/docs/map-to-fhir). Gardez-le activé. Le modifier affecte chaque émetteur utilisant son webhook. Remplacez un secret seulement lorsque vous êtes prêt à mettre ces émetteurs à jour.

## Envoyer une ligne d'essai au workflow Ingest fourni

Vous pouvez utiliser **Ingest** sans créer de workflow ni connaître FHIR. FHIR est le format standard des enregistrements utilisé par OpenLDR. Sur une nouvelle installation, les étapes sont **Ingest received**, **Mapper vers FHIR**, **Persist store**, **Log persisted** et **Log held**. Mapper vers FHIR transforme vos champs en patient, prélèvement, demande et résultat liés. Persist store enregistre ces données. Journal held consigne chaque ligne non mappée, avec sa raison.

Utilisez la ligne fictive ci-dessous sur une installation de test. Gardez le workflow existant activé. Une ancienne installation peut avoir un autre graphe. Ne réinitialisez pas un workflow opérationnel pour essayer cet exemple.

1. Ouvrez **Flux de travail** dans le menu principal et sélectionnez **Ingest**.
2. Sélectionnez **Ingest received**, puis l'engrenage **Configurer** au-dessus.
3. Copiez **URL**. Le chemin fourni est `/api/workflows/hooks/ingest`.
4. Demandez le secret enregistré à votre administrateur. Il ne peut pas être affiché. La tâche de configuration du secret Ingest ci-dessous explique son remplacement si nécessaire.
5. Remplacez l'URL et `YOUR_SECRET` ci-dessous, puis exécutez la commande dans votre terminal.
6. Ouvrez **Historique** dans la barre du workflow et sélectionnez la nouvelle exécution.

```shell
curl -i -X POST 'https://your-host/api/workflows/hooks/ingest' \
  -H 'Content-Type: application/json' \
  -H 'X-Webhook-Token: YOUR_SECRET' \
  --data-binary '{
    "patient_no": "DOCS-INGEST-001",
    "patient_system": "urn:example:lab:patients",
    "first_name": "Docs",
    "surname": "Example",
    "sample_no": "DOCS-SAMPLE-001",
    "collected": "2026-11-18T09:00:00+02:00",
    "test_code": "DEMO-TEST",
    "result": 14.9,
    "unit": "g/dL"
  }'
```

**Résultat attendu :** le message apparaît dans History. Sans mappage enregistré correspondant, Map to FHIR retient la ligne et rien n'est stocké. L'exécution affiche quand même **Terminé**, avec une ligne retenue. Le webhook répond HTTP 200 avec `held: 1`, la raison `no mapping for this shape` et un `message`. Cette exécution fournit l'échantillon pour la tâche suivante. Envoyez seulement la ligne ci-dessus. Le webhook la place sous `body`.

Vous envoyez déjà du FHIR ? Ingest accepte les enregistrements FHIR pris en charge sans mappage des champs source. Pour vos propres noms de champs, continuez ci-dessous.

## Mapper la ligne d'essai

Choisissez vos champs source à côté des libellés de laboratoire. Vous n'avez pas à saisir de chemins FHIR.

1. Fermez Historique si ce panneau est ouvert.
2. Sélectionnez **Mapper vers FHIR**, puis **Configurer**.
3. Vérifiez que **Chemin source** vaut `body` et que la **Cible** est le résultat de laboratoire.
4. Ouvrez **Actions du nœud**, les points près du titre, puis **Ouvrir le mappage**.
5. Ouvrez **Actions du mappage**, les points en haut à droite, puis **Utiliser la dernière exécution enregistrée**.
6. Choisissez les champs ci-dessous sous **Depuis vos données**. Gardez **Aucune règle** pour leurs règles.
7. Laissez les autres champs **Non mappé**.
8. Ouvrez **Actions du mappage** et sélectionnez **Tester**.

| Destination | Depuis vos données |
|-------------|--------------------|
| Identifiant patient | `patient_no` |
| Système de l'identifiant patient | `patient_system` |
| Prénom | `first_name` |
| Nom de famille | `surname` |
| Date de prélèvement | `collected` |
| Numéro d'échantillon | `sample_no` |
| Examen | `test_code` |
| Résultat (nombre) | `result` |
| Unité | `unit` |

**Résultat attendu :** les trois champs obligatoires sont mappés et la première ligne passe. Tester prévisualise la conversion sans stocker d'enregistrements. [Mapper vers FHIR](/docs/map-to-fhir) explique les règles, les listes et les aperçus des enregistrements générés.

## Enregistrer le mappage et renvoyer la ligne

1. Ouvrez **Actions du mappage** et sélectionnez **Enregistrer**.
2. Fermez le panneau de mappage.
3. Sélectionnez **Enregistrer** dans la barre du workflow.
4. Lisez l'avertissement du workflow système et sélectionnez **Enregistrer quand même** pour cette modification voulue.
5. Envoyez à nouveau la même commande curl.
6. Ouvrez **Historique** et choisissez la nouvelle exécution selon son heure.
7. Sélectionnez **Persist store** pour consulter sa sortie enregistrée.

**Résultat attendu :** la nouvelle exécution affiche **Terminé**, une ligne mappée, aucune ligne retenue et quatre enregistrements stockés. Renvoyer cette même ligne met à jour les mêmes enregistrements. Cela n'ajoute ni patient ni résultat.

## Retrouver les enregistrements d'essai stockés

1. Ouvrez **Patients** dans le menu principal.
2. Saisissez `Docs Example` dans **Rechercher un nom ou un identifiant**.
3. Sélectionnez le patient et consultez **Identifiants** et **Demandes** dans sa fiche.
4. Ouvrez **Tableau de bord** dans le menu principal.
5. Choisissez **Lab Overview (Sample)** dans le sélecteur de tableau de bord, si disponible.
6. Sélectionnez **Actualiser** et recherchez `DEMO-TEST` dans **Recent Orders**.

**Résultat attendu :** le patient a un identifiant et une demande avec un résultat. Le tableau de bord peut afficher la demande sous son nom d'examen. Une cellule Identifiers vide dans la liste des patients ne signifie pas que la fiche est vide.

La ligne d'essai a une date de prélèvement mais aucune date de demande. Effacez le filtre Period du tableau de bord pour la chercher. Un tableau peut montrer seulement ses examens les plus fréquents. Une nouvelle demande peut donc être absente de **Orders by Test**. Vérifiez d'abord le stockage dans Historique et la fiche du patient.

Si Mapper vers FHIR retient une ligne, consultez cette étape dans Historique pour en connaître la raison. Une structure source inconnue demande un mappage enregistré. Un identifiant patient manquant demande des données corrigées. Dans Ingest fourni, **retenus** mène à **Log held**. Les bonnes lignes d'un message sont stockées, et chaque ligne retenue est consignée avec sa raison. Les lignes retenues ne sont pas stockées. Corrigez les données ou le mappage, puis renvoyez ces lignes. [Mapper vers FHIR](/docs/map-to-fhir) explique les raisons, et comment refuser tout le message dès qu'une ligne est retenue.

## Trouver un workflow

Ouvrez une définition existante avant de l'inspecter ou de la modifier.

### 1. Ouvrir Flux de travail

Sélectionnez **Flux de travail** dans le menu principal.

![Ouvrez Flux de travail depuis le menu principal.](workflows-guide-open-page.png)

### 2. Trouver le workflow

Utilisez **Rechercher des flux** pour filtrer les noms. Effacez la recherche pour retrouver toute la liste.

![La recherche filtre les noms des workflows.](workflows-guide-search.png)

### 3. Ouvrir sa ligne

Sélectionnez le nom du workflow. Cet exemple ouvre le workflow fourni **Ingest**.

![Ouvrez le workflow fourni Ingest.](workflows-guide-ingest-row.png)

### 4. Ajuster le canevas

Sélectionnez **Fit View** en bas à gauche. Utilisez plus et moins pour zoomer. Pan déplace le canevas. Select trace une zone de sélection.

![Fit Afficher affiche les nœuds dans le canevas.](workflows-guide-fit.png)

## Définir le secret webhook d'Ingest

Effectuez cette tâche lorsqu'un émetteur autorisé a besoin d'un identifiant à copier. Un secret enregistré ne peut pas être révélé. Coordonnez d'abord son remplacement avec les émetteurs.

### 1. Sélectionner Ingest received

Sélectionnez le premier nœud, **Ingest received**.

![Sélectionnez le déclencheur webhook Ingest received.](workflows-guide-trigger.png)

### 2. Ouvrir ses paramètres

Sélectionnez l'engrenage **Configurer** au-dessus du nœud sélectionné.

![Configurer ouvre les paramètres du nœud sélectionné.](workflows-guide-configure.png)

### 3. Générer un nouveau secret

Sous **Secret**, sélectionnez **Remplacer le secret**. Une valeur non enregistrée propose plutôt **Régénérer**.

![Remplacer le secret génère une valeur à copier avant l'enregistrement.](workflows-guide-replace-secret.png)

### 4. Copier la nouvelle valeur

Copiez le nouveau secret et gardez-le avec les identifiants de l'émetteur. URL et En-tête indiquent où et comment l'envoyer.

![Copiez le nouveau secret avant l'enregistrement. La valeur enregistrée ne peut pas être révélée.](workflows-guide-copy-secret.png)

### 5. Enregistrer le workflow

Sélectionnez **Enregistrer** dans la barre d'outils.

![Enregistrer enregistre le workflow et son nouveau secret.](workflows-guide-save.png)

### 6. Confirmer la modification système

Lisez l'avertissement du workflow système, puis sélectionnez **Enregistrer quand même** si vous souhaitez cette modification.

![Les workflows système exigent une confirmation explicite Enregistrer quand même.](workflows-guide-confirm-save.png)

**Résultat attendu :** le message Flux enregistré confirme l'écriture. Les émetteurs doivent utiliser le nouveau secret enregistré.

![Le message Flux enregistré confirme cette écriture.](workflows-guide-saved.png)

## Lire une exécution et son reçu webhook

Effectuez cette tâche après un envoi de données. Vous pouvez aussi consulter les exécutions existantes sans nouvel envoi. L'exemple est une vraie exécution webhook contenant un patient fictif.

### 1. Ouvrir Historique

Dans le canevas, sélectionnez **Historique**.

![Historique liste les exécutions réelles et les reçus webhook acceptés.](workflows-guide-history.png)

### 2. Choisir l'exécution

Dans **Exécutions**, sélectionnez la ligne correspondant à la source et à l'heure recherchées.

![Sélectionnez l'exécution webhook terminée.](workflows-guide-run-row.png)

### 3. Lire le résultat

Vérifiez Terminé ou Échoué, puis le statut de chaque nœud. Les images viennent d'une installation créée avant Mapper vers FHIR. Là, Valider le formulaire est ignoré, car la branche FHIR a traité le Bundle. Sur une nouvelle installation, le Bundle passe plutôt par **Mapper vers FHIR**. Terminé veut dire qu'aucune étape n'a échoué. Une étape qui n'a pas tourné apparaît comme skipped. Terminé ne veut pas dire que chaque ligne a été stockée. Quand Mapper vers FHIR a mis des lignes en attente, la ligne du run montre un nombre comme **3 en attente** à côté de Terminé, et l'en-tête du run montre combien de lignes ont été mappées et mises en attente, et combien d'enregistrements ont été stockés. Les lignes mises en attente dans une boucle comptent aussi, même quand un passage suivant de la boucle échoue. Une étape ignorée montre son nom.

![L'exécution terminée montre la branche ayant traité ce Bundle.](workflows-guide-run-result.png)

### 4. Choisir un nœud

Sélectionnez une ligne de nœud pour voir ses données reçues et produites. L'exemple sélectionne **Persist store**.

![Sélectionnez l'exécution d'un nœud pour consulter ses données.](workflows-guide-run-node.png)

### 5. Inspecter sa sortie

Sélectionnez **Sortie**. Utilisez **Résultat** ou **Journaux** pour les autres détails enregistrés. La réussite d'un nœud de stockage ne prouve pas qu'un destinataire en aval a lu les données.

![Sortie contient les données transmises par le nœud sélectionné.](workflows-guide-run-output.png)

### 6. Inspecter la requête acceptée

Sélectionnez **Reçus webhook**. Rapprochez l'identifiant de requête et le statut de la réponse à l'émetteur. Un reçu en attente ou en cours n'est pas une exécution terminée.

![Reçus webhook montre la requête acceptée et son statut final.](workflows-guide-receipts.png)

**Résultat attendu :** vous distinguez la requête webhook acceptée de l'exécution du workflow et des résultats de ses nœuds.

## Construire un workflow de comptage de l'entrepôt

Utilisez ce petit workflow en lecture seule pour apprendre le canevas. Il compte les demandes déjà dans l'entrepôt. Zéro est un résultat valide. Aucun jeu de données ni connecteur de base n'est nécessaire.

### 1. Ouvrir Actions sur les flux

Revenez à la liste Flux de travail et ouvrez les points **Actions sur les flux**.

![Ouvrez Actions sur les flux pour créer ou importer.](workflows-guide-list-actions.png)

### 2. Choisir Nouveau

Sélectionnez **Nouveau**.

![Nouveau ouvre un canevas vide.](workflows-guide-new.png)

### 3. Nommer le workflow

Définissez un nom utile dans **Nom du flux**. L'exemple utilise `Warehouse row count`.

![Nommez le workflow avant de l'enregistrer.](workflows-guide-name.png)

### 4. Trouver Déclencheur manuel

Dans **Bibliothèque de nœuds**, recherchez `Déclencheur manuel`.

![Recherchez Déclencheur manuel dans la bibliothèque de nœuds.](workflows-guide-find-manual.png)

### 5. Ajouter le déclencheur

Glissez **Déclencheur manuel** sur une zone vide du canevas.

![Glissez Déclencheur manuel sur le canevas.](workflows-guide-manual-card.png)

### 6. Ajouter Requête SQL

Recherchez `Requête SQL` et glissez-le à côté du déclencheur. Effacez ensuite la recherche de la bibliothèque.

![Glissez Requête SQL à droite du déclencheur.](workflows-guide-sql-card.png)

### 7. Relier les nœuds

Glissez le point à droite de **Déclencheur manuel** vers celui à gauche de **Requête SQL**. Vérifiez qu'une ligne les relie.

![Reliez la sortie droite du déclencheur à l'entrée gauche de Requête SQL.](workflows-guide-connect.png)

## Configurer et exécuter le comptage

Continuez avec les deux nœuds reliés. Cette requête en lecture seule compte les demandes déjà présentes dans l'entrepôt. Votre nombre peut différer de l'exemple.

### 1. Saisir la requête

Sélectionnez **Requête SQL**, puis son engrenage **Configurer**. Dans **SQL (SELECT uniquement)**, saisissez `SELECT COUNT(*) AS requests FROM lab_requests`. Cette requête lit le schéma de rapport.

![Utilisez une requête en lecture seule sur le schéma de rapport.](workflows-guide-sql.png)

### 2. Enregistrer la définition

Sélectionnez **Enregistrer**.

![Enregistrer crée le workflow nommé.](workflows-guide-save-new.png)

### 3. Préparer l'exécution

Sélectionnez **Exécuter**. Le déclencheur manuel attend votre prochaine action.

![Exécuter prépare le déclencheur manuel.](workflows-guide-run.png)

### 4. Lancer le déclencheur

Sélectionnez le bouton de lecture **Cliquer pour exécuter** sur **Déclencheur manuel**.

![Sélectionnez le bouton de lecture du déclencheur manuel pour lancer l'exécution.](workflows-guide-fire-trigger.png)

### 5. Lire le nombre

Après Completed, ouvrez **Requête SQL** et sélectionnez **Sortie**. Lisez la valeur `requests`. Votre nombre peut différer de l'image.

![La sortie contient le nombre actuel de demandes, qui peut être nul.](workflows-guide-sql-output.png)

**Résultat attendu :** l'exécution termine en deux étapes et produit un élément contenant le nombre actuel de demandes.

![Une exécution réussie se termine par Completed.](workflows-guide-completed.png)

## Exporter une définition de workflow

Conservez ainsi une copie portable d'une définition. Les définitions exportées peuvent contenir de la configuration. Examinez-les avant de les partager.

### 1. Ouvrir les actions de la ligne

Revenez à la liste et ouvrez les points de la ligne du workflow.

![Chaque ligne de workflow a son propre menu d'actions.](workflows-guide-row-actions.png)

### 2. Choisir Exporter

Sélectionnez **Exporter**. Le navigateur télécharge un fichier `.workflow.json`. Le menu d'actions de la liste propose Importer pour ce format.

![Exporter télécharge la définition du workflow en JSON.](workflows-guide-export.png)

**Résultat attendu :** vous avez une copie JSON de la définition. Exporter n'exécute pas le workflow.

## Créer une copie distincte

Utilisez Dupliquer avant d'expérimenter avec un workflow personnalisé enregistré. La copie a sa propre définition.

### 1. Ouvrir les actions de la ligne

Ouvrez les points à côté du workflow à copier.

![Chaque ligne de workflow a son propre menu d'actions.](workflows-guide-row-actions.png)

### 2. Choisir Dupliquer

Sélectionnez **Dupliquer**. Une nouvelle ligne se termine par **(copy)**. Ouvrez-la avant de modifier.

La copie démarre **Désactivé**, avec un nouveau secret de webhook, et ne reçoit donc jamais les messages de l'original. Pour l'utiliser, changez son chemin de webhook et enregistrez, puis ouvrez les points à côté dans la liste et sélectionnez **Activer**. L'enregistrement garde un flux de travail activé ou désactivé comme il l'était. **Désactiver**, dans le même menu, le désactive. Deux workflows activés ne peuvent pas partager un chemin de webhook : l'enregistrement du second est refusé, et le message nomme le premier.

![Dupliquer crée une copie distincte du workflow.](workflows-guide-duplicate.png)

**Résultat attendu :** l'original et la copie apparaissent séparément. La copie affiche **Désactivé**.

![La copie distincte a sa propre ligne.](workflows-guide-duplicate-result.png)

## Retirer un workflow personnalisé

Effectuez cette tâche seulement si la définition est devenue inutile. Supprimer retire définitivement le workflow personnalisé sélectionné. L'exemple retire la copie temporaire.

### 1. Choisir Supprimer

Ouvrez les points de la ligne du workflow personnalisé et sélectionnez **Supprimer**.

![Supprimer est disponible pour les workflows personnalisés.](workflows-guide-delete.png)

### 2. Confirmer le workflow nommé

Lisez le nom dans la confirmation. Sélectionnez **Supprimer** uniquement pour la définition à retirer.

![Confirmez uniquement la copie de workflow personnalisé à retirer.](workflows-guide-delete-confirm.png)

**Résultat attendu :** la copie disparaît et l'original reste présent.

![Le workflow original reste présent après la suppression de sa copie.](workflows-guide-delete-result.png)

## Importer une définition exportée

Ajoutez ainsi un workflow depuis un fichier JSON exporté. Vérifiez la configuration avant d'exécuter une définition importée.

### 1. Ouvrir Actions sur les flux

Ouvrez les points au-dessus de la liste des workflows.

![Ouvrez Actions sur les flux pour créer ou importer.](workflows-guide-list-actions.png)

### 2. Choisir Importer et un fichier

Sélectionnez **Importer**, puis le fichier `.workflow.json` exporté dans le sélecteur de fichiers.

Des exemples à importer se trouvent dans [examples/workflows](https://github.com/Open-Laboratory-Data-Repository/openldr/tree/v{{version}}/examples/workflows).

![Importer lit une définition précédemment exportée.](workflows-guide-import.png)

Un import ne reprend pas les secrets enregistrés dans cette installation, car chacun appartient au workflow d'origine. Si le fichier en contenait, le workflow est importé **Désactivé** et un message nomme ce qui a été retiré : un secret de webhook, des en-têtes d'authentification HTTP, ou les deux. Ouvrez le workflow, définissez-les à nouveau (un secret de webhook comme dans Définir le secret webhook d'Ingest), enregistrez, puis choisissez **Activer** dans son menu.

**Résultat attendu :** le workflow personnalisé importé apparaît dans la liste. Importer ne l'exécute pas.

![Importer ajoute une autre définition personnalisée sans l'exécuter.](workflows-guide-import-result.png)

## Trouver les workflows sur un téléphone

Utilisez la liste des workflows sur un téléphone. Construisez et configurez les workflows du canevas sur un écran plus grand.

### 1. Rechercher dans la liste

Utilisez **Rechercher des flux** pour trouver la définition enregistrée.

![Recherchez les workflows sur un téléphone.](workflows-guide-phone-search.png)

### 2. Ouvrir le workflow

Sélectionnez son nom. Utilisez Historique pour ses exécutions. Un grand écran convient mieux à l'édition du canevas.

![Ouvrez un workflow existant depuis sa ligne.](workflows-guide-phone-open.png)

## Envoyer votre propre contenu webhook

Utilisez l'URL des paramètres webhook. Utilisez HTTPS hors d'une installation de test locale. Envoyez le secret enregistré uniquement dans `X-Webhook-Token`. Utilisez une entrée acceptée par le workflow, comme un Bundle FHIR pour Ingest.

Depuis le dossier d'installation, placez le contenu approuvé dans `data/your-payload.json`. Remplacez l'hôte et le secret ci-dessous. Lisez [Commencer ici](/docs/start-here) pour les emplacements des commandes installées et de développement.

```shell
curl -X POST https://your-host/api/workflows/hooks/ingest \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Token: YOUR_SECRET" \
  -H "Idempotency-Key: sender-request-123" \
  -d @data/your-payload.json
```

Pour envoyer du FHIR en XML, utilisez `Content-Type: application/fhir+xml` et envoyez le fichier avec `--data-binary @data/your-payload.xml`. OpenLDR le transforme en JSON FHIR avant l'exécution du workflow, donc chaque nœud voit le même JSON qu'un émetteur JSON. Il lit un Bundle et les types de ressource qu'OpenLDR stocke : Patient, Specimen, ServiceRequest, Observation, DiagnosticReport, Encounter, Location, Organization et Practitioner. Un XML qui n'est pas du FHIR reçoit HTTP 415, et un XML mal formé reçoit HTTP 400. Dans les deux cas, rien ne s'exécute.

Une réponse terminée contient `ok`, `runId` et `correlationId`. Une réponse 202 signifie accepté, avec un identifiant de requête et une URL de suivi. Consultez cette URL avec le jeton actuel. Respectez Retry-After. Réutilisez la même clé d'idempotence et une entrée identique pour une nouvelle tentative. Une entrée différente avec la même clé retourne 409.

Sur une nouvelle installation, **Ingest** stocke les parties d'un message qu'il sait mapper et retient le reste. Les parties retenues ne sont pas stockées. Elles vont vers l'étape **Log held** avec leur raison. Le webhook répond quand même HTTP 200, et ajoute `held`, `heldReasons` et un `message` qui dit combien ont été retenues. Une saisie de formulaire avec une partie retenue est refusée, avec ses raisons. Historique montre chaque raison sur le nœud **Mapper vers FHIR**.

## Fichiers fictifs facultatifs d'exercice

Utilisez-les uniquement sur une installation de test. [Téléchargez un Bundle avec un patient fictif](https://openldr.online/docs-samples/user-guide/workflows/example-patient.json) pour pratiquer le webhook. Enregistrez-le dans `data/your-payload.json` du dossier d'installation, par exemple `~/Downloads/openldr_ce` ou `C:\openldr_ce`. Utilisez la commande précédente avec votre hôte et jeton de test.

[Téléchargez le workflow de comptage à deux nœuds](https://openldr.online/docs-samples/user-guide/workflows/warehouse-row-count.workflow.json). Importez-le par Actions sur les flux si vous voulez une référence après votre propre construction. Aucun fichier n'est nécessaire au fonctionnement normal.

## Choisir d'autres nœuds

**Bibliothèque de nœuds** regroupe déclencheurs, bases de données, communication, fichiers et transformations. Recherchez par nom du nœud. Une entrée grise **Bientôt disponible** ne peut pas s'exécuter.

Utilisez Postgres, MySQL ou Microsoft SQL avec un connecteur correspondant activé. Requête SQL lit directement le schéma de rapport. Charger un jeu de données lit les lignes enregistrées d'un workflow. Matérialiser un jeu de données remplace les lignes sous un nom de jeu de données.

Utilisez Modifier les champs, Filtrer, Aiguillage, Pivoter ou Fusionner pour transformer les éléments. La plupart des réglages textuels lisent l'élément entrant avec `{{ $json.fieldName }}`. Adaptez les noms des champs à l'entrée réellement inspectée.

Les étapes de fichier et de livraison nécessitent leur propre configuration. [Rapports planifiés](/docs/report-pipeline) décrit les jeux de données et modèles Excel. Configurez un connecteur de messagerie approuvé avant d'ajouter une livraison.

## Traiter les requêtes webhook interrompues

Historique montre les reçus séparément des exécutions. Le travail en attente peut reprendre après redémarrage. Désactiver, supprimer ou modifier un workflow peut annuler ce travail. Interrompue signifie que le résultat est inconnu.

OpenLDR ne rejoue pas automatiquement le travail commencé. Vérifiez l'arrêt du premier traitement et rapprochez les effets externes avant d'utiliser une nouvelle clé de requête. Une connexion en échec ne prouve pas qu'aucun traitement n'a eu lieu. Les reçus restent après suppression du workflow.

Utilisez `./openldr` dans votre dossier installé sous Linux ou macOS, `.\openldr.ps1` sous Windows, ou `pnpm openldr` dans une copie de développement. Lancez la commande depuis votre dossier `openldr_ce`. [Start here](/docs/start-here) explique le lanceur et les chemins.

```shell
./openldr workflows receipts list WORKFLOW_ID --limit 25 --offset 0 --json
./openldr workflows receipts show REQUEST_ID --json
```

Pour essayer les mappages enregistrés d'un nœud Mapper vers FHIR sur un fichier, lancez `workflows map-test`. La commande ne stocke rien. Enregistrez d'abord le workflow, car la commande lit le nœud enregistré. Dans le workflow fourni Ingest, l'identifiant du nœud est `map-1`.

```shell
./openldr workflows map-test wf-ingest map-1 data/your-rows.csv
```

Pour activer ou désactiver un flux de travail en ligne de commande, lancez `workflows enable` ou `workflows disable` avec son id. Seul cela change, comme avec **Activer** et **Désactiver** dans la liste. L'activation est refusée quand un autre flux de travail activé utilise son chemin de webhook. Un webhook et une planification suivent tout de suite. Redémarrez le serveur pour que les écouteurs, l'ingestion et les déclencheurs d'événements suivent.

```shell
./openldr workflows disable WORKFLOW_ID
./openldr workflows enable WORKFLOW_ID
```

Pour lister, exporter, importer, copier, supprimer, réinitialiser ou lancer des flux depuis la ligne de commande, et pour définir un secret de webhook depuis un fichier, voyez **Gérer les flux de travail** sur la page CLI du site. L'export laisse les secrets de côté. `set-secret` coupe les expéditeurs qui utilisent encore l'ancien secret, d'où `--force`.

```shell
./openldr workflows list
./openldr workflows run WORKFLOW_ID --input data/input.json
./openldr workflows set-secret wf-ingest data/secret.txt --force
```

## Restaurer un workflow fourni

Les workflows système proposent **Rétablir la valeur par défaut** plutôt que Supprimer. La réinitialisation abandonne le graphe personnalisé et exige une confirmation. Exportez d'abord la définition actuelle si vous devez la conserver.

La réinitialisation conserve normalement le secret webhook existant. Si l'avertissement dit qu'il n'a pas pu être conservé, définissez un nouveau secret et mettez tous les émetteurs à jour. Ce guide n'a réinitialisé aucun workflow opérationnel.

## Résolution des problèmes

**Exécuter attend sans démarrer.** Sélectionnez le bouton de lecture du déclencheur après Exécuter.

**Un secret est rejeté.** Vérifiez la valeur enregistrée et le chemin actuel. Remplacer un secret exige Enregistrer et, pour Ingest, Enregistrer quand même. Un secret enregistré ne peut pas être révélé.

**Le XML est refusé avec 415.** L'élément racine doit être dans l'espace de noms `http://hl7.org/fhir`, et chaque ressource doit être d'un type qu'OpenLDR stocke. La réponse indique le problème. Seul le XML FHIR est lu.

**Un nœud échoue.** Inspectez son entrée, sa configuration et ses journaux dans Historique. Vérifiez le connecteur requis et les noms des champs entrants.

**La saisie de formulaire indique un pipeline indisponible.** Vérifiez que le workflow fourni Ingest est activé. N'effacez ni ne supprimez ses nœuds pour diagnostiquer un émetteur.

**Une livraison annonce une réussite.** Vérifiez séparément le système destinataire. L'achèvement d'un nœud ne prouve pas qu'une personne a reçu ou lu le résultat.

## Guides associés

[Activité](/docs/activity) suit le parcours du contenu. [Rapports planifiés](/docs/report-pipeline) construit les données enregistrées et les classeurs de sortie. [Connecteurs](/docs/connectors) configure les systèmes externes. [Mapper vers FHIR](/docs/map-to-fhir) mappe les lignes propres à un laboratoire.

## Quand une exécution est interrompue

Une exécution peut être coupée quand le serveur redémarre ou s’arrête. Une exécution de workflow ne recommence jamais toute seule, car elle a peut-être déjà envoyé un e-mail ou appelé un autre système avant la coupure.

1. Ouvrez le workflow et son **Historique**.
2. Une exécution interrompue affiche le statut **Interrompu**. Pointez le badge **Interrompu** pour voir quand cela s’est produit.
3. Pour la relancer, ouvrez le menu **⋯** de la ligne et sélectionnez **Continuer**. Une nouvelle exécution démarre avec les mêmes données. Si le workflow a changé depuis le début de l’exécution interrompue, le message le dit et la nouvelle exécution l’utilise tel qu’il est maintenant.

En ligne de commande : `openldr workflows run-continue <workflowId> <requestId>`.

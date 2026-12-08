# Requêtes

Utilisez Requête pour parcourir les connecteurs de bases activés, inspecter les jeux de données des workflows et enregistrer des instructions SELECT dans Requêtes personnalisées. Concepteur de rapports peut lier ses tables à ces requêtes.

Commencez avec votre connecteur et vos données reçues. Aucun exemple de données n'est requis. Le comptage ci-dessous donne aussi un résultat utile dans un entrepôt vide. Les images utilisent une installation de test distincte.

Vous avez besoin de **Utiliser l’atelier de requêtes**. Les requêtes lisent les données. Les instructions modifiant les données ou les tables sont refusées. Une nouvelle installation crée un connecteur vers le moteur d'entrepôt configuré. Ces images utilisent **Target Warehouse (Postgres)**. Les autres sources nécessitent un connecteur de base correspondant et activé.

Pour renommer, modifier, déplacer ou supprimer une requête enregistrée, ou gérer les groupes, il faut aussi **Gérer les requêtes enregistrées**. Sans cette permission, l'Explorateur n'affiche aucun menu de ligne, et Enregistrer sur une requête enregistrée garde l'original et enregistre une copie sous un nouveau nom. Un import ajoute les nouvelles requêtes sans groupe.

Les requêtes intégrées enregistrées peuvent alimenter des rapports. Consultez-les librement, mais comprenez ces dépendances avant de changer le SQL ou les identifiants de paramètres.

## Parcourir une table source

Inspectez le schéma d'un connecteur avant d'écrire du SQL. Un schéma est l'espace de noms qui contient les tables de la base.

### 1. Ouvrir Requête

Sélectionnez Requête dans le menu principal.

![Ouvrez Requête depuis le menu principal.](query-guide-open-page.png)

### 2. Développer Connecteurs

Sélectionnez Connecteurs dans Explorateur.

![Développez Connecteurs dans Explorateur.](query-guide-connectors.png)

### 3. Développer votre connecteur

Sélectionnez le connecteur de base activé. L'exemple utilise Target Warehouse (Postgres).

![Développez votre connecteur de base activé.](query-guide-warehouse.png)

### 4. Développer son schéma

Sélectionnez le schéma, par exemple public pour l'entrepôt PostgreSQL.

![Développez le schéma contenant vos données.](query-guide-schema.png)

### 5. Ouvrir la table

Sélectionnez la table à inspecter. L'exemple utilise lab_requests. Une table vide peut ne renvoyer aucune ligne sans erreur.

![Sélectionnez une table pour parcourir ses lignes actuelles.](query-guide-table.png)

### 6. Inspecter le SQL de consultation

Sélectionnez le bouton SQL au-dessus des résultats pour afficher le SELECT généré. La consultation simple ne garantit aucun ordre des lignes.

![SQL affiche le SELECT utilisé pour cette consultation.](query-guide-browse-sql.png)

### 7. Utiliser les pages de résultats

Utilisez la taille de page et les flèches pour les grands résultats. Ajoutez un ORDER BY explicite finissant par une clé unique avant de compter sur des pages stables.

![Utilisez la taille de page et les flèches pour les grandes tables.](query-guide-browse-paging.png)

**Résultat attendu :** l'onglet lit les lignes actuelles du connecteur choisi. L'entrepôt de la capture n'a aucune demande.

![Un entrepôt vide peut ne renvoyer aucune ligne sans erreur.](query-guide-browse-result.png)

## Compter les demandes de l'entrepôt

Utilisez une petite requête en lecture seule pour vérifier le connecteur et le résultat. Votre nombre de demandes peut différer de l'image.

### 1. Ouvrir une nouvelle requête

Sélectionnez le plus nommé new query dans la barre d'onglets.

![Le plus ouvre un nouvel onglet de requête.](query-guide-new-query.png)

### 2. Choisir le connecteur

Ouvrez Connecteur et sélectionnez la base à interroger.

![Choisissez la base activée à interroger.](query-guide-choose-connector.png)

### 3. Saisir le SELECT

Saisissez `SELECT COUNT(*) AS requests FROM lab_requests` dans l'éditeur.

![Saisissez un SELECT en lecture seule. Ce comptage fonctionne aussi sans données.](query-guide-sql.png)

### 4. Exécuter la requête

Sélectionnez Exécuter. Le résultat contient une colonne requests et une ligne, même si le nombre vaut zéro.

![Exécuter exécute le SQL sur le connecteur choisi.](query-guide-run-step-4.png)

**Résultat attendu :** le résultat montre le nombre actuel de demandes de l'entrepôt.

![Une ligne de sortie contient le nombre réel de demandes.](query-guide-count-result.png)

## Ajouter un paramètre obligatoire de période

Utilisez les paramètres si la requête doit demander des valeurs à chaque exécution. Cet exemple compte les demandes entre une date de début incluse et une date de fin exclue.

### 1. Utiliser le SQL avec bornes de dates

Remplacez le SQL par `SELECT COUNT(*) AS requests FROM lab_requests WHERE authored_at >= {{ param.from }} AND authored_at < {{ param.to }}`.

![Le SQL de période lit les valeurs liées from et to.](query-guide-parameter-sql.png)

### 2. Ouvrir Paramètres

Sélectionnez Paramètres au-dessus de l'éditeur SQL.

![Paramètres définit les valeurs demandées par la requête.](query-guide-parameters.png)

### 3. Ajouter un paramètre

Ouvrez les points Actions des paramètres dans le panneau et choisissez Ajouter.

![Le panneau Paramètres a son propre menu d'actions.](query-guide-parameter-actions.png)

![Ajouter crée une définition de paramètre.](query-guide-parameter-add.png)

### 4. Définir ID de variable

Saisissez `period` dans ID de variable. Les paramètres de période fournissent les valeurs spéciales from et to utilisées par le SQL.

![Utilisez un identifiant de variable stable.](query-guide-parameter-id.png)

### 5. Définir le libellé visible

Saisissez un Libellé clair, par exemple Period.

![Le libellé apparaît lors de l'exécution de la requête.](query-guide-parameter-label.png)

### 6. Choisir daterange

Définissez Type sur **daterange**.

![daterange demande deux dates et fournit from et to.](query-guide-parameter-type.png)

### 7. Exiger les bornes de dates

Activez Requis car ce SQL nécessite les deux dates.

![Exigez une valeur lorsque le SQL nécessite les deux bornes.](query-guide-parameter-required.png)

### 8. Enregistrer la définition du paramètre

Ouvrez Actions des paramètres et sélectionnez Enregistrer. Cela met à jour l'onglet actuel. Enregistrez la requête elle-même pour la conserver.

![Enregistrer applique la définition du paramètre à cet onglet.](query-guide-parameter-save.png)

## Exécuter avec les dates choisies

Utilisez les dates adaptées à votre question. L'exemple inclut 2026-01-01 et exclut 2027-01-01. Il couvre toute l'année civile 2026.

### 1. Exécuter la requête paramétrée

Sélectionnez Exécuter. Le panneau Paramètres d’exécution demande les valeurs configurées.

![Exécuter exécute le SQL sur le connecteur choisi.](query-guide-run-step-1.png)

### 2. Saisir les bornes de dates

Définissez la première date comme début inclus. Définissez la seconde comme fin exclue par ce SQL. Un autre SQL peut utiliser une règle différente.

![Saisissez la première date incluse.](query-guide-from-date.png)

![Saisissez la date de fin exclue utilisée par ce SQL d'exemple.](query-guide-to-date.png)

### 3. Ouvrir Actions d’exécution

Sélectionnez les points du panneau Paramètres d’exécution.

![Ouvrez les actions des paramètres d'exécution après vérification des dates.](query-guide-run-values-actions.png)

### 4. Exécuter avec ces valeurs

Sélectionnez Exécuter avec ces valeurs.

![Exécuter avec ces valeurs exécute la requête paramétrée.](query-guide-run-values.png)

**Résultat attendu :** le résultat compte uniquement les demandes dans les bornes SQL. Zéro est un résultat valide.

![Le nombre filtré est un résultat réel, même s'il vaut zéro.](query-guide-parameter-result.png)

## Enregistrer la requête personnalisée

Enregistrez le SQL, le connecteur et les paramètres lorsque d'autres tâches doivent les réutiliser.

### 1. Choisir Enregistrer

Ouvrez Actions de la requête au-dessus de l'éditeur et sélectionnez Enregistrer.

![Utilisez Actions de la requête pour enregistrer ce SQL et ses paramètres.](query-guide-query-actions.png)

![Enregistrer demande un nom au premier enregistrement.](query-guide-save-query.png)

### 2. Nommer la requête

Saisissez un nom unique. L'exemple utilise Requests in a date range.

![Choisissez un nom unique pour la requête enregistrée.](query-guide-query-name.png)

### 3. Enregistrer la définition nommée

Ouvrez Actions du nom dans le panneau de nommage et choisissez Enregistrer.

![Enregistrer dans ce panneau conserve la requête.](query-guide-name-save.png)

**Résultat attendu :** la requête apparaît dans Requêtes personnalisées dans Explorateur. Les enregistrements suivants mettent à jour la même définition.

![La requête enregistrée est disponible dans Explorateur.](query-guide-saved-query.png)

## Renommer une requête enregistrée

Utilisez Renommer pour conserver l'identifiant et les liens des rapports. Renommer n'enregistre pas les modifications non enregistrées de l'éditeur.

### 1. Ouvrir les actions de la ligne enregistrée

Développez Requêtes personnalisées et utilisez les points près de la requête.

![Les requêtes enregistrées ont leurs propres actions de ligne.](query-guide-saved-actions.png)

### 2. Choisir Renommer

Sélectionnez Renommer dans ce menu de ligne.

![Renommer change le nom enregistré en conservant l'identifiant.](query-guide-rename.png)

### 3. Enregistrer le nouveau nom

Saisissez le nouveau nom unique, puis ouvrez Actions du nom et choisissez Enregistrer. L'exemple devient Request count by period.

![Saisissez le nouveau nom unique.](query-guide-rename-value.png)

![Enregistrer dans ce panneau conserve la requête.](query-guide-name-save.png)

**Résultat attendu :** Explorateur affiche le nouveau nom et la requête garde son identifiant.

![Explorateur affiche le nouveau nom de la requête.](query-guide-renamed.png)

## Organiser une requête dans un groupe

Les groupes organisent Explorateur sur cette installation. Ils ne changent ni le SQL ni les liaisons des rapports.

### 1. Ouvrir Actions des requêtes personnalisées

Sélectionnez les points près de Requêtes personnalisées.

![Actions des requêtes personnalisées contient Nouveau groupe.](query-guide-custom-actions.png)

### 2. Créer un groupe

Sélectionnez Nouveau groupe.

![Nouveau groupe crée un dossier Explorateur pour les requêtes enregistrées.](query-guide-new-group.png)

### 3. Nommer et enregistrer le groupe

Saisissez un nom utile, puis utilisez Actions du nom et Enregistrer. L'exemple utilise Documentation examples.

![Choisissez un nom de groupe utile.](query-guide-group-name.png)

![Enregistrer dans ce panneau conserve la requête.](query-guide-name-save.png)

### 4. Déplacer la requête

Ouvrez les points de la requête, pointez Déplacer vers le groupe et choisissez le groupe cible. Développez ce groupe pour voir la requête.

![Déplacer vers le groupe change l'organisation sans modifier le SQL.](query-guide-move-group.png)

![Choisissez le groupe cible.](query-guide-group-option.png)

**Résultat attendu :** la requête enregistrée apparaît dans son groupe.

![La requête est listée dans le groupe choisi.](query-guide-grouped.png)

## Exporter les requêtes sélectionnées

Un export transfère noms, SQL, paramètres et noms de groupes entre installations. Vérifiez le fichier avant de partager du contenu propre à une source.

### 1. Ouvrir Exporter les requêtes

Ouvrez Actions de transfert dans l'en-tête Explorateur et sélectionnez Exporter les requêtes.

![Explorateur possède des actions de transfert distinctes.](query-guide-transfer-actions.png)

![Exporter les requêtes ouvre un panneau de sélection.](query-guide-export-open.png)

### 2. Sélectionner les définitions

Cochez uniquement les requêtes à exporter.

![Sélectionnez uniquement les requêtes à exporter.](query-guide-export-select.png)

### 3. Télécharger le fichier

Ouvrez les points du panneau d'export et choisissez Télécharger. Fermez le panneau après téléchargement.

![Télécharger exporte noms, SQL, paramètres et noms de groupes.](query-guide-export-download.png)

**Résultat attendu :** le JSON contient les définitions choisies. Il exclut les identifiants de requêtes et les liaisons de connecteurs.

## Vérifier et importer un fichier de requêtes

Utilisez un export de requêtes ou un paquet de contenu approuvé. Vérifiez le traitement des noms identiques avant application.

Des exemples à importer se trouvent dans [examples/queries](https://github.com/Open-Laboratory-Data-Repository/openldr/tree/v{{version}}/examples/queries).

### 1. Ouvrir Importer des requêtes

Ouvrez Actions de transfert et sélectionnez Importer des requêtes.

![Importer des requêtes ouvre la vérification du fichier.](query-guide-import-open.png)

### 2. Choisir le fichier JSON

Ouvrez les points du panneau d'import, choisissez Choisir un fichier et sélectionnez l'export.

![Choisir un fichier ouvre le sélecteur de fichiers.](query-guide-import-choose.png)

### 3. Lire l'aperçu

Vérifiez si chaque nom sera créé, ignoré ou remplacé. L'exemple existe déjà et sera ignoré avec le remplacement désactivé.

![Vérifiez si chaque nom sera créé, ignoré ou remplacé.](query-guide-import-preview.png)

### 4. Vérifier le connecteur et le remplacement

Choisissez le connecteur pour les nouveaux noms importés. Gardez Replace existing queries désactivé pour préserver les définitions existantes. Activez-le seulement pour un remplacement voulu.

![Choisissez le connecteur pour les nouveaux noms importés.](query-guide-import-connector.png)

![Gardez Replace existing queries désactivé pour préserver les définitions de même nom.](query-guide-import-replace.png)

### 5. Appliquer l'import vérifié

Ouvrez les points du panneau et sélectionnez Importer. Une seule définition invalide empêche l'import du fichier.

![Importer applique le plan vérifié. Cet exemple de même nom est ignoré.](query-guide-import-apply.png)

**Résultat attendu :** l'opération crée, ignore ou remplace les noms comme indiqué. Le remplacement conserve l'identifiant et le connecteur existants.

## Ouvrir un jeu de données de workflow

Utilisez cette tâche si un workflow a déjà préparé les lignes nécessaires. Les autres tâches de ce guide ne nécessitent aucun jeu de données de workflow.

Pour créer un jeu de données à partir d’une requête enregistrée, voyez **Enregistrer une requête comme jeu de données** plus bas. Un workflow peut aussi garder son résultat comme jeu de données : ajoutez **Matérialiser un jeu de données** après une étape **Requête SQL**, comme le montre « Enregistrer le résultat comme jeu de données » dans [Rapports planifiés avec des workflows](/docs/report-pipeline).

### 1. Développer Jeux de données

Sélectionnez Jeux de données dans Explorateur.

![Jeux de données liste les données enregistrées par les workflows.](query-guide-datasets.png)

### 2. Ouvrir un jeu de données enregistré

Sélectionnez son nom. L'exemple ouvre request_summary, créé dans Rapports planifiés avec des workflows. Il contient une valeur requests égale à zéro.

![Le résumé de workflow enregistré s'ouvre sans nouvelle requête source.](query-guide-dataset-result.png)

**Résultat attendu :** l'onglet affiche les lignes enregistrées par le workflow.

## Utiliser un jeu de données installé par un pack

Utilisez cette tâche si un pack de contenu a installé des jeux de données. Un jeu de données de pack est une table que le pack construit à partir de l'entrepôt. Ses rapports lisent donc une seule table et ne répètent pas une étape lente à chaque exécution. Vous ne les créez pas ici. L'installation du pack les crée.

Vous avez besoin de **Utiliser l’atelier de requêtes** pour les voir. Reconstruire et Supprimer demandent aussi **Gérer les requêtes enregistrées**.

### 1. Développer Jeux de données

Sélectionnez **Jeux de données** dans Explorateur. Les jeux de données de pack suivent ceux des workflows, chacun avec son nombre de lignes. Une icône rouge signale celui dont la dernière construction a échoué.

### 2. Ouvrir un jeu de données

Sélectionnez son nom. Il s'ouvre comme une table de l'entrepôt, sous `dataset.` suivi de son nom. Une requête enregistrée peut le lire de la même façon.

### 3. Lire ses détails

Sélectionnez les points à côté du nom, puis **Détails**. Le panneau indique le pack propriétaire, l'état, les lignes, la dernière construction, sa durée et la dernière erreur si une construction a échoué.

### 4. Le reconstruire

Sélectionnez les points, puis **Reconstruire**. Un message signale la fin. Sur un grand entrepôt, cela peut prendre une minute.

**Résultat attendu :** le nombre de lignes et la date de dernière construction sont mis à jour.

Un jeu de données commence dans un groupe portant le nom du pack qui l'a installé. La section **Ranger les connecteurs et les jeux de données dans des groupes** ci-dessous explique comment le déplacer.

OpenLDR reconstruit aussi les jeux de données lui-même, une fois l'entrepôt à jour. Pendant un import volumineux, rien n'est reconstruit avant la fin de l'import. Un rapport qui lit un jeu de données peut donc avoir une reconstruction de retard sur l'entrepôt. La ligne **Entrepôt** dans [Activité](/docs/activity) affiche « reconstruction des jeux de données » pendant ce temps.

Dans un terminal, `openldr db datasets list` affiche la même liste et `openldr db datasets rebuild` les reconstruit.

## Enregistrer une requête comme jeu de données

Utilisez cette tâche quand une requête enregistrée est lente et que des rapports ou d’autres requêtes la lisent souvent. L’enregistrer comme jeu de données l’exécute une fois et garde ses lignes dans la table d’entrepôt `dataset.q_` suivie du nom que vous choisissez. OpenLDR la reconstruit quand l’entrepôt ou la requête change. Il faut **Gérer les requêtes enregistrées**.

### 1. Ouvrir le menu de la requête

Dans **Requêtes personnalisées**, sélectionnez les points à côté de la requête enregistrée.

### 2. Choisir Enregistrer comme jeu de données

Sélectionnez **Enregistrer comme jeu de données**. Quand la requête ne peut pas devenir un jeu de données, l’entrée est grisée et dit pourquoi : elle a des paramètres, elle ne lit pas l’entrepôt, elle est intégrée à OpenLDR, ou elle vient d’un pack de contenu ou du central.

### 3. Nommer le jeu de données

Le **Nom** proposé vient du nom de la requête. Changez-le si vous voulez : lettres minuscules, chiffres et tirets bas simples, en commençant par une lettre. Ouvrez les points et sélectionnez **Enregistrer**.

**Résultat attendu :** Un message donne le nom du jeu de données et son nombre de lignes. Il apparaît sous **Jeux de données**, et ses **Détails** nomment la requête dont il vient.

Une requête avec des paramètres ne peut pas devenir un jeu de données. Retirez le filtre de dates de la requête, enregistrez tout le résultat comme jeu de données, et filtrez le jeu de données dans les requêtes et rapports qui le lisent.

Modifier la requête reconstruit son jeu de données. Une modification qui ajoute un paramètre, ou qui déplace la requête vers un autre connecteur, est refusée tant que la requête a un jeu de données. Supprimer la requête supprime aussi son jeu de données. Si une vue de la base lit encore la table du jeu de données, la suppression est refusée et les deux restent jusqu’à ce que la vue disparaisse.

Depuis un terminal, `openldr query dataset "<nom de la requête>" --name <nom>` fait la même chose.

## Ranger les connecteurs et les jeux de données dans des groupes

Utilisez des groupes quand la liste Connecteurs ou Jeux de données devient longue. Ils fonctionnent comme les groupes de Requêtes personnalisées, sauf que les éléments se déplacent par le menu et non par glisser-déposer. Il vous faut **Gérer les requêtes enregistrées**.

### 1. Créer un groupe

Sélectionnez les points à côté de **Connecteurs** ou de **Jeux de données**, puis **Nouveau groupe**. Saisissez un nom et enregistrez. Le groupe apparaît dans cette liste, vide.

### 2. Y déplacer un élément

Sélectionnez les points à côté d'un connecteur ou d'un jeu de données, puis **Déplacer vers le groupe**. Choisissez le groupe. **Nouveau groupe** en crée un et y déplace l'élément en une étape. **Aucun groupe** sort l'élément de son groupe.

### 3. Renommer ou supprimer un groupe

Sélectionnez les points à côté du groupe. **Renommer le groupe** conserve son contenu. **Supprimer le groupe** retire le groupe et conserve son contenu, sans groupe.

**Résultat attendu :** la liste affiche chaque groupe avec un nombre, puis les éléments sans groupe.

Un groupe ne fait qu'organiser la liste. Un connecteur ou un jeu de données fonctionne de la même façon dans n'importe quel groupe. Dans un terminal, `openldr query groups` fait la même chose avec `--kind connector` ou `--kind dataset`.

## Exécuter une requête enregistrée sur téléphone

Explorateur est replié au départ pour laisser plus de place au travail. Un grand écran facilite l'écriture SQL.

### 1. Développer Explorateur

Sélectionnez Développer l’explorateur en haut de sa barre étroite.

![Explorateur est replié au départ sur téléphone.](query-guide-phone-expand.png)

### 2. Ouvrir la requête enregistrée

Développez Requêtes personnalisées et son groupe, puis sélectionnez le nom de la requête.

![Ouvrez une requête enregistrée dans son groupe.](query-guide-phone-query.png)

### 3. Replier Explorateur

Sélectionnez Réduire l’explorateur pour élargir l'éditeur.

![Repliez Explorateur pour donner plus de place à l'éditeur.](query-guide-phone-collapse.png)

### 4. Saisir les valeurs d'exécution

Sélectionnez Exécuter et remplissez le panneau des paramètres. Utilisez Actions d’exécution et Exécuter avec ces valeurs comme sur ordinateur.

![Exécuter ouvre la saisie des paramètres de la requête enregistrée.](query-guide-phone-run.png)

![Saisissez les bornes de dates dans le panneau sur téléphone.](query-guide-phone-values.png)

## Supprimer un groupe en conservant ses requêtes

Utilisez cette tâche lorsque le dossier est inutile. Supprimer un groupe conserve toutes ses requêtes.

### 1. Ouvrir les actions du groupe

Utilisez les points près du nom du groupe.

![Ouvrez les actions du groupe sans modifier la requête.](query-guide-group-actions.png)

### 2. Choisir Supprimer le groupe

Sélectionnez Supprimer le groupe.

![Supprimer le groupe supprime le dossier et garde ses requêtes.](query-guide-group-delete.png)

### 3. Confirmer la suppression du dossier

Lisez la confirmation indiquant que les requêtes restent, puis sélectionnez Supprimer le groupe.

![La confirmation conserve explicitement les requêtes.](query-guide-group-delete-confirm.png)

**Résultat attendu :** le dossier disparaît et ses requêtes apparaissent en dehors.

![La requête reste en dehors du groupe supprimé.](query-guide-ungrouped.png)

## Supprimer une requête enregistrée inutile

Vérifiez les rapports dépendants avant suppression. Cet exemple supprime une définition jetable et conserve la requête vérifiée.

### 1. Ouvrir les actions de la requête

Utilisez les points près de la requête inutile.

![Ouvrez les actions d'une requête personnalisée inutile.](query-guide-delete-query-actions.png)

### 2. Choisir Supprimer la requête

Sélectionnez Supprimer la requête. Cela supprime la définition enregistrée, pas les lignes de l'entrepôt.

![Supprimer la requête supprime définitivement cette définition enregistrée.](query-guide-delete-query.png)

### 3. Confirmer la suppression

Lisez la confirmation, puis choisissez Supprimer la requête uniquement pour la définition à supprimer.

![Confirmez uniquement la requête enregistrée à supprimer.](query-guide-delete-query-confirm.png)

**Résultat attendu :** la définition enregistrée disparaît d'Explorateur.

## Ce que la page Requête refuse

Une requête qui ne respecte pas l'une de ces règles est refusée avant d'atteindre la base.

- Sur un connecteur SQL Server, une requête qui contient un mot d'instruction comme `EXEC` est refusée. Un mot placé dans une chaîne, un commentaire ou un nom entre crochets ne compte pas. Le message, en anglais, est `only read-only SELECT queries are allowed on SQL Server (statement words such as EXEC are refused; put a name that is such a word in [brackets])`. Il signifie que seules les requêtes SELECT en lecture seule sont permises sur SQL Server, que les mots d'instruction comme EXEC sont refusés, et qu'un nom qui est un tel mot doit être mis entre crochets.
- Sur SQL Server, écrivez entre crochets une colonne ou une table dont le nom est un tel mot, comme `[open]`.
- Écrivez un paramètre comme `{{ param.from }}` sans guillemets autour. OpenLDR met lui-même la valeur entre guillemets. Un paramètre entre guillemets est refusé à l'exécution, et le message demande d'enlever les guillemets.
- Sur un connecteur MySQL ou MariaDB, un commentaire qui porte un numéro de version, comme `/*!50000 ... */`, est refusé.

## Choisir les types de paramètres

`text` accepte une valeur lue avec `{{ param.variableId }}`. `select` demande une valeur issue du SQL des options. Sa première colonne fournit les choix. `daterange` fournit `{{ param.from }}` et `{{ param.to }}`.

Choisissez un ID de variable unique et non vide par paramètre. Les points de sa ligne permettent de le monter, descendre ou supprimer. Supprimer un paramètre encore référencé dans le SQL provoque une erreur de paramètre non lié.

Une valeur facultative vide devient une chaîne vide. Le SQL doit la traiter explicitement si elle signifie aucun filtre. Requis ne crée pas de valeur par défaut. Un rapport utilise les paramètres du modèle. Faites correspondre leur clé à la définition de requête.

Une requête enregistrée avec un paramètre `daterange`, comme `period`, peut aussi être exécutée dans Rapports. Ajoutez un paramètre de modèle Plage de dates dans Concepteur de rapports. Rapports transmet les dates choisies à la requête. Les requêtes existantes avec des paramètres `text` nommés `from` et `to` restent compatibles.

## Supprimer ou regrouper les définitions

Une ligne de requête propose Renommer, Déplacer vers le groupe et Supprimer la requête. Aucun groupe remet la requête à la racine. Supprimer une requête exige confirmation et peut casser les rapports qui la référencent.

Chaque groupe possède Renommer le groupe et Supprimer le groupe. Supprimer un groupe conserve ses requêtes et les déplace à l'extérieur. Vous pouvez aussi glisser une requête sur un groupe. Sur téléphone, utilisez Déplacer vers le groupe pour une action directe.

Actualiser dans Actions de transfert recharge les entrées Explorateur modifiées ailleurs, y compris par la CLI ou l'import de paquets. L'organisation des groupes appartient à cette installation et n'est pas envoyée par la synchronisation central-laboratoire.

## Garder des pages de résultats cohérentes

PostgreSQL et MySQL affichent un total compté. SQL Server peut indiquer total unknown et n'active Suivant que si une ligne supplémentaire est trouvée. Changer Lignes par page revient à la première page.

Pour des pages stables, terminez ORDER BY par une clé unique. Par exemple, `ORDER BY authored_at, id` départage les heures égales si id est unique. Les lignes peuvent encore changer pendant la navigation car aucun instantané de la base n'est conservé.

Un connecteur SQL Server sans Database peut afficher les bases accessibles avant les schémas. Utilisez les noms complets de base, schéma et table pour du SQL entre bases du même serveur. Chaque connecteur PostgreSQL lit une seule base.

## Exporter ou importer avec la CLI

Utilisez `./openldr` dans votre dossier installé sous Linux ou macOS, `.\openldr.ps1` sous Windows, ou `pnpm openldr` dans une copie de développement. Lancez la commande depuis votre dossier `openldr_ce`. [Start here](/docs/start-here) explique le lanceur et les chemins.

```shell
./openldr query export --out data/queries.json --name "Request count by period"
./openldr query import data/queries.json
```

L'export écrase un fichier de sortie existant. L'import ignore les noms existants par défaut. Ajoutez `--force` seulement pour les remplacer volontairement. `--force` exige **Gérer les requêtes enregistrées**. Le contenu propre à un système de laboratoire doit rester dans des paquets gérés par l'opérateur.

## Fichier de requête facultatif pour s'exercer

[Télécharger l'export de la requête vérifiée](https://openldr.online/docs-samples/user-guide/query/request-count-queries.json). Il demande les dates et compte les demandes de l'entrepôt. Il ne contient aucun patient et ne nécessite aucun lot d'exemples. Importez-le seulement pour garder une référence après avoir écrit votre requête.

Pour un jeu de données d'exercice, suivez le workflow facultatif de comptage dans [Rapports planifiés avec des workflows](/docs/report-pipeline). Une nouvelle installation peut ne posséder aucun jeu de données.

## Dépannage

**Aucune source disponible.** Demandez à un responsable de configurer un connecteur de base activé ou de créer le jeu de données nécessaire.

**Une requête échoue.** Lisez l'erreur à la place du résultat. Corrigez le SQL ou les valeurs et relancez. Les anciens résultats ne prouvent pas une nouvelle réponse réussie.

**Un paramètre non lié est signalé.** Faites correspondre chaque paramètre SQL à une définition configurée. Les périodes utilisent from et to.

**Une liste `select` est vide.** Exécutez son SQL des options dans un onglet séparé. Il peut légitimement ne renvoyer aucune ligne.

**Un nom existe déjà.** Choisissez un autre nom. Le panneau conserve le brouillon après le refus d'un doublon.

**Une modification importée disparaît après redémarrage.** Les définitions intégrées peuvent être réinitialisées. Créez un nom personnalisé distinct pour conserver une variante durable.

## Guides associés

[Créateur de rapports](/docs/report-designer) lie les résultats de requêtes à une page. [Rapports](/docs/reports) exécute les entrées de la bibliothèque. [Connecteurs](/docs/connectors) configure les sources. Une requête enregistrée peut aussi s'exécuter en ligne de commande avec `openldr query run`. La page CLI du site web la décrit.

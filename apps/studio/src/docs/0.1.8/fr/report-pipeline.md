# Rapports planifiés avec des workflows

Utilisez deux workflows lorsqu'un rapport exige des données préparées et un modèle de classeur. Le premier lit la source et enregistre un jeu de données nommé. Le second charge ces lignes et remplit le classeur.

Commencez avec votre requête de rapport et votre classeur. Aucune donnée d'exemple n'est requise. Le petit comptage ci-dessous fonctionne aussi avec un entrepôt vide. Le classeur de pratique facultatif se trouve à la fin.

Vous avez besoin de **Modifier les flux de travail** et **Exécuter des flux de travail**. Configurer des connecteurs de base ou de messagerie exige aussi **Gérer les connecteurs**. Consultez [Flux de travail](/docs/workflows) pour les commandes du canevas.

Créez et vérifiez le classeur avant d'ajouter un nœud d'envoi. Les captures utilisent une installation de test distincte. Les paramètres de courriel servent seulement d'explication. Aucun courriel n'a été envoyé pendant cette vérification.

## Créer la requête récapitulative

Utilisez une requête en lecture seule qui renvoie les colonnes nécessaires au classeur. Ce comptage introductif renvoie une ligne même sans demandes.

### 1. Créer un workflow

Ouvrez Flux de travail, puis Actions sur les flux et choisissez **Nouveau**.

![Nouveau ouvre un workflow vide.](report-pipeline-guide-build-new.png)

### 2. Le nommer

Saisissez un nom utile dans Nom du flux. L'exemple utilise `Build request summary`.

![Nommer le workflow selon sa tâche.](report-pipeline-guide-build-name.png)

### 3. Ajouter Déclencheur manuel

Recherchez Déclencheur manuel dans Bibliothèque de nœuds et faites-le glisser sur le canevas.

![Faire glisser Déclencheur manuel depuis Bibliothèque de nœuds sur le canevas.](report-pipeline-guide-build-manual.png)

### 4. Ajouter Requête SQL

Recherchez Requête SQL et faites-le glisser près du déclencheur. Ce nœud lit directement le schéma de rapports. Pour une autre source, utilisez un nœud de base et un connecteur.

![Faire glisser Requête SQL depuis Bibliothèque de nœuds sur le canevas.](report-pipeline-guide-build-sql-node.png)

### 5. Relier les nœuds

Faites glisser le point de sortie à droite du déclencheur vers le point d'entrée à gauche de Requête SQL.

![Relier la sortie de Déclencheur manuel à l'entrée de Requête SQL.](report-pipeline-guide-build-connect.png)

### 6. Saisir le SELECT

Sélectionnez Requête SQL, puis son engrenage Configurer. Saisissez `SELECT COUNT(*) AS requests FROM lab_requests`. Fermez le panneau pour ajouter le nœud suivant.

![Compter les demandes actuelles de l'entrepôt. Le compte peut être zéro.](report-pipeline-guide-build-sql.png)

## Enregistrer le résultat comme jeu de données

Un jeu de données conserve les dernières lignes matérialisées sous un nom. Choisissez un nom stable avant qu'un autre workflow le lise.

### 1. Ajouter Matérialiser un jeu de données

Recherchez Matérialiser un jeu de données et faites-le glisser après Requête SQL.

![Faire glisser Matérialiser un jeu de données depuis Bibliothèque de nœuds sur le canevas.](report-pipeline-guide-build-materialize.png)

### 2. Le relier à Requête SQL

Reliez la sortie de Requête SQL à l'entrée de Matérialiser un jeu de données.

![Relier la sortie de Requête SQL à l'entrée de Matérialiser un jeu de données.](report-pipeline-guide-build-materialize-connect.png)

### 3. Nommer le jeu de données

Ouvrez la configuration de Matérialiser un jeu de données. Saisissez le nom choisi dans **Nom du jeu de données**. L'exemple utilise `request_summary`.

![Choisir un nom stable. Une exécution ultérieure remplace les lignes enregistrées.](report-pipeline-guide-dataset-name.png)

### 4. Enregistrer la définition

Sélectionnez **Enregistrer**.

![Enregistrer la définition avant de l'exécuter.](report-pipeline-guide-build-save.png)

### 5. Armer le workflow

Sélectionnez **Exécuter**.

![Exécuter arme le déclencheur manuel.](report-pipeline-guide-build-run.png)

### 6. Lancer le déclencheur manuel

Sélectionnez le bouton de lecture de Déclencheur manuel. Attendez Terminé.

![Sélectionner le bouton de lecture du déclencheur pour lancer l'exécution.](report-pipeline-guide-build-fire.png)

**Résultat attendu :** les trois étapes enregistrent les lignes actuelles de la requête sous le nom choisi.

![Terminé confirme que le workflow a atteint sa fin.](report-pipeline-guide-build-completed.png)

## Vérifier et télécharger les lignes enregistrées

Vérifiez le jeu de données avant de créer le classeur. Une requête de comptage produit une ligne dont la valeur peut être zéro.

### 1. Ouvrir Jeux de données

Sélectionnez **Jeux de données** dans la barre du workflow.

![Jeux de données ouvre les jeux de données enregistrés des workflows.](report-pipeline-guide-datasets-button.png)

### 2. Vérifier le jeu enregistré

Lisez son nom, son nombre de lignes et son heure de mise à jour. Vérifiez que le nom correspond à Matérialiser un jeu de données.

![Lire le nom enregistré, le nombre de lignes et l'heure de mise à jour.](report-pipeline-guide-dataset-row.png)

### 3. Télécharger le CSV

Sélectionnez **CSV** sur cette ligne pour consulter les valeurs dans un autre outil.

![CSV télécharge les lignes enregistrées.](report-pipeline-guide-dataset-csv.png)

**Résultat attendu :** le CSV téléchargé contient les lignes que le second workflow chargera.

## Créer le workflow du classeur

Utilisez un second workflow pour lire les lignes préparées. Il peut s'exécuter après leur actualisation par le premier workflow.

### 1. Créer et nommer le workflow

Revenez à Flux de travail et choisissez Nouveau. Donnez un nom comme `Create summary workbook`.

![Nouveau ouvre un workflow vide.](report-pipeline-guide-deliver-new.png)

![Nommer le workflow selon sa tâche.](report-pipeline-guide-deliver-name.png)

### 2. Ajouter Déclencheur manuel

Faites glisser Déclencheur manuel depuis la bibliothèque sur le canevas.

![Faire glisser Déclencheur manuel depuis Bibliothèque de nœuds sur le canevas.](report-pipeline-guide-deliver-manual.png)

### 3. Ajouter Charger un jeu de données

Faites glisser Charger un jeu de données à côté.

![Faire glisser Charger un jeu de données depuis Bibliothèque de nœuds sur le canevas.](report-pipeline-guide-deliver-load.png)

### 4. Relier le déclencheur

Reliez la sortie de Déclencheur manuel à l'entrée de Charger un jeu de données.

![Relier la sortie de Déclencheur manuel à l'entrée de Charger un jeu de données.](report-pipeline-guide-deliver-load-connect.png)

### 5. Choisir le jeu enregistré

Ouvrez la configuration de Charger un jeu de données. Saisissez dans Nom du jeu de données le nom exact écrit par le premier workflow, comme `request_summary`. Fermez le panneau.

![Charger le nom exact produit par le premier workflow.](report-pipeline-guide-load-name.png)

### 6. Ajouter Modèle Excel

Faites glisser Modèle Excel sur le canevas après Charger un jeu de données.

![Faire glisser Modèle Excel depuis Bibliothèque de nœuds sur le canevas.](report-pipeline-guide-deliver-excel.png)

### 7. Relier Modèle Excel

Reliez la sortie de Charger un jeu de données à l'entrée de Modèle Excel.

![Relier la sortie de Charger un jeu de données à l'entrée de Modèle Excel.](report-pipeline-guide-deliver-excel-connect.png)

## Configurer le modèle de classeur

Utilisez votre classeur .xlsx. Placez les en-têtes au-dessus des cellules qui recevront les données. Faites correspondre les noms des champs reçus aux colonnes.

### 1. Enregistrer avant l'envoi

Sélectionnez Enregistrer. L'envoi du modèle exige un identifiant de workflow enregistré.

![Enregistrer d'abord pour que l'envoi dispose d'un identifiant de workflow.](report-pipeline-guide-template-save.png)

### 2. Envoyer le modèle

Ouvrez la configuration de Modèle Excel, sélectionnez **Téléverser le modèle**, puis votre fichier .xlsx. La clé de l'artefact se remplit après l'envoi.

![Envoyer votre classeur .xlsx avec une ligne d'en-têtes.](report-pipeline-guide-template-upload.png)

![L'envoi renseigne la clé de l'artefact du modèle.](report-pipeline-guide-template-uploaded.png)

### 3. Définir la première cellule de données

Définissez **Cellule de départ** sur la cellule de données en haut à gauche. Utilisez A2 si la première ligne contient les en-têtes.

![A2 écrit les données sous l'en-tête de la première ligne.](report-pipeline-guide-start-cell.png)

### 4. Associer les colonnes dans l'ordre

Dans **Colonnes (dans l'ordre)**, saisissez les noms des champs reçus séparés par des virgules. Le comptage utilise seulement `requests`.

![Lister les champs reçus dans l'ordre des colonnes du classeur.](report-pipeline-guide-template-columns.png)

### 5. Choisir un en-tête de filtre facultatif

Définissez **Cellule d'en-tête du filtre automatique** sur A1 pour un filtre en première ligne, ou laissez vide.

![A1 active un filtre sur la ligne d'en-têtes.](report-pipeline-guide-auto-filter.png)

### 6. Nommer le fichier produit

Renseignez **Nom du fichier**, par exemple `request-summary.xlsx`.

![Définir le nom du fichier à télécharger.](report-pipeline-guide-file-name.png)

## Exécuter et vérifier le classeur

Vérifiez le fichier avant sa planification ou son envoi. Contrôlez les vraies valeurs, les en-têtes et la mise en forme dans votre tableur.

### 1. Enregistrer les paramètres du modèle

Sélectionnez Enregistrer.

![Enregistrer la définition avant de l'exécuter.](report-pipeline-guide-deliver-save.png)

### 2. Armer l'exécution

Sélectionnez Exécuter.

![Exécuter arme le déclencheur manuel.](report-pipeline-guide-deliver-run.png)

### 3. Lancer Déclencheur manuel

Sélectionnez son bouton de lecture et attendez Terminé.

![Sélectionner le bouton de lecture du déclencheur pour lancer l'exécution.](report-pipeline-guide-deliver-fire.png)

### 4. Télécharger le fichier produit

Ouvrez Modèle Excel, sélectionnez Sortie, puis le téléchargement du classeur nommé.

![Télécharger le classeur produit depuis Sortie de Modèle Excel.](report-pipeline-guide-workbook-download.png)

**Résultat attendu :** le classeur contient les lignes enregistrées. L'exemple possède Requests en A1 et le nombre zéro en A2.

![Terminé confirme que le workflow a atteint sa fin.](report-pipeline-guide-deliver-completed.png)

## Planifier la reconstruction

Ajoutez la planification après une exécution manuelle donnant les lignes voulues. Une expression cron à cinq parties définit minute, heure, jour du mois, mois et jour de semaine.

### 1. Ajouter Planification

Ouvrez le premier workflow et faites glisser Planification depuis Bibliothèque de nœuds sur le canevas.

![Faire glisser Planification depuis Bibliothèque de nœuds sur le canevas.](report-pipeline-guide-schedule-node.png)

### 2. Définir l'expression cron

Ouvrez la configuration de Planification. Définissez **Expression cron** pour l'heure voulue. `0 6 * * *` signifie 06:00 chaque jour dans le fuseau choisi.

![Définir une expression cron à cinq parties pour l'heure de reconstruction.](report-pipeline-guide-schedule-cron.png)

### 3. Définir le fuseau horaire

Saisissez un fuseau IANA comme `Africa/Dar_es_Salaam`. Un champ Fuseau horaire vide utilise UTC.

![Utiliser le fuseau dans lequel la planification doit s'interpréter.](report-pipeline-guide-schedule-timezone.png)

### 4. Relier la planification

Fermez la configuration et reliez la sortie de Planification à l'entrée de Requête SQL. Gardez le déclencheur manuel pour les lancements volontaires.

![Relier la sortie de Planification à l'entrée de Requête SQL.](report-pipeline-guide-schedule-connect.png)

### 5. Enregistrer la définition planifiée

Sélectionnez Enregistrer lorsque vous voulez activer la planification reliée. Vérifiez Historique après sa première échéance.

![Enregistrer active la planification reliée.](report-pipeline-guide-schedule-save.png)

**Résultat attendu :** la planification enregistrée détermine les reconstructions. Cette vérification a enregistré les paramètres puis désactivé le workflow de test. Le déclenchement par l'horloge n'a pas été testé.

## Configurer l'envoi facultatif par courriel

Ajoutez l'envoi seulement après approbation du connecteur et des destinataires. La vérification montre un connecteur de boucle locale inutilisé et une adresse example.invalid. Ce nœud n'a été ni enregistré ni exécuté.

### 1. Ajouter et relier Send Email

Ouvrez le workflow du classeur, ajoutez Envoyer un e-mail (SMTP), puis reliez la sortie de Modèle Excel à son entrée.

![Faire glisser Envoyer un e-mail (SMTP) depuis Bibliothèque de nœuds sur le canevas.](report-pipeline-guide-email-node.png)

![Relier la sortie de Modèle Excel à l'entrée de Envoyer un e-mail (SMTP).](report-pipeline-guide-email-connect.png)

### 2. Choisir le connecteur de messagerie

Ouvrez la configuration du nœud. Choisissez votre connecteur SMTP approuvé. Gmail et Outlook ont leurs propres types de nœuds et connecteurs correspondants.

![Choisir votre connecteur SMTP approuvé.](report-pipeline-guide-email-connector.png)

### 3. Définir les destinataires

Saisissez les destinataires approuvés dans To. Ajoutez Cc seulement si nécessaire. Remplacez l'adresse d'exemple par votre vraie destination autorisée.

![Saisir le destinataire approuvé. Cette adresse d'exemple ne peut pas recevoir de courrier.](report-pipeline-guide-email-to.png)

### 4. Définir l'objet

Saisissez un Objet clair.

![Donner un objet clair au message.](report-pipeline-guide-email-subject.png)

### 5. Écrire le corps

Saisissez le Corps du message.

![Écrire le corps du message.](report-pipeline-guide-email-body.png)

### 6. Choisir le format correspondant

Choisissez Texte brut ou HTML selon le texte écrit.

![Choisir Texte brut ou HTML selon le corps du message.](report-pipeline-guide-email-format.png)

### 7. Joindre le champ du classeur

Définissez **Champ de pièce jointe** sur `file`, le champ de sortie de Modèle Excel. Une valeur vide n'envoie aucune pièce jointe.

![Utiliser file pour joindre la sortie de Modèle Excel.](report-pipeline-guide-email-attachment.png)

**Résultat attendu :** les paramètres définissent le transport, les destinataires, le contenu et la pièce jointe. Enregistrer puis exécuter un nœud relié envoie un vrai courriel. Vérifiez la boîte destinataire seulement après autorisation de ce test par votre équipe.

## Consulter les workflows de rapports sur téléphone

Créez le canevas sur grand écran. Sur téléphone, utilisez la liste et Historique pour consulter une définition existante.

### 1. Trouver les workflows

Recherchez leurs noms dans Flux de travail.

![Trouver les workflows de rapports enregistrés sur téléphone.](report-pipeline-guide-phone-find.png)

### 2. Ouvrir le workflow du classeur

Sélectionnez son nom dans la liste.

![Ouvrir le workflow du classeur pour consulter son historique.](report-pipeline-guide-phone-open.png)

### 3. Lire Historique

Sélectionnez Historique et vérifiez l'état et l'heure d'exécution.

![Lire l'exécution manuelle terminée dans Historique.](report-pipeline-guide-phone-history.png)

## Classeur de pratique facultatif

[Télécharger le classeur de pratique à une colonne](https://openldr.online/docs-samples/user-guide/report-pipeline/example-summary-template.xlsx). Il contient l'en-tête Requests en A1. Il sert au comptage en lecture seule ci-dessus et ne contient aucune donnée patient. Votre classeur peut utiliser d'autres colonnes et formats.

[Télécharger le classeur produit pendant la vérification](https://openldr.online/docs-samples/user-guide/report-pipeline/generated-request-summary.xlsx) pour comparer le résultat attendu. Ce fichier provient de l'exécution réelle isolée, avec zéro demande dans son entrepôt.

## Adapter le résumé à votre rapport

Remplacez le comptage par votre SELECT approuvé et associez ses champs au classeur. Pour une autre base, utilisez un nœud de connecteur Postgres, MySQL ou Microsoft SQL correspondant.

Pour les périodes de rapport, définissez periodStart et periodEnd avant la requête, puis lisez-les avec `{{ $json.periodStart }}`. Gardez la requête, les types de paramètres et les bornes de dates cohérents avec la source.

Utilisez Pivoter pour transformer une valeur reçue en plusieurs colonnes. Utilisez Fusionner avec Combine by key pour joindre deux branches. Configurez les vraies clés et règles de collision nécessaires. Ces transformations plus grandes n'ont pas été testées pendant cette vérification.

Vous pouvez aussi ouvrir les jeux sous Jeux de données dans [Requêtes](/docs/query). La publication des jeux de workflow en SQL d'entrepôt est un choix facultatif dans Settings. Gardez le même nom dans les deux workflows.

## Choisir l'heure d'envoi

Planifiez le classeur après l'heure prévue de fin d'actualisation. Prévoyez le temps de la requête source. Un simple décalage ne garantit pas qu'un premier workflow particulièrement lent est terminé. Vérifiez l'heure de mise à jour du jeu et Historique.

L’exécution manuelle utilise aussi le jeu actuellement enregistré. Elle ne reconstruit pas automatiquement le premier workflow. Relancez celui-ci quand des données fraîches sont nécessaires.

## Résolution de problèmes

**Le jeu de données manque.** Exécutez le premier workflow et recherchez les erreurs dans Matérialiser un jeu de données. Vérifiez le nom exact dans Charger un jeu de données.

**Le classeur est vide.** Vérifiez le CSV et les noms des champs reçus. Une requête filtrée peut légitimement ne renvoyer aucune ligne.

**L'envoi exige d'enregistrer d'abord.** Enregistrez le workflow puis réessayez. Le fichier envoyé appartient à ce workflow enregistré.

**Les valeurs arrivent dans les mauvaises colonnes.** Vérifiez Cellule de départ et Colonnes (dans l'ordre). L'association écrit les champs de gauche à droite dans l'ordre indiqué.

**La planification n'a pas produit le fichier attendu.** Vérifiez l'activation du workflow, l'expression cron, le fuseau, puis Historique. Une planification enregistrée ne prouve pas son déclenchement.

**Un courriel n'a pas le classeur.** Vérifiez la sortie amont de Modèle Excel et Champ de pièce jointe. Confirmez séparément le transport et le destinataire réels.

## Guides associés

[Flux de travail](/docs/workflows) explique le canevas et l'historique. [Requêtes](/docs/query) permet de parcourir les jeux enregistrés. [Connecteurs](/docs/connectors) configure les transports de source et d'envoi.

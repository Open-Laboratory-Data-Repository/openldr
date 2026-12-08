# Concepteur de rapports

Utilisez Concepteur de rapports pour disposer les éléments imprimables, les lier à des Requêtes personnalisées enregistrées et créer des rapports pour la bibliothèque. Une conception contrôle la page. Une requête fournit les lignes. Les paramètres du modèle définissent les filtres saisis lors de l'exécution.

Commencez avec votre requête enregistrée et votre mise en page prévue. Aucun jeu de données de documentation n'est nécessaire. Les images utilisent une requête retournant zéro demande avec des paramètres Texte nommés `from` et `to`. Un paramètre de requête Plage de dates est aussi accepté. L'exercice facultatif est à la fin.

Vous devez avoir **Modifier les modèles de rapport** pour créer, modifier et publier les conceptions. **Voir les rapports** ouvre la bibliothèque et **Exécuter des rapports** exécute ses entrées.

Publier une révision et créer un rapport de bibliothèque sont deux actions distinctes. Enregistrez la nouvelle conception avant chacune.

## Examiner une conception existante

Comprenez ainsi le lien entre un tableau existant, sa requête et les filtres exposés par le rapport.

### 1. Ouvrir Concepteur de rapports

Sélectionnez Concepteur de rapports dans le menu principal.

![Ouvrez Concepteur de rapports pour examiner et créer les mises en page.](report-designer-guide-open-page.png)

### 2. Choisir un modèle

Sélectionnez une entrée existante dans Modèles. L'exemple ouvre Test Volume Over Time.

![Sélectionnez une conception existante dans Modèles.](report-designer-guide-existing-template.png)

### 3. Sélectionner son tableau

Sélectionnez l'élément tableau sur la page imprimable.

![Sélectionnez l'élément tableau sur la page.](report-designer-guide-existing-table.png)

### 4. Lire ses réglages Données

Sélectionnez Données dans l'inspecteur à droite. Vérifiez Lier une requête et les Paramètres du modèle dessous.

![Données montre la liaison de requête et les paramètres du modèle.](report-designer-guide-existing-data-tab.png)

![La requête liée fournit les lignes du tableau. Les paramètres du modèle définissent les filtres d'exécution.](report-designer-guide-existing-binding.png)

## Créer une conception de tableau distincte

Utilisez une nouvelle conception pour votre rapport plutôt que de modifier une définition intégrée partagée.

### 1. Choisir Nouveau modèle

Ouvrez Plus d’actions au-dessus du canevas et sélectionnez Nouveau modèle. Le concepteur vide propose aussi Nouveau modèle.

![Plus d’actions contient les opérations sur les modèles.](report-designer-guide-actions.png)

![Nouveau modèle démarre une conception distincte.](report-designer-guide-new-template.png)

### 2. Nommer la conception

Saisissez un Nom du rapport clair, comme Request summary design.

![Définissez Nom du rapport selon les besoins du rapport.](report-designer-guide-design-name.png)

### 3. Insérer un tableau

Ouvrez Plus d’actions, pointez Insérer et sélectionnez Table.

![Insérer liste les types d'éléments imprimables.](report-designer-guide-insert.png)

![Table ajoute un tableau de données à cette conception.](report-designer-guide-insert-table.png)

### 4. Sélectionner le tableau

Le Table inséré est sélectionné. Glissez-le à l'emplacement prévu et utilisez ses poignées pour le redimensionner. L'exemple conserve sa position initiale.

![Le nouveau tableau est sélectionné pour la configuration.](report-designer-guide-new-table.png)

## Choisir la requête du tableau

Utilisez une requête enregistrée retournant les colonnes prévues. Si elle a des paramètres, définissez des valeurs de modèle correspondantes avant de charger les colonnes.

### 1. Ouvrir Données

Avec le tableau sélectionné, sélectionnez Données dans l'inspecteur.

![Ouvrez Données pour le tableau personnalisé sélectionné.](report-designer-guide-new-data-tab.png)

### 2. Lier la requête enregistrée

Ouvrez Lier une requête et choisissez votre requête personnalisée. L'exemple utilise Request count for reporting, avec deux paramètres de requête Texte obligatoires nommés from et to.

![Choisissez votre requête personnalisée enregistrée.](report-designer-guide-bind-query.png)

## Définir le filtre de rapport et les valeurs d'aperçu

Rapports accepte une requête enregistrée avec un paramètre Plage de dates, comme `period`. La requête illustrée utilise deux paramètres Texte obligatoires nommés `from` et `to`. Les deux formes utilisent une seule commande Plage de dates sur le modèle.

### 1. Ajouter un paramètre de modèle

Sélectionnez Ajouter un paramètre sous les réglages de liaison.

![Ajouter un paramètre définit un filtre exposé par ce modèle.](report-designer-guide-add-parameter.png)

### 2. Faire correspondre la clé de requête

Définissez une Clé unique, comme period. Ce contrôle de plage fournit les valeurs from et to utilisées par la requête de rapport.

![Définissez Clé param1 selon les besoins du rapport.](report-designer-guide-parameter-key.png)

### 3. Choisir le libellé visible

Définissez Libellé avec le texte à afficher, comme Période.

![Définissez Libellé period selon les besoins du rapport.](report-designer-guide-parameter-label.png)

### 4. Faire correspondre le type du paramètre

Réglez Type sur Plage de dates. La requête illustrée utilise deux paramètres Texte nommés `from` et `to`.

![Choisissez Plage de dates pour le paramètre de requête.](report-designer-guide-parameter-type.png)

### 5. Définir le début par défaut

Saisissez la première date incluse par défaut. L'exemple utilise 2026-01-01.

![Définissez De period selon les besoins du rapport.](report-designer-guide-parameter-from.png)

### 6. Définir la fin par défaut

Saisissez la dernière date incluse par défaut. L'exemple utilise 2027-01-01. La requête inclut toute la journée de fin, comme le calendrier et le planificateur du rapport. Ces valeurs servent à l'aperçu. Les utilisateurs peuvent en choisir d'autres.

![Définissez To period selon les besoins du rapport.](report-designer-guide-parameter-to.png)

## Choisir et prévisualiser la colonne imprimée

Charger les colonnes utilise les valeurs par défaut du modèle pour exécuter la requête liée. La requête de comptage retourne une colonne requests même si l'entrepôt ne contient aucune demande.

### 1. Charger les colonnes de requête

Sélectionnez Charger les colonnes. Lisez l'erreur si la requête ou les valeurs par défaut sont invalides.

![Charger les colonnes exécute la requête avec les valeurs par défaut du modèle.](report-designer-guide-load-columns.png)

### 2. Inclure la colonne

Cochez requests pour l'inclure dans le tableau. Choisissez les vraies colonnes de sortie nécessaires à votre rapport.

![Incluez la colonne requests dans le tableau imprimé.](report-designer-guide-include-column.png)

### 3. Définir son libellé imprimé

Saisissez un libellé lisible, comme Requests. Cela change le texte imprimé, pas le champ de requête.

![Définissez Libellé de la colonne requests selon les besoins du rapport.](report-designer-guide-column-label.png)

### 4. Charger les données des pages

Sélectionnez Charger les pages au-dessus du canevas. Il exécute les données liées et calcule le nombre de pages physiques.

![Charger les pages récupère les lignes et calcule le nombre de pages imprimées.](report-designer-guide-load-pages.png)

### 5. Afficher les données chargées

Sélectionnez Afficher les données. Rechargez les pages après modification si le nombre est périmé.

![Afficher les données remplit le canevas avec les lignes chargées.](report-designer-guide-show-data.png)

**Résultat attendu :** le tableau montre le nombre réel. Cette installation imprime une colonne Requests contenant zéro.

![La colonne imprimée contient le nombre actuel, y compris zéro.](report-designer-guide-bound-result.png)

## Enregistrer et examiner le PDF

Enregistrez explicitement une nouvelle conception. Vérifiez ensuite la page réellement produite avant publication.

### 1. Enregistrer la conception

Ouvrez Plus d’actions et sélectionnez Enregistrer. Attendez Enregistré. Après le premier enregistrement, les modifications suivantes sont aussi enregistrées automatiquement.

![Enregistrer conserve la nouvelle conception avant publication.](report-designer-guide-save.png)

### 2. Ouvrir Aperçu

Ouvrez Plus d’actions et sélectionnez Aperçu.

![Aperçu produit le PDF de la conception de travail actuelle.](report-designer-guide-preview.png)

### 3. Vérifier et télécharger la page produite

Lisez l'aperçu PDF et utilisez Télécharger pour une copie locale. Fermez l'aperçu pour revenir à l'édition.

![L'aperçu montre la sortie réelle de la requête dans la conception imprimable.](report-designer-guide-preview-result.png)

![Télécharger enregistre le PDF produit.](report-designer-guide-preview-download.png)

**Résultat attendu :** l'aperçu produit la conception actuelle avec les données de requête. Une conception brouillon porte un tampon DRAFT.

## Publier une révision enregistrée

Publiez après avoir vérifié la conception enregistrée. Une révision conserve l'état publié. Elle n'ajoute aucune entrée à la bibliothèque Rapports.

### 1. Publier la révision

Ouvrez Plus d’actions et sélectionnez Publier une révision. Enregistrez d'abord si le concepteur le demande.

![Publier une révision capture la conception enregistrée sans créer de rapport de bibliothèque.](report-designer-guide-publish.png)

### 2. Vérifier le statut publié

Vérifiez Published à côté du nom de la conception.

![Published confirme la révision de la conception.](report-designer-guide-published.png)

**Résultat attendu :** la conception enregistrée possède une révision publiée.

## Examiner les versions publiées

Identifiez ainsi la révision enregistrée avant d'envisager une restauration.

### 1. Ouvrir Versions

Ouvrez Plus d’actions et sélectionnez Versions.

![Versions liste les états publiés.](report-designer-guide-versions.png)

### 2. Lire la ligne de révision

Vérifiez sa version, la date de publication et l'auteur. Restaurer charge cet état dans la copie de travail comme une modification. Il ne publie pas une nouvelle révision. Fermez le panneau si aucune restauration n'est nécessaire.

![Lisez la révision, la date et l'auteur avant restauration.](report-designer-guide-version-row.png)

## Créer l'entrée de bibliothèque du rapport

Effectuez cette tâche après la préparation de la conception et de la requête. Le rapport de bibliothèque peut porter un autre nom que sa conception.

### 1. Choisir Créer un rapport à partir de ce modèle

Ouvrez Plus d’actions et sélectionnez Créer un rapport à partir de ce modèle.

![Créer un rapport à partir de ce modèle crée une entrée de bibliothèque distincte.](report-designer-guide-create-report.png)

### 2. Nommer le rapport

Saisissez le Nom de bibliothèque. L'exemple utilise Request summary report.

![Choisissez le nom du rapport de bibliothèque.](report-designer-guide-report-name.png)

### 3. Choisir sa catégorie

Ouvrez Catégorie et choisissez la catégorie où le trouver, comme Operational.

![Choisissez la catégorie où les utilisateurs trouveront le rapport.](report-designer-guide-report-category.png)

### 4. Vérifier les définitions liées

Confirmez Modèle et Requête principale. Le modèle contrôle la mise en page Document. La requête principale fournit les lignes Tableur.

![Vérifiez le modèle sélectionné pour ce rapport.](report-designer-guide-report-template.png)

![Vérifiez la requête principale fournissant les lignes du tableur.](report-designer-guide-report-query.png)

### 5. Créer l'entrée de bibliothèque

Ouvrez les points Actions du panneau et sélectionnez Créer le rapport.

![Le panneau Nouveau rapport a ses propres points Actions.](report-designer-guide-report-actions.png)

![Créer le rapport ajoute l'entrée de bibliothèque nommée.](report-designer-guide-report-create.png)

**Résultat attendu :** l'entrée nommée est disponible sous sa catégorie dans Rapports. Ouvrez ses Paramètres et exécutez-la ici. [Rapports](/docs/reports) décrit ce parcours.

## Exporter directement depuis le concepteur

Utilisez ces exports pour produire une sortie de la conception actuelle sans ouvrir son rapport de bibliothèque.

### 1. Exporter le PDF

Ouvrez Plus d’actions, pointez Exporter et sélectionnez PDF.

![Exporter en PDF télécharge la sortie de la conception actuelle.](report-designer-guide-export-pdf.png)

### 2. Exporter vers Excel

Ouvrez Plus d’actions, pointez Exporter et sélectionnez Excel. Les lignes liées du tableau deviennent des données de classeur.

![Exporter en Excel télécharge les lignes liées du tableau.](report-designer-guide-export-excel.png)

**Résultat attendu :** le navigateur télécharge le PDF produit ou le classeur.

## Contrôler la visibilité et le verrouillage des éléments

Calques fournit des contrôles directs pour les éléments sélectionnés. Masquer affecte la sortie. Verrouiller empêche les déplacements.

### 1. Ouvrir Calques

Sélectionnez Calques dans l'inspecteur.

![Calques sélectionne les éléments et contrôle visibilité, verrouillage et ordre.](report-designer-guide-layers.png)

### 2. Masquer un élément si souhaité

Utilisez Masquer Table, le contrôle œil, pour le tableau sélectionné. Les éléments masqués n'apparaissent ni dans le canevas ni dans le PDF.

![Utilisez l'œil pour masquer volontairement un élément.](report-designer-guide-hide-layer.png)

### 3. Le réafficher

Utilisez Afficher Table pour le rétablir.

![Utilisez Afficher Table pour rétablir l'élément masqué.](report-designer-guide-show-layer.png)

### 4. Verrouiller sa position

Utilisez Verrouiller Table pour empêcher le déplacement tout en gardant la sélection possible.

![Verrouiller garde l'élément sélectionnable en empêchant le déplacement.](report-designer-guide-lock-layer.png)

### 5. Le déverrouiller

Utilisez Déverrouiller Table pour le déplacer. L'exemple laisse le tableau visible et déverrouillé.

![Déverrouiller Table autorise à nouveau le déplacement.](report-designer-guide-unlock-layer.png)

## Examiner une conception existante sur un téléphone

Utilisez un grand écran pour créer des mises en page. Sur un téléphone, trouvez et examinez un modèle existant ou exécutez son rapport dans Rapports.

### 1. Développer Explorer

Sélectionnez Développer l’explorateur sur sa barre étroite.

![Utilisez la barre Explorer pour trouver un modèle existant sur un téléphone.](report-designer-guide-phone-explorer.png)

### 2. Choisir le modèle existant

Sélectionnez son nom, puis repliez Explorer si vous avez besoin de place pour le canevas.

![Choisissez la conception existante. Utilisez un écran plus grand pour la modifier.](report-designer-guide-phone-template.png)

### 3. Ouvrir ses actions

Utilisez Plus d’actions pour examiner les opérations disponibles. Modifiez la mise en page sur un écran plus grand.

![Utilisez Plus d’actions pour examiner une conception existante.](report-designer-guide-phone-actions.png)

## Choisir les éléments de page et les outils de mise en page

Insérer propose aussi Texte, En-tête de laboratoire, Panneau clé/valeur, Image, Code-barres, Code QR, Ligne, Rectangle, Date, Grille de cellules et Graphique. Sélectionnez un élément pour modifier ses Propriétés. La tâche à un tableau n'exige pas ces éléments supplémentaires.

Propriétés contrôle le format du papier, l'orientation et les numéros de page lorsqu'aucun élément n'est sélectionné. Il contrôle aussi position, dimensions et apparence des éléments. Annuler et Rétablir parcourent les modifications. Le zoom ne change que votre vue.

Pour Graphique ou Grille de cellules, liez une requête dans Données et choisissez les colonnes de libellé, valeur ou cellule correspondantes dans Propriétés. Vérifiez la sortie produite avec vos lignes.

Les réglages Enchaînement placent un élément sous un autre ou contrôlent le contenu répété sur les pages suivantes. Utilisez Charger les pages après une modification de mise en page pour contrôler le nombre de pages physiques. Afficher les données montre seulement les lignes tenant dans la page du canevas.

## Séparer le texte du rapport et les champs de requête

Un libellé de colonne imprimée peut différer du nom du champ de requête. Utilisez les champs de libellé de Données pour le texte visible. Gardez les clés de liaison alignées avec la sortie réelle de la requête.

Le sélecteur Langue d’impression de Propriétés modifie les textes du rapport pour une langue. Les traductions vides reprennent le texte d'origine. Changer la langue de conception ne traduit pas les données de la requête.

Un En-tête de laboratoire utilise l'identité du laboratoire configurée dans Settings. Il peut donner à plusieurs conceptions les mêmes logo, nom et coordonnées.

## Gérer les conceptions avec soin

Plus d’actions inclut Dupliquer et Supprimer. Dupliquer démarre une conception distincte pour une variante. Supprimer supprime définitivement une conception après confirmation. Vérifiez d'abord les rapports liés.

Avec la CLI, `./openldr report-design copy DESIGN_ID --name "Nouveau nom"` fait la même copie en brouillon que Dupliquer.

Restaurer dans Versions modifie la copie de travail et peut être annulé. Prévisualisez la conception restaurée avant de la publier volontairement. Une autre révision ne nécessite pas un autre rapport de bibliothèque pour la même conception.

Créer un rapport à partir de ce modèle ajoute une entrée de bibliothèque distincte. Il ne remplace pas Publier une révision. Une conception publiée absente de Rapports exige encore la création de bibliothèque.

## Référence facultative d'exercice

[Téléchargez la requête facultative de comptage pour rapports](https://openldr.online/docs-samples/user-guide/report-designer/report-count-query.json). Importez-la par Requête pour une référence. Ses paramètres Texte obligatoires nommés `from` et `to` restent valides pour les rapports utilisant une commande Plage de dates. Aucun exemple patient n'est requis. Utilisez votre requête approuvée pour les rapports habituels.

[Téléchargez le PDF d'exemple publié](https://openldr.online/docs-samples/user-guide/report-designer/published-summary.pdf) ou [son classeur exporté](https://openldr.online/docs-samples/user-guide/report-designer/summary-design.xlsx) pour comparer le résultat à une colonne. Ces fichiers contiennent uniquement un comptage nul.

## Résolution des problèmes

**Aucune colonne n'apparaît.** Choisissez Lier une requête, configurez les valeurs par défaut nécessaires et sélectionnez Charger les colonnes.

**Le canevas reste vide.** Incluez au moins une colonne liée, puis Charger les pages et Afficher les données. Lisez les erreurs de requête avant de changer la mise en page.

**Le statut d'enregistrement affiche une erreur.** Corrigez-la avant de publier. Un nouveau modèle exige un premier enregistrement explicite.

**Créer le rapport est indisponible.** Enregistrez la conception, puis remplissez Nom, Catégorie, Modèle et Requête principale dans le panneau Nouveau rapport.

**L'aperçu et la sortie diffèrent des lignes attendues.** Alignez les clés du modèle sur les identifiants de paramètres de requête. Vérifiez les valeurs par défaut et les bornes de dates SQL. L'exemple inclut les deux jours limites du calendrier.

**Un tableau s'imprime sur plusieurs pages.** Les données peuvent dépasser la première page. Utilisez Charger les pages et consultez le PDF pour vérifier le nombre réel.

**Rapports indique required parameter: period.** Définissez les deux dates dans Paramètres et relancez le rapport. Vérifiez que le modèle expose un filtre Plage de dates et que la requête déclare ses paramètres obligatoires.

## Guides associés

[Requête](/docs/query) crée les requêtes enregistrées. [Rapports](/docs/reports) exécute les entrées de bibliothèque et planifie les sorties. [Laboratoire](/docs/laboratory) configure l'identité partagée.

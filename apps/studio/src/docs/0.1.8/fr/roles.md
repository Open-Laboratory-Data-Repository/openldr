# Rôles

Un rôle regroupe des capacités, les permissions pour des actions précises. Attribuez les rôles dans Utilisateurs. Le panneau Utilisateurs attribue un seul rôle par personne.

Utilisez vos propres noms de rôles et besoins d'accès. Les images montrent un rôle temporaire Documentation reader dans une installation de test isolée. Aucune donnée d'entraînement n'est requise.

Voir les rôles permet de consulter les rôles. Gérer les rôles permet de les créer, modifier, supprimer ou attribuer. Ouvrir Utilisateurs exige aussi Voir les utilisateurs. Créer ou modifier les identités exige Gérer les utilisateurs. Administrateur est verrouillé. Les autres rôles système sont modifiables mais ne peuvent pas être supprimés.

Pour l'installation et la CLI, lisez [Commencer ici](/docs/start-here). Ce guide couvre la page Rôles.

## Inspecter un rôle avant de modifier les accès

Vérifiez ainsi les actions autorisées par un rôle existant.

### 1. Ouvrir Paramètres et Rôles

Ouvrez votre menu utilisateur en bas à gauche, choisissez **Paramètres**, puis **Rôles**.

![Ouvrez votre menu utilisateur en bas à gauche.](roles-guide-open-user-menu.png)

![Choisissez Paramètres dans votre menu utilisateur.](roles-guide-settings-menu.png)

![Sélectionnez Rôles dans la liste des sections de Paramètres.](roles-guide-roles-page.png)

### 2. Ouvrir le rôle

Sélectionnez la ligne d'un rôle. Lisez son nom, sa description et les capacités sélectionnées. Faites défiler le panneau pour lire chaque permission.

![Lisez le nom, la description et les capacités sélectionnées du rôle.](roles-guide-inspect-role.png)

### 3. Vérifier le verrouillage

Le rôle intégré Administrateur affiche un avertissement et des champs en lecture seule. Sélectionnez **Fermer** en haut à droite après consultation.

![Administrateur est verrouillé. Ses capacités ne peuvent pas être modifiées.](roles-guide-locked-role.png)

**Résultat attendu :** lire un rôle ne modifie pas ses permissions.

## Créer un rôle avec des permissions précises

Utilisez cette tâche si les rôles existants ne correspondent pas aux besoins du personnel. Définissez les actions nécessaires avant de sélectionner les capacités.

### 1. Ouvrir les actions de la page

Sélectionnez les points au-dessus de la table Rôles.

![Ouvrez le menu de points de Rôles.](roles-guide-create-actions.png)

### 2. Choisir Créer un rôle

Sélectionnez **Créer un rôle**.

![Choisissez Créer un rôle.](roles-guide-create-menu.png)

### 3. Saisir le nom

Utilisez un nom reconnu par votre équipe. L'exemple utilise `Documentation reader`.

![Saisissez un nom décrivant ce rôle.](roles-guide-name.png)

### 4. Vérifier le slug

**Identifiant** est l'identifiant du rôle. Le nom le remplit automatiquement jusqu'à votre première modification. Choisissez-le avec soin car il ne peut plus changer après création.

![Vérifiez l'identifiant. Il devient accessible en lecture seule après création.](roles-guide-slug.png)

### 5. Décrire le rôle

Indiquez son objectif dans **Description**. Les autres administrateurs sauront ainsi à qui l'attribuer.

![Décrivez qui doit utiliser ce rôle.](roles-guide-description.png)

### 6. Sélectionner les capacités

Activez chaque permission nécessaire. Lisez la description près de chaque interrupteur. L'exemple sélectionne **Voir les tableaux de bord**.

![Choisissez chaque permission nécessaire. L'exemple autorise la consultation des tableaux de bord.](roles-guide-capability.png)

### 7. Ouvrir les actions du panneau

Sélectionnez les points en haut du panneau Créer un rôle.

![Ouvrez le menu de points du panneau de rôle.](roles-guide-sheet-actions.png)

### 8. Créer le rôle

Sélectionnez **Créer**.

![Choisissez Créer pour enregistrer le rôle.](roles-guide-create-save.png)

**Résultat attendu :** le panneau se ferme et le rôle apparaît dans la liste. Le créer ne l'attribue à personne. Utilisez Utilisateurs pour l'attribuer.

![Le rôle créé apparaît avec sa description et son nombre de membres.](roles-guide-created-result.png)

## Modifier la description ou les permissions d'un rôle

Utilisez cette tâche lorsque les responsabilités des titulaires changent. Vérifiez qui possède ce rôle avant de modifier les accès.

### 1. Trouver le rôle

Saisissez son nom dans **Rechercher des rôles**. L'exemple recherche `Documentation`.

![Utilisez Rechercher des rôles pour trouver un rôle par son nom.](roles-guide-search.png)

### 2. Ouvrir les actions de la ligne

Sélectionnez les points de la ligne correspondante.

![Ouvrez les points du rôle correspondant.](roles-guide-row-actions.png)

### 3. Choisir Modifier

Sélectionnez **Modifier**. Sélectionner la ligne ouvre le même panneau.

![Choisissez Modifier pour modifier sa description ou ses permissions.](roles-guide-edit-menu.png)

### 4. Mettre à jour la description

Modifiez **Description** si l'objectif a changé. Vous pouvez aussi modifier Nom. Identifiant reste en lecture seule.

![Mettez à jour la description. Le slug reste en lecture seule.](roles-guide-edit-description.png)

### 5. Ajuster les permissions

Activez ou désactivez les capacités. L'exemple ajoute **Voir les rapports**.

Le nombre de membres à côté de **Capacités** indique combien d'utilisateurs ont ce rôle.

![Activez ou désactivez les capacités individuelles.](roles-guide-edit-capability.png)

### 6. Enregistrer le rôle

Ouvrez les points du panneau et sélectionnez **Enregistrer**.

![Choisissez Enregistrer pour conserver les modifications.](roles-guide-edit-save.png)

**Résultat attendu :** la liste affiche la description enregistrée. Les utilisateurs de ce rôle reçoivent ses permissions.

![La description mise à jour apparaît sur la ligne du rôle.](roles-guide-edited-result.png)

## Donner à un rôle les permissions d'un plugin

Faites-le après l'installation d'un plugin qui ajoute ses propres permissions. Elles apparaissent dans un groupe qui porte le nom du plugin.

1. Ouvrez votre menu utilisateur en bas à gauche, choisissez **Paramètres**, puis **Rôles**.
2. Trouvez le rôle, ouvrez les points de sa ligne et sélectionnez **Modifier**.
3. Faites défiler le panneau jusqu'au groupe qui porte le nom du plugin.
4. Activez chaque permission du plugin dont le rôle a besoin. Lisez la description près de chaque interrupteur.
5. Ouvrez les points du panneau et sélectionnez **Enregistrer**.

**Résultat attendu :** les personnes qui ont ce rôle peuvent lancer les actions du plugin qui demandent ces permissions. Si le plugin ne montre sa page qu'à certaines permissions, elles la voient maintenant dans le menu principal.

Administrateur reçoit toutes les permissions d'un plugin à son installation. Les autres rôles n'en reçoivent aucune tant que vous ne les activez pas.

## Supprimer un rôle personnalisé

Utilisez cette tâche seulement pour retirer les permissions accordées par ce rôle. Les rôles système ne peuvent pas être supprimés.

Une installation qui a exécuté une version de développement peut afficher un rôle **Reception**. C'est maintenant un rôle ordinaire. Vous pouvez donc le supprimer ici quand personne n'en a plus besoin.

### 1. Choisir Supprimer

Trouvez le rôle, ouvrez les points de sa ligne et sélectionnez **Supprimer**.

![Supprimer est disponible pour un rôle personnalisé.](roles-guide-delete-menu.png)

### 2. Confirmer le rôle et les effets

Lisez la confirmation. Les membres perdent les capacités accordées par ce rôle. Sélectionnez **Supprimer** pour confirmer ou **Annuler** pour le conserver.

![Vérifiez le nom du rôle et l'effet sur ses membres avant confirmation.](roles-guide-delete-confirm.png)

**Résultat attendu :** le rôle disparaît. La suppression est irréversible. Vérifiez les utilisateurs concernés après suppression.

![Le rôle supprimé n'apparaît plus dans la recherche.](roles-guide-deleted-result.png)

## Consulter les rôles sur téléphone

Utilisez la même page Rôles sur téléphone. Les colonnes larges peuvent nécessiter un défilement horizontal.

### 1. Rechercher le rôle

Saisissez son nom dans **Rechercher des rôles**.

![Recherchez les rôles sur téléphone. La table défile horizontalement.](roles-guide-phone-search.png)

### 2. Ouvrir ses paramètres

Sélectionnez la ligne du rôle. Faites défiler le panneau pour lire sa description et ses capacités. Sélectionnez **Fermer** en haut à droite pour revenir.

![Le panneau de rôle utilise la largeur du téléphone. Faites défiler pour consulter ses capacités.](roles-guide-phone-sheet.png)

## Exercice facultatif

Dans une installation de test, créez le rôle `Documentation reader`. Sélectionnez uniquement Voir les tableaux de bord. Ajoutez Voir les rapports avec la tâche de modification, puis supprimez le rôle d'exercice. Ne l'attribuez pas au personnel réel.

## Avant de modifier les accès

Administrateur est verrouillé. Les autres rôles système sont modifiables mais ne peuvent pas être supprimés. Un slug enregistré ne peut pas changer.

Un rôle personnalisé créé avec le slug d'un rôle système, comme `lab_technician`, bloque ce rôle système. CE ne crée pas le rôle système tant que le slug est pris. `openldr roles doctor` signale ce rôle comme BLOCKED et se termine avec le code 1. Déplacez ses personnes vers un autre rôle et supprimez-le. Le démarrage suivant crée le rôle système.

Créer un rôle ne l'attribue à personne. Les attributions se gèrent dans Utilisateurs. Vérifiez les personnes concernées avant de modifier ou supprimer un rôle attribué.

## Permissions des plugins et Trouver un patient

Les permissions d'un plugin restent sur les rôles qui les ont quand le plugin est désactivé ou retiré. Son groupe quitte la page Rôles, et les permissions n'ouvrent plus rien. Enregistrer le rôle les garde. Quand le plugin est réinstallé, son groupe revient avec les mêmes interrupteurs activés. Pour retirer une permission, désactivez-la pendant que le plugin est installé. `openldr roles doctor` liste comme conservées les permissions laissées par un plugin retiré.

**Trouver un patient** (`patients.find`), c'est-à-dire trouver un patient, est dans le groupe **Patients**. Elle permet à une page de plugin de trouver un patient dans les établissements de la personne, par un identifiant exact, ou par son nom avec la date de naissance complète. Elle n'ouvre pas l'index des patients. Une personne dont les données sont limitées à certains lieux la garde, et perd **Voir l’index des patients** (`patients.view`). Parmi les rôles système, seul Administrateur l'a.

## Dépannage

**Le rôle est en lecture seule.** Vérifiez s'il s'agit du rôle Administrateur verrouillé et si votre compte possède Gérer les rôles.

**Un nouveau rôle ne change aucun accès.** Créer le rôle enregistre seulement ses permissions. Utilisez Utilisateurs pour l'attribuer à la personne voulue.

**Le groupe d'un plugin manque.** Le plugin est désactivé ou retiré, ou il n'ajoute aucune permission. Vérifiez Marketplace.

**Une personne ne voit pas un plugin dans le menu principal.** Ses rôles n'ont pas la permission que demande le plugin, ou sa mise en page ne liste pas la page du plugin. Vérifiez ses rôles, puis la case du plugin sous **Pages des plugins** dans sa mise en page (voir [Dispositions](/docs/layouts)).

## Guides associés

[Commencer ici](/docs/start-here) explique la CLI installée et de développement. Utilisateurs explique l'attribution des rôles.

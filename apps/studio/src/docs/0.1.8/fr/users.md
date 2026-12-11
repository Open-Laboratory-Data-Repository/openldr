# Utilisateurs

Utilisez Utilisateurs pour trouver des comptes, modifier leurs profils, attribuer un rôle et contrôler les accès. Les rôles définissent les droits du compte. Le panneau Utilisateurs sélectionne un rôle par personne.

Utilisez vos comptes de personnel et vos décisions d'accès approuvées. Les images utilisent un compte fictif sur une installation de test isolée. Aucun jeu de données n'est nécessaire.

Voir les utilisateurs donne accès à l'annuaire. Gérer les utilisateurs permet de créer des comptes, modifier les profils et activer ou désactiver l'accès. Gérer les rôles permet d'attribuer les rôles. Réinitialiser les mots de passe et Forcer la déconnexion permettent les actions de sécurité correspondantes.

Créer des comptes, modifier les profils du fournisseur, réinitialiser les mots de passe et terminer les sessions du fournisseur exige une administration d'identité configurée. Sinon, la page demande de contacter l'administrateur du fournisseur d'identité. Les contrôles de rôle et d'accès OpenLDR restent disponibles. Avec la connexion propre à OpenLDR, ces actions sont toujours disponibles. Voir [Connexion et mots de passe](/docs/sign-in).

Pour l'installation et la ligne de commande, lisez [Commencer ici](/docs/start-here). Pour définir les droits des rôles, lisez [Rôles](/docs/roles).

## Créer un compte opérateur

Effectuez cette tâche lorsqu'une personne a besoin de son propre accès. Vérifiez le rôle requis avant de créer le compte.

### 1. Ouvrir Utilisateurs

Sélectionnez **Utilisateurs** dans le menu principal.

![Sélectionnez Utilisateurs dans le menu principal.](users-guide-open-users.png)

### 2. Choisir Nouvel utilisateur

Ouvrez les points de la page au-dessus de l'annuaire et sélectionnez **Nouvel utilisateur**. Si l'action est indisponible, contactez l'administrateur du fournisseur d'identité.

![Ouvrez le menu à points de Utilisateurs.](users-guide-page-actions.png)

![Choisissez Nouvel utilisateur.](users-guide-new-user.png)

### 3. Saisir le nom d'utilisateur

Saisissez le nom de connexion de la personne. L'exemple utilise `documentation.operator`.

![Saisissez le nom d'utilisateur du compte.](users-guide-username.png)

### 4. Choisir un mot de passe initial

Saisissez un **Mot de passe** initial, ou laissez-le vide et organisez l'activation via votre fournisseur d'identité. Un mot de passe initial impose un changement à la prochaine connexion. Transmettez les identifiants selon votre procédure approuvée. Avec la connexion propre à OpenLDR, il n'y a pas de fournisseur. Un compte créé sans mot de passe ne peut pas se connecter tant que vous n'avez pas réinitialisé son mot de passe.

![Saisissez un mot de passe initial ou laissez-le vide et organisez l'activation via le fournisseur.](users-guide-password.png)

### 5. Confirmer le mot de passe

Si vous avez saisi un mot de passe, répétez-le dans **Confirmer le mot de passe**.

![Saisissez de nouveau le même mot de passe initial.](users-guide-confirm-password.png)

### 6. Choisir le rôle

Sélectionnez le rôle autorisant les actions nécessaires à cette personne. Les nouveaux comptes ont **Technicien de laboratoire** par défaut.

![Choisissez le rôle adapté. L'exemple utilise Technicien de laboratoire.](users-guide-choose-role.png)

### 7. Compléter le profil

Remplissez les champs de votre formulaire Utilisateurs publié. Le formulaire illustré demande le prénom, le nom et l'adresse électronique. Le vôtre peut proposer d'autres champs. Un formulaire publié est facultatif pour créer un compte.

![Complétez le formulaire Utilisateurs publié. Ce formulaire de test demande le nom et l'adresse électronique.](users-guide-profile.png)

### 8. Créer le compte

Ouvrez les points du panneau et sélectionnez **Créer**. Si l'attribution du rôle échoue après l'enregistrement du compte, choisissez un rôle valide et réessayez dans le même panneau.

![Ouvrez les points du panneau Nouvel utilisateur.](users-guide-sheet-actions.png)

![Choisissez Créer pour enregistrer le compte et le rôle.](users-guide-create-user.png)

**Résultat attendu :** le panneau se ferme et le nouveau compte apparaît Actif dans l'annuaire.

![Le compte apparaît Actif avec son nom et son adresse électronique.](users-guide-created-result.png)

## Modifier un profil ou attribuer un autre rôle

Effectuez cette tâche lorsque les coordonnées ou responsabilités changent. Changer le rôle change les droits accordés à la personne.

### 1. Trouver le compte

Recherchez par nom d'utilisateur, nom ou adresse électronique. La recherche couvre tout l'annuaire.

![Recherchez dans tout l'annuaire par nom d'utilisateur, nom ou adresse électronique.](users-guide-search-user.png)

### 2. Ouvrir ses actions

Sélectionnez les points du bon compte.

![Ouvrez les points du bon utilisateur.](users-guide-row-actions.png)

### 3. Choisir Modifier

Sélectionnez **Modifier**. Sélectionner la ligne ouvre le même panneau. Sans administration d'identité disponible, le menu affiche **Modifier le rôle**.

![Choisissez Modifier pour ouvrir le profil et le rôle.](users-guide-edit-user.png)

### 4. Modifier le profil

Modifiez les champs fournis par votre formulaire Utilisateurs. Le nom d'utilisateur ne peut pas être changé ici.

![Modifiez les champs de profil fournis par votre formulaire Utilisateurs.](users-guide-edit-profile.png)

### 5. Choisir le rôle

Ouvrez **Rôle** et sélectionnez le rôle requis. L'exemple choisit **Auditeur système**. La feuille affiche un seul rôle. Si d'autres rôles ont été ajoutés avec `openldr user assign-role`, l'enregistrement les conserve.

![Choisissez un autre rôle. L'exemple passe à Système Auditor.](users-guide-change-role.png)

### 6. Enregistrer le compte

Ouvrez les points du panneau et sélectionnez **Enregistrer**.

![Choisissez Enregistrer dans les points du panneau.](users-guide-save-user.png)

**Résultat attendu :** le panneau se ferme et l'annuaire montre le profil enregistré. Rouvrez le compte pour consulter son rôle enregistré.

![Le profil enregistré apparaît dans le tableau Utilisateurs.](users-guide-edited-result.png)

## Désactiver l'accès d'un compte

Effectuez cette tâche lorsqu'une personne ne doit plus se connecter. Vous ne pouvez pas désactiver votre propre compte par son menu de ligne.

### 1. Choisir Désactiver

Trouvez le compte. Ouvrez les points de sa ligne et sélectionnez **Désactiver**.

![Choisissez Désactiver pour le bon utilisateur.](users-guide-disable-menu.png)

### 2. Confirmer le compte

Vérifiez le nom d'utilisateur dans la confirmation. Sélectionnez **Désactiver** pour continuer.

![Vérifiez le nom du compte avant de sélectionner Désactiver.](users-guide-disable-confirm.png)

### 3. Ouvrir Statut

Les comptes désactivés disparaissent de la liste Actif par défaut. Ouvrez **Statut**.

![Utilisez Statut pour trouver un compte désactivé.](users-guide-status-filter.png)

### 4. Choisir Désactivé

Sélectionnez **Désactivé**.

![Choisissez Désactivé.](users-guide-disabled-option.png)

**Résultat attendu :** le compte apparaît avec le statut Désactivé. La désactivation de l'accès conserve le compte et son profil.

![Le compte apparaît avec le statut Désactivé.](users-guide-disabled-result.png)

## Rétablir l'accès d'un compte

Effectuez cette tâche lorsqu'une personne désactivée doit pouvoir se reconnecter.

### 1. Choisir Activer

Trouvez le compte avec Statut réglé sur Désactivé ou Tous les statuts. Ouvrez les points de sa ligne et sélectionnez **Activer**.

![Choisissez Activer pour rétablir l'accès du compte.](users-guide-enable-menu.png)

### 2. Confirmer le compte

Vérifiez le nom d'utilisateur, puis sélectionnez **Activer**.

![Vérifiez le compte, puis confirmez Activer.](users-guide-enable-confirm.png)

### 3. Revenir à Actif

Ouvrez **Statut** et choisissez **Actif**.

![Choisissez Actif pour trouver le compte réactivé.](users-guide-active-option.png)

**Résultat attendu :** le compte revient dans la liste Actif.

![Le compte revient dans la liste Actif.](users-guide-enabled-result.png)

## Réinitialiser un mot de passe

Effectuez cette tâche lorsqu'un compte a besoin d'un nouveau mot de passe. L'administration d'identité et Réinitialiser les mots de passe sont requis.

### 1. Ouvrir Réinitialiser le mot de passe

Trouvez le compte. Ouvrez les points de sa ligne et sélectionnez **Réinitialiser le mot de passe**.

![Choisissez Réinitialiser le mot de passe pour le bon compte.](users-guide-reset-menu.png)

### 2. Saisir un nouveau mot de passe

Saisissez **Nouveau mot de passe**. **Générer** crée un mot de passe et remplit les deux champs. L'œil le révèle et Copy le copie.

![Saisissez un nouveau mot de passe. Générer peut remplir les deux champs.](users-guide-reset-new-password.png)

### 3. Confirmer le nouveau mot de passe

Saisissez le même mot de passe dans **Confirmer le mot de passe**. Générer l'a déjà rempli.

![Saisissez de nouveau le même nouveau mot de passe.](users-guide-reset-confirm-password.png)

### 4. Choisir s'il est temporaire

Gardez **Exiger le changement du mot de passe à la prochaine connexion** coché pour un mot de passe temporaire. Décochez uniquement si la personne doit utiliser directement ce mot de passe.

![Gardez Require password change actif pour un mot de passe temporaire, ou désactivez-le si nécessaire.](users-guide-reset-change.png)

### 5. Réinitialiser le mot de passe

Sélectionnez **Réinitialiser le mot de passe**. Transmettez le mot de passe de manière sûre selon votre procédure approuvée.

![Sélectionnez Réinitialiser le mot de passe après avoir vérifié le choix de changement de mot de passe.](users-guide-reset-submit.png)

**Résultat attendu :** la page confirme la réinitialisation. Avec l'option temporaire par défaut, la personne doit le changer à sa prochaine connexion.

![La page confirme la réinitialisation du mot de passe.](users-guide-reset-result.png)

## Terminer les sessions du fournisseur d'un utilisateur

Effectuez cette tâche lorsque les sessions existantes du fournisseur doivent se terminer. L'administration d'identité et Forcer la déconnexion sont requis. Avec la connexion propre à OpenLDR, elle termine les sessions OpenLDR de la personne.

### 1. Choisir Forcer la déconnexion

Trouvez le compte. Ouvrez les points de sa ligne et sélectionnez **Forcer la déconnexion**. Vous ne pouvez pas utiliser cette action sur vous-même ici.

![Choisissez Forcer la déconnexion pour terminer les sessions du fournisseur de cet utilisateur.](users-guide-logout-menu.png)

### 2. Confirmer le compte

Vérifiez le nom d'utilisateur et sélectionnez **Forcer la déconnexion**.

![Confirmez Forcer la déconnexion pour le bon compte.](users-guide-logout-confirm.png)

**Résultat attendu :** la page confirme la fermeture de toutes les sessions. Cette action ne désactive pas le compte.

![La page confirme la fermeture de toutes les sessions.](users-guide-logout-result.png)

## Créer une clé d'accès pour une IA

Effectuez cette tâche lorsqu'un agent IA ou un script doit lancer des commandes `openldr` sous son propre compte. Il agit avec la clé, sans qu'une personne se connecte. Cela exige Gérer les utilisateurs. Créez d'abord le compte de l'IA avec **Créer un compte opérateur** plus haut. Laissez **Mot de passe** vide, et choisissez le rôle le plus restreint qui suffit au travail.

1. Sélectionnez **Utilisateurs** dans le menu principal.
2. Recherchez le compte de l'IA par son nom d'utilisateur.
3. Ouvrez les points de sa ligne et sélectionnez **Clés d'accès**.
4. Ouvrez les points en haut à droite du panneau et sélectionnez **Nouvelle clé**.
5. Saisissez un nom dans **Nom**, par exemple `claude-test`.
6. Sélectionnez **Expire le** et choisissez le dernier jour où la clé peut fonctionner.
7. Ouvrez les points de **Nouvelle clé** et sélectionnez **Créer la clé**.
8. Sélectionnez le bouton de copie à côté de **Clé**, puis collez la clé là où l'IA la lit.

**Résultat attendu :** la clé s'affiche une seule fois, avec « Cette clé ne pourra plus être affichée. Copiez-la maintenant. » Le tableau liste la clé comme Active, avec son nom et les premiers caractères de la clé.

Donnez à l'IA la clé et l'adresse du serveur. Elle ne peut lancer que les commandes que son rôle autorise. Elle ne peut pas lancer les commandes qui travaillent sur la base de données elle-même, ni inscrire son travail sous un autre nom. Chaque commande qu'elle lance figure dans le journal Audit sous son compte, avec le nom de la clé. La page du site web **Connexion du CLI et clés d'accès** montre comment un programme utilise la clé. Ces étapes n'ont pas été vérifiées à l'écran. Les libellés viennent des textes de Studio.

La même clé sert aussi à une application d'IA qui parle à OpenLDR par MCP, à l'adresse `/api/mcp` du serveur. La page du site web **Accès IA avec MCP** montre comment la régler.

## Révoquer une clé d'accès

Effectuez cette tâche lorsque le travail de l'IA est terminé, ou lorsqu'une clé a pu fuiter.

1. Sélectionnez **Utilisateurs** dans le menu principal.
2. Recherchez le compte par son nom d'utilisateur.
3. Ouvrez les points de sa ligne et sélectionnez **Clés d'accès**.
4. Trouvez la clé par son nom et ses premiers caractères.
5. Ouvrez les points au bout de la ligne de la clé et sélectionnez **Révoquer**.
6. Vérifiez le nom de la clé dans la confirmation, puis sélectionnez **Révoquer**.

**Résultat attendu :** le statut de la clé passe à Révoquée. Un programme qui l'utilise est refusé dès son appel suivant. Une commande qu'il a déjà lancée continue jusqu'à sa fin. Une révocation est définitive. Créez une nouvelle clé si l'IA a de nouveau besoin d'accès.

## Limiter les données d'un utilisateur à certains lieux

Faites-le quand une personne ne doit voir les chiffres des tableaux de bord que pour son établissement, son district ou sa région. Il faut le droit de gérer les rôles.

1. Sélectionnez **Utilisateurs** dans le menu principal.
2. Trouvez le compte, ouvrez les points de sa ligne et sélectionnez **Modifier**.
3. Sélectionnez **Données** et choisissez **Limité**.
4. Sélectionnez **Ajouter une région**, **Ajouter un district** ou **Ajouter un établissement**, puis choisissez un lieu. Recommencez pour chaque lieu.
5. Ouvrez les points en haut à droite de la feuille et sélectionnez **Enregistrer**.

**Résultat attendu :** la feuille se ferme. À sa prochaine connexion, les tableaux de bord de la personne ne comptent que les demandes envoyées depuis les lieux listés, ou analysées dans ces lieux. Choisissez **Tout** sous **Données** pour retirer la limite.

Les lieux viennent du registre des établissements : on les choisit, on ne les tape jamais. Un district est listé avec sa région, car deux régions peuvent avoir un district du même nom. Une limite liste au plus 300 lieux ; au-delà, choisissez leur district ou leur région. **Limité** sans aucun lieu ne montre aucun chiffre de tableau de bord.

Un utilisateur limité perd ces droits, quel que soit son rôle : rapports, patients, requêtes, exports, workflows, connecteurs, audit, activité, corrections en attente, registre des établissements et synchronisation. Il ne peut ni créer ni modifier de tableau de bord, et un widget écrit en SQL affiche **Non disponible avec votre limite de données**. Il garde les formulaires. Sur un formulaire, la limite décide de l'établissement qu'il peut saisir et des saisies qu'il voit. Lisez [Formulaires](/docs/forms). La limite ne couvre pas la recherche de patients dans un formulaire. Pour les patients, il perd **Voir l’index des patients** (`patients.view`), **Voir les identifiants des patients** (`patients.view_identifiers`) et **Gérer l’index des patients** (`patients.manage`). Il garde **Trouver un patient** (`patients.find`), c'est-à-dire trouver un patient, quand son rôle le lui donne. Une page de plugin, comme une page de laboratoire, peut alors trouver un patient dans ses propres établissements, par un identifiant exact, ou par son nom avec la date de naissance complète. Il ne peut pas parcourir la liste des patients. Lisez [Rôles](/docs/roles).

## Utiliser Utilisateurs sur un téléphone

Utilisez le même annuaire et le même panneau de compte sur un téléphone. Les colonnes larges peuvent nécessiter un défilement horizontal.

### 1. Trouver le compte

Recherchez par nom d'utilisateur, nom ou adresse électronique.

![Recherchez un compte sur un téléphone.](users-guide-phone-search.png)

### 2. Ouvrir le compte

Sélectionnez sa ligne. Faites défiler le panneau Utilisateur pour lire le profil et le rôle. Sélectionnez **Fermer** en haut à droite pour revenir.

![Le panneau Utilisateur utilise la largeur du téléphone. Faites défiler pour lire les champs du profil.](users-guide-phone-profile.png)

## Envoyer un courriel de réinitialisation si la messagerie est configurée

Les points du compte proposent aussi **Envoyer un e-mail de réinitialisation**. Cette action demande au fournisseur d'identité d'envoyer un lien de réinitialisation. Vérifiez d'abord l'adresse et la configuration d'envoi du fournisseur. Le test documenté n'a envoyé aucun courriel. La connexion propre à OpenLDR n'a pas d'e-mail de réinitialisation, donc Studio y masque cette action.

## Exercice facultatif

Utilisez une installation de test et un opérateur fictif. Suivez les tâches avec votre nom d'utilisateur de test et une adresse example.invalid. Ne testez ni la désactivation, ni la réinitialisation, ni la fermeture forcée sur le compte d'autrui sans autorisation.

## Limites

Utilisateurs ne permet pas de supprimer un compte. Désactivez l'accès lorsqu'il ne doit plus se connecter. Les champs sous Rôle dépendent de votre formulaire Utilisateurs publié. OpenLDR ne peut pas configurer l'envoi des courriels du fournisseur ici.

Une clé n'est affichée qu'une fois, à sa création. Studio n'en garde aucune copie. Une date d'expiration désigne la fin de ce jour dans le fuseau horaire de votre navigateur. Sur une installation Keycloak ou OIDC, donnez ses rôles au compte de l'IA ici, dans Utilisateurs. Désactiver le compte seulement dans le fournisseur d'identité n'arrête pas ses clés. Désactivez-le ici, ou révoquez la clé.

## Résolution des problèmes

**Nouvel utilisateur ou les actions de mot de passe manquent.** Lisez l'avis au-dessus de l'annuaire. Demandez à l'administrateur du fournisseur d'identité de configurer l'administration des comptes.

**Le compte disparaît après un changement de statut.** Réglez Statut sur Actif, Désactivé ou Tous les statuts pour le retrouver.

**Le compte est enregistré, mais l'attribution du rôle échoue.** Gardez le panneau ouvert, choisissez un rôle valide et enregistrez de nouveau. Ne retirez pas la dernière personne capable de gérer les rôles.

**Clés d'accès manque dans les points de la ligne.** Cela exige Gérer les utilisateurs. Demandez à un administrateur.

**Le bouton de copie ne copie pas.** En HTTP simple sur une autre adresse, le navigateur peut bloquer la copie. Sélectionnez la clé dans **Clé** et copiez-la à la main.

**L'IA reçoit « This account lacks the capability ».** Son rôle n'autorise pas cette commande. Donnez-lui un rôle qui l'autorise, ou laissez le refus.

**La clé n'est pas créée.** Studio affiche « Impossible de créer la clé : create access key failed: name holds a control character, such as a tab or a line break ». Le nom contient une tabulation ou un saut de ligne à l'intérieur. Saisissez de nouveau le nom.

## Guides associés

Lisez [Rôles](/docs/roles) pour définir les droits. Lisez [Commencer ici](/docs/start-here) pour l'installation et la ligne de commande. Le même travail sur les comptes se fait en ligne de commande avec `openldr user create`, `openldr user show` et `openldr user set-role`. La page CLI du site web les décrit.

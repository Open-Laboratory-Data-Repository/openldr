# Synchronisation distribuée

Synchronisation distribuée relie une installation de laboratoire à une installation centrale OpenLDR. Le laboratoire envoie ses dossiers cliniques. Le central fournit la configuration et la terminologie partagées que le laboratoire lit.

Vous avez besoin de **Voir la synchronisation** pour lire les états et événements. **Gérer la synchronisation** permet la configuration, la gestion des sites et les décisions sur les divergences. Le central inscrit les laboratoires dans Paramètres, Sites. Le laboratoire configure sa liaison dans Paramètres, Synchronisation distribuée.

Pour une liaison réelle, obtenez l'identifiant du site, l'URL centrale, l'émetteur OIDC, l'identifiant client et le secret à usage unique lors de l'inscription centrale. Celle-ci exige l'administration des clients Keycloak. Gardez ces valeurs privées et utilisez HTTPS.

Les images montrent les véritables paramètres et un central local délibérément indisponible. Les exemples vérifient la configuration et l'inspection des échecs. Ils ne montrent pas de transfert réussi et n'inventent pas d'identifiants d'inscription. Aucun fichier d'exemple n'est requis.

## Inscrire le laboratoire sur le central

L'administrateur central inscrit d'abord le laboratoire. L'opérateur du laboratoire saisit ensuite les valeurs affichées par le central.

### 1. Ouvrir Sites sur le central

Ouvrez **Paramètres**, puis **Sites**.

![Le central gère les laboratoires inscrits dans Paramètres, Sites.](sync-guide-sites.png)

### 2. Ouvrir Inscrire un site

Ouvrez le menu à points en haut à droite de la liste et sélectionnez **Inscrire un site**. Tant que la liste est vide, la page affiche aussi un bouton **Inscrire un site**.

Si le menu ne contient pas **Inscrire un site**, la page indique que l'inscription des sites n'est pas disponible avec la configuration de connexion de ce serveur. Le central a alors d'abord besoin de l'administration des clients Keycloak. Consultez [Dépannage](#depannage).

![Un central sans administration des clients Keycloak indique que l'inscription des sites n'est pas disponible.](sync-guide-admin-unavailable.png)

### 3. Renseigner le site

Saisissez un **ID du site** stable en minuscules et l'**URL centrale** publique. **Nom (facultatif)** aide à retrouver le site dans la liste. Pour deux installations sur un même ordinateur, consultez [Central sur le même ordinateur](#central-sur-le-meme-ordinateur).

### 4. Inscrire et copier les valeurs

Sélectionnez **Inscrire**. Copiez l'identifiant client, le secret client, l'émetteur OIDC et l'URL centrale dans un endroit privé. Le secret n'apparaît qu'une seule fois.

### 5. Fermer les identifiants

Sélectionnez **Terminé**.

**Résultat attendu :** le laboratoire figure dans la liste Sites et vous avez les cinq valeurs dont son opérateur a besoin : identifiant du site, URL centrale, émetteur OIDC, identifiant client et secret client.

## Saisir les valeurs d'inscription au laboratoire

Utilisez les valeurs fournies par l'administrateur central. Les valeurs des captures désignent seulement un service de test local inexistant.

### 1. Ouvrir Synchronisation distribuée

Au laboratoire, ouvrez **Paramètres**, puis **Synchronisation distribuée**.

![Le laboratoire configure sa liaison dans Paramètres, Synchronisation distribuée.](sync-guide-open.png)

### 2. Choisir Paramètres

Restez sur l'onglet **Paramètres**.

![Restez sur Paramètres pour configurer le laboratoire.](sync-guide-settings.png)

### 3. Vérifier Activer la synchronisation

Gardez **Activer la synchronisation** désactivé pendant la saisie. Activez-le lorsque les valeurs sont prêtes. Désactivé, il laisse les deux traitements en attente.

![Activer la synchronisation contrôle l'exécution des traitements d'envoi et de réception.](sync-guide-enabled.png)

### 4. Choisir Sens

Utilisez Envoyer vers le central pour les seules données du laboratoire, Récupérer depuis le central pour la seule configuration partagée, ou **Bidirectionnelle** pour les deux.

![Choisissez Envoyer vers le central, Récupérer depuis le central ou Bidirectionnelle.](sync-guide-direction.png)

### 5. Saisir URL du central

Utilisez l'adresse publique HTTPS fournie à l'inscription. L'image utilise une adresse locale HTTP absente et ne représente pas une configuration de production.

![Utilisez l'adresse centrale accessible fournie à l'inscription. Cette image utilise une adresse de test locale absente.](sync-guide-central.png)

### 6. Saisir Identifiant du site

Utilisez l'identifiant stable attribué par le central. N'inventez pas un autre identifiant pour un client inscrit.

![Utilisez l'identifiant exact du site inscrit.](sync-guide-site.png)

## Saisir les identifiants du site et enregistrer

Continuez dans l'onglet Paramètres. Utilisez les identifiants fournis pour ce laboratoire par le central. Laissez un secret existant vide uniquement pour le conserver.

### 1. Saisir l'émetteur et l'identifiant client

Copiez exactement **URL de l'émetteur OIDC** et **Identifiant client** depuis l'inscription centrale.

![Utilisez l'émetteur OIDC et l'identifiant client fournis par le central.](sync-guide-issuer.png)

### 2. Saisir le secret à usage unique

Remplissez **Secret client**. Le champ est masqué et accessible uniquement en écriture. La capture contient une valeur fictive qui ne peut pas authentifier.

![Saisissez le secret à usage unique. Il reste masqué. Cette valeur fictive est inutilisable.](sync-guide-secret.png)

### 3. Définir l'intervalle

Choisissez **Intervalle de synchronisation (minutes)** entre 1 et 1440. La valeur par défaut est 15.

![Choisissez un intervalle de synchronisation entre 1 et 1440 minutes.](sync-guide-interval.png)

En dessous, activez **Garder un lien direct avec le central** si ce site a une connexion stable. Les plans et les tâches utilisateur du central arrivent alors en quelques secondes, et non à la synchronisation suivante. Le site garde pour cela un appel ouvert vers le central. Chaque changement attend toujours l'approbation d'un administrateur du site. Désactivé, les changements arrivent à la synchronisation suivante. Réglé en ligne de commande avec `openldr settings sync set liveLink true`, il prend effet au prochain démarrage du serveur.

### 4. Ouvrir les actions de l'onglet

Activez Activer la synchronisation quand tout est prêt. **Enregistrer** se trouve dans le menu à points, à droite de la barre d'onglets. Tant que des modifications ne sont pas enregistrées, une barre sous les onglets affiche aussi un bouton **Enregistrer**.

![Les points de la barre d'onglets contiennent Enregistrer.](sync-guide-actions.png)

### 5. Enregistrer la configuration

Sélectionnez **Enregistrer** dans la barre ou dans le menu à points. Avant l'enregistrement, rien ne s'applique sur cette page, et Studio demande confirmation avant de la quitter. Les modifications démarrent, arrêtent ou reconfigurent immédiatement les traitements, sans redémarrer l'API.

![Enregistrer applique la configuration sans redémarrer l'API.](sync-guide-save.png)

**Résultat attendu :** une liaison valide peut s'authentifier et transférer les données. Une notification d'enregistrement prouve l'acceptation des paramètres, pas l'accès au central.

Si le laboratoire a servi avant d'être relié, l'enregistrement donne l'identifiant de site à ces enregistrements antérieurs, et la notification indique combien seront envoyés. La terminologie reste celle du central et n'est jamais envoyée.

## Lire l'activité réelle de synchronisation

Utilisez Activité pour établir si la liaison enregistrée fonctionne réellement.

### 1. Ouvrir Activité

Sélectionnez l'onglet **Activité**. Lisez les états d'envoi et de réception, Envois en attente, Dernière vérification et Dernier succès.

![Activité montre l'état actuel des traitements et les événements.](sync-guide-activity.png)

### 2. Demander un cycle

Ouvrez les points de l'onglet et choisissez **Synchroniser maintenant** pour demander un cycle immédiat. Aucun cycle ne démarre si la synchronisation est désactivée.

![Synchroniser maintenant demande un cycle immédiat.](sync-guide-now.png)

### 3. Lire la ligne d'événement

Lisez l'événement, la direction, le nombre d'enregistrements et le détail. Cet exemple enregistre un véritable échec car son central local n'existe pas.

![Le central local absent produit un véritable événement d'échec, pas une liaison réussie.](sync-guide-failed-row.png)

### 4. Ouvrir l'événement

Sélectionnez sa ligne pour ouvrir le panneau **Événement de synchronisation**.

![Ouvrez un événement pour lire son erreur complète et ses métadonnées.](sync-guide-detail.png)

### 5. Lire l'erreur complète

Lisez l'erreur et les métadonnées. Corrigez le problème précis de connexion, d'identité ou de données avant de réessayer.

![Lisez l'échec réseau réel avant de modifier les paramètres.](sync-guide-error.png)

**Résultat attendu :** une liaison réussie affiche des événements réussis, des curseurs qui avancent et une file en attente qui diminue. L'exemple prouve uniquement la visibilité des échecs.

## Arrêter la synchronisation et modifier sans risque

Utilisez l'interrupteur général pour suspendre les deux traitements sans supprimer les valeurs de connexion enregistrées.

### 1. Enregistrer avec Activer la synchronisation désactivé

Fermez l'événement, revenez dans Paramètres, désactivez Activer la synchronisation, puis ouvrez les points et choisissez Enregistrer.

![Enregistrer avec Activer la synchronisation désactivé arrête les deux traitements.](sync-guide-disable-save.png)

### 2. Conserver le secret enregistré pendant les modifications

Rouvrez ou rechargez Paramètres. Le secret reste vide avec l'indication qu'un secret est enregistré. Laissez-le vide pour le conserver en modifiant les autres champs.

![Un secret enregistré reste vide pendant les modifications des autres champs.](sync-guide-secret-kept.png)

**Résultat attendu :** les deux traitements s'arrêtent. La liaison de test fictive reste désactivée après la démonstration.

## Utiliser les paramètres de synchronisation sur téléphone

Le formulaire défile verticalement à la largeur d'un téléphone. Les tables d'événements larges défilent dans leur propre zone.

### 1. Lire les champs de connexion

Ouvrez Synchronisation distribuée, Paramètres et faites défiler jusqu'au champ voulu.

![Les champs de paramètres s'empilent à la largeur d'un téléphone.](sync-guide-phone-settings.png)

### 2. Consulter Activité

Utilisez Activité pour l'état actuel et les événements. Ouvrez une ligne pour lire tous ses détails.

![Activité reste disponible sur téléphone.](sync-guide-phone-activity.png)

## Valeurs fournies par l'inscription centrale

Sur un central disposant de l'administration des clients Keycloak, ouvrez Sites, ses points, puis Inscrire un site. Fournissez un ID du site stable en minuscules, un Nom facultatif et la URL centrale publique. L'inscription crée un client nommé sync-<siteId> et son association de jeton site_id.

Le résultat affiche l'identifiant client, le secret client, l'émetteur OIDC et l'URL centrale. Copiez le secret en privé avant de fermer. Il n'apparaît qu'une fois. Un secret perdu exige Renouveler le secret sur la ligne du site et une mise à jour au laboratoire. Révoquer supprime le client et marque le site révoqué.

Le compte de service central doit avoir manage-clients et view-clients dans le realm Keycloak.

## Voir l'état de chaque site

Sur le central, l'informatique voit le dernier rapport de chaque site inscrit : sa version d'OpenLDR, le type d'installation, ses plugins et l'état de sa synchronisation. Il faut **Gérer les sites depuis le central**. Le rôle Administrateur l'a. Avec cette seule permission, Sites est une liste en lecture seule avec l'état de chaque site. Inscrire un site et changer ses identifiants demandent **Gérer la synchronisation**.

### 1. Ouvrir Sites sur le central

Ouvrez **Paramètres**, puis **Sites**. Le tableau affiche **État**, **Version** et **Dernier rapport** pour chaque site.

### 2. Lire le badge d'état

- **En bon état** : le central a reçu un rapport récemment, et le site ne signale aucun envoi ou réception en échec, aucune quarantaine ni divergence.
- **À vérifier** : un envoi ou une réception a échoué après sa dernière réussite, ou un enregistrement est en quarantaine ou en divergence.
- **Sans nouvelles** : aucun rapport depuis plus de trois intervalles de synchronisation du site.
- **Jamais signalé** : le central n'a encore aucun rapport de ce site.

### 3. Ouvrir le rapport

Ouvrez le menu à points du site et choisissez **Voir le rapport**. Le panneau montre la version, l'installation, le dernier envoi et la dernière réception avec l'erreur éventuelle, ce qui attend d'être envoyé, le disque libre, et les plugins et packs installés.

**Résultat attendu :** un site dont la synchronisation est active montre sa version et un **Dernier rapport** récent. Un site n'envoie son rapport que lorsque la synchronisation est active : une fois au démarrage d'OpenLDR, puis une fois par intervalle de synchronisation.

## Définir le plan d'un site

Sur le central, l'informatique peut prévoir les plugins, les packs de contenu et les paramètres de synchronisation d'un site. Il faut **Gérer les sites depuis le central**. Rien ne change sur le site tant que son administrateur n'approuve pas le plan. Le guide [Changements du central](/docs/central-changes) montre le côté du site.

### 1. Ouvrir le plan du site

Ouvrez **Paramètres**, puis **Sites**. Ouvrez le menu à points du site, choisissez **Voir le rapport**, puis l'onglet **Plan**.

### 2. Ajouter ou modifier ce que le site doit avoir

Ouvrez le menu à points à côté des onglets et choisissez **Ajouter un plugin**, **Ajouter un pack de contenu** ou **Ajouter un paramètre**. Saisissez l'ID et la version, puis ouvrez le menu à points de cette fiche et choisissez **Terminé**. Pour modifier ou retirer une ligne, utilisez le menu à points de la ligne.

### 3. Enregistrer le plan

Ouvrez le menu à points à côté des onglets et choisissez **Enregistrer le plan**.

**Résultat attendu :** Un message donne la nouvelle révision. **Réponse du site** indique que le central attend l'approbation du site. Quand le site approuve ou refuse, sa réponse s'affiche ici en quelques secondes, avec toute étape en échec et son erreur. Si le site ne peut pas joindre le central à ce moment, la réponse arrive avec sa synchronisation suivante.

Pour donner à un site le même plan qu'un autre, choisissez **Copier le plan d’un autre site** et choisissez le site.

Pour mettre à jour OpenLDR sur le site, ouvrez le menu à points à côté des onglets et choisissez **Définir la version d’OpenLDR**. Saisissez une version comme `0.1.16`, ou laissez vide pour aucune. Le site ne se met à jour qu'après l'approbation de son administrateur. Un plan ne ramène jamais OpenLDR en arrière.

Un plan ne peut pas retirer un plugin ou un pack. Le retirer du plan le laisse installé sur le site.

## Demander à un site d'ajouter ou de réinitialiser un utilisateur

Sur le central, l'informatique peut demander à un site d'ajouter un utilisateur, de le désactiver ou de réinitialiser son mot de passe. Il faut **Gérer les sites depuis le central**. Rien ne se passe tant que l'administrateur du site n'approuve pas la demande.

### 1. Ouvrir les utilisateurs du site

Ouvrez **Paramètres**, puis **Sites**. Ouvrez le menu à points du site, choisissez **Voir le rapport**, puis l'onglet **Utilisateurs**.

### 2. Envoyer une demande

Ouvrez le menu à points à côté des onglets et choisissez **Ajouter un utilisateur**, **Désactiver l'utilisateur** ou **Réinitialiser le mot de passe**. Saisissez le nom d'utilisateur et, pour un nouvel utilisateur, son rôle sur le site. Ouvrez le menu à points de cette fiche et choisissez **Envoyer**. Une désactivation ou une réinitialisation demande d'abord une confirmation.

### 3. Lire le nouveau mot de passe

Quand le site a approuvé un nouvel utilisateur ou une réinitialisation, ouvrez le menu à points de la demande et choisissez **Afficher le mot de passe**. Vous seul, qui l'avez demandé, le voyez, une seule fois, dans les 7 jours qui suivent la réception de la réponse du site par le central. Une désactivation n'a pas de mot de passe.

**Résultat attendu :** La demande affiche **En attente sur le site** jusqu'à l'action de son administrateur, puis **Fait**, **Refusée** ou **En échec** avec la raison.

## Faire confiance au TLS central sur le serveur du laboratoire

Accepter un certificat autosigné dans le navigateur ne le rend pas fiable pour le serveur du laboratoire. Le serveur du laboratoire tient sa propre liste.

Au laboratoire, ouvrez **Paramètres**, puis **Réseau**, et ajoutez le certificat du central. Comparez son empreinte avec celle que vous donne l'administrateur du central, puis enregistrez et redémarrez OpenLDR. Le guide [Réseau](/docs/network) donne les étapes.

Le certificat doit correspondre au nom d'hôte ou à l'IP centrale, y compris son Subject Alternative Name. Gardez la validation normale des certificats.

Une installation faite avant la page Réseau peut afficher la liste comme définie hors d'OpenLDR. Elle fait alors toujours confiance au fichier que désigne son réglage `NODE_EXTRA_CA_CERTS`, comme avant. Le guide d'environnement du site web explique comment la déplacer.

## Central sur le même ordinateur

Pour un test, le central et le laboratoire peuvent être deux installations sur un seul ordinateur. Dans le serveur du laboratoire, `localhost` désigne le laboratoire lui-même, donc le central n'y est pas. Utilisez `host.docker.internal`, un nom de cet ordinateur. Le certificat que l'installateur crée pour le central le contient. Si le central utilise votre propre certificat, utilisez plutôt un nom que ce certificat contient et que le serveur du laboratoire peut joindre :

- Au central, inscrivez le site avec l'URL du central `https://host.docker.internal:<port HTTPS du central>`.
- Au laboratoire, saisissez cette URL du central. Pour **URL de l'émetteur OIDC**, utilisez celle de l'inscription en remplaçant `localhost` par `host.docker.internal`.
- Faites confiance au certificat du central sur le laboratoire, comme l'indique la section ci-dessus.

Une installation faite avant la mise en place de ce nom peut ne pas le connaître sous Linux, et la synchronisation affiche alors **fetch failed**. Relancez l'installateur dans le dossier de cette installation : il met à jour son `docker-compose.yml`.

## Utiliser la CLI

Suivez [Commencer ici](/docs/start-here) pour configurer la CLI. Depuis `openldr_ce`, le central utilise sync enroll, list, rotate et revoke. Ces identifiants sont de véritables secrets. N'affichez pas leurs sorties dans des journaux partagés ou des captures.

Au laboratoire, settings sync show masque le secret enregistré. Définissez un champ à la fois avec settings sync set. Synchronisation status et sync now inspectent ou demandent un traitement réel. Si la dernière synchronisation a échoué, sync status affiche aussi le moment de l'échec et l'erreur.

```shell
pnpm openldr settings sync show
pnpm openldr sync status
pnpm openldr sync now
pnpm openldr settings sync set enabled false
```

Sur le central, sync health liste chaque site avec son état, et sync site affiche le rapport d'un site. Les deux demandent **Gérer les sites depuis le central**.

```shell
pnpm openldr sync health
pnpm openldr sync site lab-a
```

Sur le central, sync plan définit et lit le plan d'un site. Set remplace tout le plan.

```shell
pnpm openldr sync plan show lab-a
pnpm openldr sync plan set lab-a --plugin lab-bench@0.6.7 --pack lab-profile@0.1.0 --sync-interval 30
pnpm openldr sync plan copy lab-a lab-b
pnpm openldr sync plan set lab-a --plugin lab-bench@0.6.7 --openldr 0.1.16
```

Sur le central, sync job envoie et lit les demandes d'utilisateur. Désactiver et réinitialiser demandent --force.

```shell
pnpm openldr sync job add-user lab-a ana --role lab-technician --name "Ana M"
pnpm openldr sync job disable-user lab-a ben --force
pnpm openldr sync job reset-password lab-a ana --force
pnpm openldr sync job list lab-a
pnpm openldr sync job list lab-a --offset 50
pnpm openldr sync job password lab-a 7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e
```

## Dépannage

**L'inscription est indisponible.** Vérifiez les capacités d'administration Keycloak du central et les rôles de son compte de service. OIDC générique ne crée pas de clients de synchronisation.

**L'authentification échoue.** Faites correspondre l'identifiant du site, l'émetteur, l'identifiant client et le secret actuel à l'inscription centrale. Renouvelez un secret perdu, puis mettez à jour le laboratoire.

**Erreur de certificat.** Vérifiez la confiance sur le serveur API du laboratoire et la correspondance des adresses du certificat. L'exception du navigateur ne configure pas le serveur.

**Activité contient des événements failed, quarantined ou diverged.** Ouvrez l'événement et lisez sa raison complète. Tous les échecs ne sont pas des problèmes réseau. Résolvez la condition signalée avant de répéter les modifications.

**Envois en attente reste élevé.** Lisez Dernier succès et les échecs récents. Synchroniser maintenant demande un cycle sans prouver sa réussite.

**Un site affiche Sans nouvelles.** Vérifiez sur le site que la synchronisation est active et que sa dernière synchronisation a réussi. Un site sur une version plus ancienne d'OpenLDR n'envoie pas de rapport, il affiche donc Jamais signalé.

## Guides associés

[Fournisseurs d'authentification](/docs/auth-providers), [Variables d'environnement](/docs/environment) et [Paramètres](/docs/settings).

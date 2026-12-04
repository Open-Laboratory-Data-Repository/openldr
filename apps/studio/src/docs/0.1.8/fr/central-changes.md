# Changements du central

Le central peut prévoir les plugins, les packs de contenu et les paramètres de synchronisation de votre site. Rien ne change sur votre site tant qu'un administrateur du site ne l'approuve pas ici. Il faut **Approuver les changements du central**. Le rôle Administrateur l'a.

## Voir ce que le central prévoit

Quand le central envoie un nouveau plan, vous recevez une notification : des changements attendent votre approbation. Avec **Garder un lien direct avec le central** activé dans la synchronisation distribuée, elle apparaît quelques secondes après l'enregistrement au central. Sinon, elle apparaît à la synchronisation suivante.

1. Ouvrez **Paramètres**, puis **Changements du central**.
2. Lisez la ligne : **Demande** (par exemple Plan, révision 3), **Reçue**, **État** et **Changements**.
3. Ouvrez le menu à points de la ligne et choisissez **Voir les changements**.
4. Lisez chaque changement, par exemple `Mettre à jour lab-bench de 0.6.2 vers 0.6.7` ou `Régler l'intervalle de synchronisation sur 30 minutes`.
5. Lisez **Permissions** sous un plugin. Approuver donne ces permissions au plugin.
6. Lisez tout problème en rouge sous un changement. Ce changement échouera tant qu'il n'est pas corrigé.

**Résultat attendu :** La fiche liste chaque changement dans l'ordre d'exécution.

## Approuver les changements

1. Ouvrez le menu à points de la ligne et choisissez **Approuver**.
2. Lisez les permissions que reçoivent les plugins.
3. Sélectionnez **Approuver**.

**Résultat attendu :** Un message indique que la révision est appliquée, et **État** affiche **Appliquée**. Le site envoie le résultat au central tout de suite. Si le central n'est pas joignable, la synchronisation suivante l'envoie.

Les changements s'exécutent dans l'ordre : plugins, puis packs de contenu, puis paramètres. Le premier échec arrête la suite.

## Refuser les changements

1. Ouvrez le menu à points de la ligne et choisissez **Refuser**.
2. Sélectionnez **Refuser**.

**Résultat attendu :** **État** affiche **Refusée**. Rien ne change sur votre site. Le central voit que vous avez refusé.

## Approuver à nouveau après un échec

1. Ouvrez le menu à points de la ligne et choisissez **Voir les changements**.
2. Lisez l'étape en échec et son erreur en bas de la fiche.
3. Corrigez la cause, par exemple un registre ou un plugin manquant.
4. Ouvrez le menu à points et choisissez à nouveau **Approuver**.

**Résultat attendu :** Les étapes déjà réussies ne changent plus rien. Les autres s'exécutent.

Si un plugin demande maintenant plus de permissions que celles affichées, l'étape échoue et vous demande de revoir les changements. Ouvrez **Voir les changements** et approuvez à nouveau.

## Approuver une mise à jour d'OpenLDR

Un plan peut demander à ce site de passer à une version plus récente d'OpenLDR. Le site la télécharge, vérifie sa signature et redémarre dessus. Seuls l'application de bureau et le lanceur savent le faire.

1. Ouvrez le menu à points de la ligne et choisissez **Voir les changements**.
2. Repérez `Mettre à jour OpenLDR 0.1.14 vers 0.1.16`. Il vient en dernier. Si un plugin a besoin de la nouvelle version, il vient en premier, sous la forme `Mettre à jour OpenLDR 0.1.14 vers 0.1.16, puis le reste après le redémarrage`.
3. Ouvrez le menu à points et choisissez **Approuver**.
4. Lisez **OpenLDR va redémarrer. Les connexions s’interrompent pendant quelques minutes.** Puis sélectionnez **Approuver**.

**Résultat attendu :** un message dit qu'OpenLDR se met à jour. **État** affiche **Mise à jour vers 0.1.16**. OpenLDR s'arrête, l'application de bureau affiche **Mise à jour d’OpenLDR vers 0.1.16**, puis OpenLDR redémarre sur la nouvelle version. Reconnectez-vous. **État** affiche ensuite **Appliquée**. Le central voit la nouvelle version à la synchronisation suivante.

OpenLDR s'arrête d'abord. Il télécharge ensuite la version, vérifie sa signature et copie sa base de données. Les connexions sont interrompues pendant tout ce temps, donc une liaison lente allonge l'arrêt. La copie demande un espace disque libre de 1,2 fois la taille de la base de données.

## Si une mise à jour échoue

Si la nouvelle version ne démarre pas en 3 minutes, OpenLDR remet l'ancienne version et la copie de la base de données, puis démarre l'ancienne version. **État** affiche **En échec**, et l'erreur en dessous dit ce qui s'est passé, par exemple `OpenLDR 0.1.16: OpenLDR 0.1.16 did not start within 180 seconds, so 0.1.14 was put back.`

1. Ouvrez le menu à points de la ligne et choisissez **Voir les changements**.
2. Lisez l'erreur en bas de la fiche.
3. Corrigez la cause, ou demandez au central une version plus récente.
4. Ouvrez le menu à points et choisissez de nouveau **Approuver**.

Un téléchargement qui échoue, une version dont la signature n'est pas reconnue par cette installation, ou un espace disque insuffisant, fait échouer la mise à jour. OpenLDR redémarre alors sur l'ancienne version, et **État** affiche **En échec** avec la raison.

Si la copie de la base de données ne peut pas être remise, OpenLDR reste arrêté et l'erreur le dit. Remettez la copie à la main avant de démarrer l'ancienne version. Elle se trouve dans le dossier `update` du dossier de données.

## Sur un serveur Docker

Un serveur Docker se met à jour de la même façon une fois que l'informatique a activé la mise à jour automatique (`install.sh --self-update`), avec deux différences. Il télécharge et vérifie la version avant tout arrêt, et les connexions ne s'interrompent qu'à l'arrêt des services. Et la nouvelle version peut mettre jusqu'à 10 minutes à démarrer, car une grande base de données peut demander du temps. Si elle ne démarre pas à temps, l'ancienne version et ses bases de données sont remises.

Sans mise à jour automatique, l'étape de mise à jour affiche l'un de ces problèmes :

- `Self-update is off on this server. Turn it on with install.sh --self-update, or update by hand as the upgrading guide says.` L'informatique ne l'a pas activée.
- `The self-update helper on this server is not running.` Elle est activée, mais son conteneur d'assistance s'est arrêté. Demandez à l'informatique de le redémarrer.

Si l'assistant s'arrête pendant une mise à jour alors qu'OpenLDR continue de tourner, **État** affiche **En échec** après 10 minutes avec `The self-update helper stopped during the update. OpenLDR still runs the version it had.` Tant qu'OpenLDR lui-même est arrêté, rien ne peut s'afficher avant son redémarrage.

## Approuver une demande d'utilisateur

L'informatique du central peut demander à ce site d'ajouter un utilisateur, de le désactiver ou de lui donner un nouveau mot de passe. Chaque demande est une ligne de **Changements du central**, par exemple `Ajouter l'utilisateur ana comme lab-technician`. Pour en approuver une, il faut aussi **Gérer les utilisateurs**, ou **Réinitialiser les mots de passe** pour une demande de mot de passe.

1. Ouvrez **Paramètres**, puis **Changements du central**.
2. Ouvrez le menu à points de la demande et choisissez **Approuver**.
3. Lisez qui l'a demandée au central, puis sélectionnez **Approuver**.
4. Pour un nouvel utilisateur ou un nouveau mot de passe, copiez le mot de passe depuis la fiche et donnez-le à l'utilisateur.

**Résultat attendu :** La demande affiche **Fait**. L'utilisateur doit changer le mot de passe à la première connexion. La fiche l'affiche une fois ; après sa fermeture, seule la personne du central qui l'a demandé peut le lire, une fois, dans les 7 jours qui suivent la réception du résultat par le central.

Pour refuser une demande, choisissez plutôt **Refuser**. Rien ne change sur ce site, et le central voit que vous avez refusé.

## Utiliser la CLI

Suivez [Commencer ici](/docs/start-here) pour installer la CLI. `central changes` affiche les changements et la commande exacte pour les approuver. La valeur `--seen` prouve que vous approuvez ce que vous avez vu. Si les changements diffèrent, la commande refuse.

```shell
pnpm openldr central changes
pnpm openldr central approve 3 --seen 1a2b3c4d5e6f
pnpm openldr central decline 3
```

Quand les changements comprennent une mise à jour d'OpenLDR, `central changes` affiche `OpenLDR will restart. Sign-ins end for a few minutes.` Pendant la mise à jour, la ligne de révision dit `Updating to 0.1.16`.

Pour une demande d'utilisateur, `central changes` affiche son identifiant. Approuver un ajout ou une réinitialisation qui réussit affiche le nouveau mot de passe une fois. Une désactivation n'en affiche aucun.

```shell
pnpm openldr central approve-job 7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e
pnpm openldr central decline-job 7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e
```

## Limites

- Un serveur Docker se met à jour seul seulement avec la mise à jour automatique activée, et seulement sous Linux. Une copie lancée depuis le code source ne le fait jamais. Leur étape de mise à jour affiche un problème ; mettez-les à jour à la main.
- Un plan ne ramène jamais OpenLDR à une version plus ancienne.
- Un plan ne peut pas retirer un plugin ou un pack. Le retirer du plan le laisse installé.
- Un plan ne règle que l'intervalle de synchronisation et la vérification des mises à jour.

## Dépannage

**Un message indique qu'une révision plus récente est arrivée.** Le central a envoyé un autre plan pendant votre lecture. La page se recharge avec le nouveau. Relisez-le avant d'approuver.

**Un message indique qu'une application est déjà en cours.** Un autre administrateur, ou la CLI, applique les changements. Attendez, puis rechargez la page.

**Une révision reste en cours d'application.** Une approbation faite avec la CLI est peut-être encore en cours. Attendez qu'elle se termine. Si OpenLDR a été arrêté pendant une application, il marque la révision en échec au redémarrage, sauf si une application par la CLI est encore en cours. Approuvez-la ensuite à nouveau.

## Guides associés

[Synchronisation distribuée](/docs/sync), [Marketplace](/docs/marketplace) et [Rôles](/docs/roles).

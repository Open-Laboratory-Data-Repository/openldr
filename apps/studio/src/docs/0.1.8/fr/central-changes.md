# Changements du central

Le central peut prévoir les plugins, les packs de contenu et les paramètres de synchronisation de votre site. Rien ne change sur votre site tant qu'un administrateur du site ne l'approuve pas ici. Il faut **Approuver les changements du central**. Le rôle Administrateur l'a.

## Voir ce que le central prévoit

Quand le central envoie un nouveau plan, vous recevez une notification : des changements attendent votre approbation.

1. Ouvrez **Paramètres**, puis **Changements du central**.
2. Lisez la ligne : **Révision**, **Reçue**, **État** et **Changements**.
3. Ouvrez le menu à points de la ligne et choisissez **Voir les changements**.
4. Lisez chaque changement, par exemple `Mettre à jour lab-bench de 0.6.2 vers 0.6.7` ou `Régler l'intervalle de synchronisation sur 30 minutes`.
5. Lisez **Permissions** sous un plugin. Approuver donne ces permissions au plugin.
6. Lisez tout problème en rouge sous un changement. Ce changement échouera tant qu'il n'est pas corrigé.

**Résultat attendu :** La fiche liste chaque changement dans l'ordre d'exécution.

## Approuver les changements

1. Ouvrez le menu à points de la ligne et choisissez **Approuver**.
2. Lisez les permissions que reçoivent les plugins.
3. Sélectionnez **Approuver**.

**Résultat attendu :** Un message indique que la révision est appliquée, et **État** affiche **Appliquée**. Le central voit le résultat à la synchronisation suivante.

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

## Utiliser la CLI

Suivez [Commencer ici](/docs/start-here) pour installer la CLI. `central changes` affiche les changements et la commande exacte pour les approuver. La valeur `--seen` prouve que vous approuvez ce que vous avez vu. Si les changements diffèrent, la commande refuse.

```shell
pnpm openldr central changes
pnpm openldr central approve 3 --seen 1a2b3c4d5e6f
pnpm openldr central decline 3
```

## Limites

- Un plan ne peut pas changer la version d'OpenLDR.
- Un plan ne peut pas retirer un plugin ou un pack. Le retirer du plan le laisse installé.
- Un plan ne règle que l'intervalle de synchronisation et la vérification des mises à jour.

## Dépannage

**Un message indique qu'une révision plus récente est arrivée.** Le central a envoyé un autre plan pendant votre lecture. La page se recharge avec le nouveau. Relisez-le avant d'approuver.

**Un message indique qu'une application est déjà en cours.** Un autre administrateur, ou la CLI, applique les changements. Attendez, puis rechargez la page.

**Une révision reste en cours d'application.** Une approbation faite avec la CLI est peut-être encore en cours. Attendez qu'elle se termine. Si OpenLDR a été arrêté pendant une application, il marque la révision en échec au redémarrage, sauf si une application par la CLI est encore en cours. Approuvez-la ensuite à nouveau.

## Guides associés

[Synchronisation distribuée](/docs/sync), [Marketplace](/docs/marketplace) et [Rôles](/docs/roles).

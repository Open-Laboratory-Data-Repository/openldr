# Sauvegardes

Les sauvegardes gardent une copie de cette installation : chaque base de données, les fichiers stockés, ainsi que les réglages et les clés de l'installation. Un administrateur active une fois la sauvegarde de nuit, puis copie les sauvegardes hors du serveur. Il vous faut l'autorisation **Gérer les sauvegardes**.

## Activer la sauvegarde de nuit

1. Ouvrez **Paramètres**, puis **Sauvegardes**.
2. Ouvrez le menu à points en haut à droite et sélectionnez **Planification de nuit**.
3. Activez **Sauvegarde de nuit**.
4. Dans **Heure de début**, tapez une heure calme, par exemple `02:00`.
5. Dans **Jours conservés**, tapez le nombre de jours de sauvegardes à garder, par exemple `14`.
6. Ouvrez le menu à points de la fenêtre et sélectionnez **Enregistrer**.

**Résultat attendu :** la ligne au-dessus du tableau indique **Sauvegarde de nuit : activée à 02:00**, avec le fuseau horaire et les jours conservés.

L'heure est celle du fuseau horaire du laboratoire. Sans fuseau défini, elle est en UTC. Définissez le fuseau dans **Paramètres**, puis **Laboratoire**.

En ligne de commande, sur une installation Docker :

```
openldr backup schedule --on --time 02:00 --keep-days 14
```

## Faire une sauvegarde maintenant

Faites-le avant une mise à jour, ou avant un grand changement de réglages ou de données.

1. Ouvrez **Paramètres**, puis **Sauvegardes**.
2. Ouvrez le menu à points en haut à droite et sélectionnez **Sauvegarder maintenant**.
3. Attendez le message qui indique que la sauvegarde est terminée. Cela peut prendre plusieurs minutes.

**Résultat attendu :** une nouvelle ligne en haut du tableau, avec l'**État** **Terminée** et sa taille.

En ligne de commande : `openldr backup now`.

## Copier une sauvegarde hors du serveur

Une sauvegarde restée sur le serveur disparaît avec lui. Copiez-en une ailleurs au moins une fois par semaine.

1. Ouvrez **Paramètres**, puis **Sauvegardes**.
2. Sur la ligne d'une sauvegarde terminée, ouvrez le menu à points et sélectionnez **Télécharger**.
3. Enregistrez le fichier `.tar` sur un disque ou une machine éloignée du serveur.

**Résultat attendu :** votre navigateur enregistre un fichier au nom de la sauvegarde, par exemple `2026-12-11-020005.tar`.

En ligne de commande, le fichier va dans le dossier `data` de l'installation :

```
openldr backup list
openldr backup export 2026-12-11-020005 --out data/2026-12-11-020005.tar
```

Le fichier contient chaque dossier et les clés de l'installation. Gardez-le aussi privé que le serveur.

## Limites

- Les sauvegardes couvrent le PostgreSQL fourni avec OpenLDR. Une installation dont l'entrepôt est SQL Server, MySQL ou un autre serveur PostgreSQL ne peut pas en faire. Sauvegardez cet entrepôt avec ses propres outils.
- Une seule sauvegarde tourne à la fois. Un second **Sauvegarder maintenant** pendant une sauvegarde est refusé.
- Après une sauvegarde terminée, les sauvegardes plus anciennes que les jours conservés sont supprimées. La sauvegarde terminée la plus récente reste toujours.
- Une restauration crée une nouvelle installation à partir d'un `.tar` téléchargé. Elle se lance depuis l'installateur, pas depuis cette page. Le guide **Sauvegardes nocturnes** du site web montre comment, et comment tester une restauration chaque mois.

## Dépannage

- **La page indique que les sauvegardes n'ont pas pu être lues.** Les sauvegardes tournent sur une installation serveur Docker avec le `docker-compose.yml` de cette version. L'application de bureau et le lanceur autonome n'en ont pas. Une installation mise à niveau à la main avec son ancien fichier compose a besoin du nouveau : téléchargez-le dans le dossier d'installation, puis lancez `docker compose up -d`.
- **Échec de la sauvegarde : a backup is already running.** Attendez quelques minutes, puis sélectionnez **Actualiser** dans le menu à points.
- **Une ligne affiche Échec.** Le texte qui suit donne la raison. Une sauvegarde en échec n'a pas de **Télécharger**. Corrigez la raison, puis sélectionnez **Sauvegarder maintenant**.
- **Échec de la sauvegarde : the mounted .env does not match the running install.** Le fichier `.env` a changé après le démarrage d'OpenLDR. Dans le dossier d'installation, lancez `docker compose up -d`, puis sauvegardez à nouveau.

## Guides associés

- [Paramètres](/docs/settings)
- [Mise à jour](/docs/upgrading)

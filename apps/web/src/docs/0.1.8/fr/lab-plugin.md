# Le plugin Laboratoire

Le plugin Laboratoire (ID `lab-bench`) ajoute une page **Laboratoire** au studio. La réception enregistre les patients, crée les demandes et reçoit les échantillons. La saisie enregistre les résultats, et une deuxième personne les vérifie dans Revue. Un résultat accepté est émis vers CE sous forme de rapport. Une correction émet une nouvelle édition et marque l'ancienne comme remplacée. Qualité enregistre les mesures de contrôle et leurs actions correctives. CE fonctionne de la même façon sans le plugin.

## Ce qu'il faut

- Cette version de CE. Le plugin lit les établissements, les tests et les patients par les fonctions hôtes de CE.
- Des établissements dans le registre, et les tests de votre laboratoire activés dans le catalogue. Chaque test a besoin d'un type d'échantillon, sinon la réception ne peut pas recevoir d'échantillon pour lui.

## L'installer

Installez-le depuis **Marketplace** dans le studio : cherchez **lab-bench**, lisez sa signature et ses permissions, puis approuvez l'installation. Le guide Marketplace du studio montre chaque étape. Marketplace indique la version actuelle.

Pour installer un bundle téléchargé en ligne de commande :

```sh
openldr artifact publish <bundle-directory> --to <registry-folder> --install --approve
```

Redémarrez ensuite le serveur. Une installation en ligne de commande n'atteint un serveur en marche qu'après un redémarrage.

## Donner l'accès

Le plugin ajoute six permissions. Accordez-les sur la page **Roles**, ou avec `openldr roles grant <role> <key>`. [Permissions des plugins](/docs/plugin-permissions) indique quels rôles les reçoivent à l'installation.

- `bench.intake`, **Laboratory reception** : enregistrer les patients, créer les demandes et recevoir les échantillons.
- `bench.operate`, **Operate Lab Bench** : recevoir les échantillons et enregistrer le travail de paillasse.
- `bench.review`, **Review bench results** : accepter ou renvoyer le résultat d'une autre personne.
- `bench.configure`, **Configure laboratory** : choisir l'établissement exécutant et les listes de réception.
- `bench.referral_exchange`, **Exchange referrals** : envoyer des références et suivre leur état.
- `bench.referral_poll`, **Poll referral status** : vérifier les références en attente pour une route approuvée.

## Ce qui arrive dans CE

Quand un résultat est émis, le plugin envoie à CE une ServiceRequest pour le test, un Specimen, une Observation par résultat, un DiagnosticReport et une Provenance. Un patient nouvellement enregistré arrive dans CE comme Patient. CE les stocke comme les enregistrements de toute autre source, et l'entrepôt remplit `lab_requests` et `lab_results`, donc les résultats apparaissent dans les rapports et les tableaux de bord.

L'émission vers CE demande un compte CE sans limite d'établissement. Un envoi qui échoue reste dans Revue jusqu'à ce que quelqu'un le relance.

## Corriger un rapport émis

Ouvrez le test, saisissez la raison et choisissez **Amend report**. Une deuxième personne vérifie les valeurs corrigées, et le plugin émet l'édition suivante. L'original est marqué comme remplacé.

L'onglet **Guide** de la page **Laboratoire** montre chaque tâche pas à pas.

## Une édition émise n'est pas disponible dans les rapports CE

Le plugin Laboratoire peut ouvrir une édition quand CE a enregistré les versions de ses ressources à l'émission. Des installations plus anciennes peuvent avoir un DiagnosticReport avec le même ID et sans enregistrement d'édition. La fiche du laboratoire garde sa copie émise. Un résultat historique manquant ou un accès insuffisant rend aussi l'édition indisponible. Pour la lire dans CE, le compte a besoin d'un accès aux données sans restriction et des permissions de voir les rapports, les rapports cliniques émis, les patients et les identifiants des patients.

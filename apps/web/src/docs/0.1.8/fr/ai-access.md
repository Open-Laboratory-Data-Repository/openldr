# Accès IA avec MCP

MCP (Model Context Protocol) est la façon dont une application d'IA comme Claude ou Codex appelle des outils. OpenLDR offre sa ligne de commande comme outils MCP. Vous pouvez alors demander à l'IA en langage courant, par exemple « crée un rôle qui peut seulement voir les tableaux de bord et donne-le à tech1 », et elle lance les commandes `openldr` pour vous.

L'IA ne peut faire que ce que le compte connecté peut faire. Chaque commande qu'elle lance passe par les mêmes contrôles et le même journal d'audit qu'une commande que vous tapez. Lisez d'abord [Connexion du CLI et clés d'accès](/docs/cli-access).

Les tests ont lancé les deux versions sous Linux, avec un client MCP de test. Les réglages des clients ci-dessous n'ont pas été lancés à la main. Ils sont marqués « Non lancé ».

## Deux façons de se connecter

| | Sur votre ordinateur | Sur le serveur |
| --- | --- | --- |
| Comment | `openldr mcp`, lancé par l'application d'IA | L'adresse `https://<votre serveur>/api/mcp` |
| Connexion | Votre `openldr login`, ou `OPENLDR_KEY_FILE` | Une clé d'accès, envoyée comme `Authorization: Bearer <clé>` |
| Commandes | Commandes `app` et `local` | Commandes `app` seulement |
| Fichiers | Les commandes peuvent lire et écrire des fichiers sur votre ordinateur | Une commande qui nomme un fichier est refusée |

Utilisez votre ordinateur quand vous le pouvez. Cela marche avec toute installation que votre CLI peut joindre, et les imports et exports de fichiers fonctionnent.

## Les trois outils

| Outil | Ce qu'il fait |
| --- | --- |
| `search_commands` | Trouve des commandes par des mots de leur nom ou de leur description. Essayez « restore user » ou « role permissions members ». La recherche classée affiche les arguments, les options et les permissions requises du premier résultat. |
| `describe_command` | Affiche les arguments, les options et les permissions requises d'une commande, et indique si elle est destructive. |
| `run_command` | Lance une commande et rend son code de sortie et sa sortie. |

MCP signale les refus et les codes de sortie non nuls comme des erreurs. Une commande exécutée renvoie son code de sortie et sa sortie en texte et en données structurées. Chaque flux de sortie est limité à 200 000 caractères. Le résultat indique si une sortie a été tronquée.

## Ce que l'IA ne peut pas faire

- **Les commandes de récupération.** `db reset`, `auth setup-code`, `user reset-password` et les autres commandes de récupération ne sont pas offertes. Elles se passent de connexion, donc vous les lancez à la main sur le serveur.
- **Les commandes destructives sans le demander.** Une commande destructive, qui supprime des données, les écrase sans retour possible, ou coupe un accès, est refusée sauf si l'appel dit `confirm: true`. Dites clairement à l'IA quand vous voulez un tel changement.
- **Les commandes au-delà de son compte.** Une commande que le compte ne peut pas lancer répond `This account lacks the capability <name>.`, comme au terminal.
- **Se connecter ou se déconnecter.** `login` et `logout` ne sont pas offertes. L'IA utilise la connexion qui existe déjà. Sur une installation serveur, l'IA prend cette connexion au démarrage de votre application d'IA. Si vous vous reconnectez plus tard, redémarrez l'application d'IA.

## Les mots de passe et les clés arrivent à l'IA

`user create` et `user key create` affichent une fois un nouveau mot de passe ou une nouvelle clé. Par MCP, ce texte arrive dans la conversation de l'IA, et l'application d'IA peut le garder. Utilisez un compte de test pour une démonstration, et changez ou révoquez ensuite tout ce que l'IA a vu.

## Se connecter sur votre ordinateur

1. Connectez-vous une fois, comme vous-même ou avec une clé d'un compte fait pour l'IA (voir [Donner accès à un agent IA](/docs/cli-access)) :

   ```sh
   openldr login
   ```

   Pour un serveur sur une autre machine, donnez son adresse à la connexion :

   ```sh
   openldr login --server-url https://lab.example.org
   ```

2. Ajoutez le serveur à votre application d'IA.

   Claude Code (Non lancé) :

   ```sh
   claude mcp add openldr -- openldr mcp
   ```

   Codex, dans `~/.codex/config.toml` (Non lancé) :

   ```toml
   [mcp_servers.openldr]
   command = "openldr"
   args = ["mcp"]
   ```

   Claude Desktop, dans `claude_desktop_config.json` (Non lancé) :

   ```json
   {
     "mcpServers": {
       "openldr": { "command": "openldr", "args": ["mcp"] }
     }
   }
   ```

   Pour un serveur sur une autre machine, ajoutez aussi la même adresse comme `OPENLDR_URL` à l'environnement de ce serveur dans l'application, par exemple `"env": { "OPENLDR_URL": "https://lab.example.org" }`.

3. Demandez à l'IA ce qu'elle peut faire, par exemple « cherche les commandes openldr pour les rôles ».

## Se connecter au serveur

1. Créez un compte et une clé pour l'IA, comme le dit [Donner accès à un agent IA](/docs/cli-access). Donnez au compte le rôle le plus étroit qui fait le travail.

2. Ajoutez l'adresse avec la clé.

   Claude Code (Non lancé) :

   ```sh
   claude mcp add --transport http openldr https://lab.example.org/api/mcp --header "Authorization: Bearer <key>"
   ```

Le serveur ne garde pas de session. Chaque requête est connectée à part.

Les connecteurs personnalisés de Claude.ai peuvent aussi envoyer une clé. La page d'aide d'Anthropic décrit une connexion par **clé API**, envoyée comme `Authorization: Bearer`. Cela n'a pas été lancé avec OpenLDR. Claude se connecte depuis le cloud d'Anthropic, donc le serveur doit être joignable depuis l'internet public sur le port 443. Un serveur de laboratoire sur un réseau privé ou par Tailscale ne peut pas l'utiliser. Avec une offre Team ou Enterprise, tous les membres utilisent la même clé, donc ils agissent tous comme le compte de l'IA. Pour un serveur privé, utilisez plutôt `openldr mcp` sur votre ordinateur.

## Montrer aussi Studio

Les outils OpenLDR lancent des commandes. Ils n'ouvrent pas Studio. Pour montrer le résultat à l'écran, par exemple la connexion comme nouvel utilisateur, ajoutez un outil de navigateur à la même application d'IA. Playwright MCP en est un.

Claude Code (Non lancé) :

```sh
claude mcp add playwright -- npx @playwright/mcp@latest --ignore-https-errors
```

`--ignore-https-errors` sert pour une installation avec un certificat auto-signé. Enlevez-le pour un serveur avec un certificat de confiance.

Une seule demande peut alors faire les deux, par exemple : « crée un rôle demo-viewer qui peut seulement voir les tableaux de bord, crée l'utilisateur demo1 avec ce rôle, puis ouvre Studio et connecte-toi comme demo1 ».

## Messages possibles

| Message | Ce qu'il veut dire |
| --- | --- |
| `<command> works on the database itself. Run it by hand on the server.` | Une commande de récupération. MCP ne les lance pas. |
| `<command> changes or removes data. Call again with confirm: true if the user asked for it.` | Une commande destructive sans `confirm: true`. |
| `<command> runs on your own machine. Use openldr mcp on your laptop.` | Une commande `local` envoyée à l'adresse du serveur. |
| `<command> with a file runs only from openldr mcp on your laptop.` | Une commande qui nomme un fichier, envoyée à l'adresse du serveur. |
| `This account lacks the capability <name>.` | Le rôle du compte ne permet pas cette commande. |

## Guides liés

- [Connexion du CLI et clés d'accès](/docs/cli-access)
- [Interface en ligne de commande (CLI)](/docs/cli)

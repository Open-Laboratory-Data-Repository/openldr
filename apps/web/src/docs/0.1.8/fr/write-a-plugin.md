# Écrire un plugin

Cette page vous mène d'un dossier vide à un plugin signé et installé sur votre propre OpenLDR CE. La deuxième partie ajoute une page, une carte de tableau de bord et un panneau latéral.

Un plugin est un fichier WebAssembly accompagné d'un `manifest.json` signé. Le manifeste dit ce que le plugin peut faire. Un plugin avec une page contient aussi un fichier `ui.html`.

[Tables et fonctions hôtes des plugins](/docs/plugin-host-functions) et [Permissions des plugins](/docs/plugin-permissions) décrivent ce qu'un plugin peut appeler. Cette page ne les répète pas.

## Ce qu'il vous faut

- Rust, avec la cible WebAssembly : `rustup target add wasm32-wasip1`.
- La ligne de commande `openldr` sur le même ordinateur que Rust. Dans une copie des sources d'OpenLDR CE, c'est `pnpm openldr`. Avec une installation autonome, c'est `openldr-standalone cli --`. Les commandes ci-dessous commencent par `openldr` : tapez à la place celle que vous avez.
- Un CE sur lequel vous pouvez installer des plugins, pour la dernière étape. Utilisez une installation de test pour apprendre.

Le lanceur `./openldr` d'un dossier d'installation Docker ne peut pas compiler un plugin. Il s'exécute dans le conteneur `api`, qui n'a pas Rust, et la compilation s'arrête avec `cargo: not found`. Utilisez-le seulement pour installer un paquet compilé ailleurs, depuis le dossier `data` de l'installation (voir [Interface en ligne de commande](/docs/cli)).

## 1. Créer votre clé d'éditeur

Chaque plugin est signé. Créez la clé une fois et gardez-la.

```shell
openldr artifact keygen --out keys
```

La commande écrit `keys/publisher.priv` et `keys/publisher.pub`, et affiche l'empreinte de la clé.

Gardez `publisher.priv` secret et sauvegardé. Un CE retient la clé du premier paquet qu'il installe de votre part. Il refuse ensuite tout paquet du même éditeur signé avec une autre clé, avec `publisher key does not match the pinned key`.

## 2. Créer le squelette du plugin

```shell
openldr artifact new plugin lab-hello --publisher-id my-lab --sdk-git https://github.com/Open-Laboratory-Data-Repository/openldr
```

La commande crée un dossier `lab-hello` :

| Fichier | Ce que c'est |
| --- | --- |
| `Cargo.toml` | Le projet Rust. `--sdk-git` le relie au SDK de plugin OpenLDR. |
| `src/lib.rs` | Le code du plugin. Le point de départ est un convertisseur : il reçoit un fichier et renvoie du FHIR. |
| `manifest.json` | L'identifiant, la version, l'éditeur et les capacités du plugin. |
| `README.md` | Les commandes de ce guide, en bref. |

L'identifiant du plugin est le nom du dossier. Gardez le même identifiant et le même identifiant d'éditeur dans chaque version.

La fonction de départ `convert` renvoie un Patient FHIR en JSON délimité par des sauts de ligne. Chaque type de ressource renvoyé doit figurer dans la capacité `emit-fhir` du manifeste. L'hôte refuse un lot qui contient un autre type. Modifiez le code pour lire vos propres fichiers, et la liste en conséquence.

## 3. Le compiler

```shell
openldr artifact build lab-hello
```

La première compilation télécharge le SDK, elle prend donc plus de temps. Les suivantes sont rapides.

## 4. Le tester avec un échantillon

```shell
openldr artifact test lab-hello --sample lab-hello/README.md
```

`--sample` est un fichier que votre plugin doit savoir lire. Le point de départ ignore son entrée : n'importe quel fichier convient tant que votre code ne lit pas de vrais fichiers. Ici, c'est le README du squelette. Le test lance le plugin comme le ferait CE, et compare ce qu'il renvoie au manifeste :

```
artifact test PASSED  emitted=[Patient]  egress=[]
```

## 5. L'empaqueter et le signer

```shell
openldr artifact pack lab-hello --key keys/publisher.priv --out dist
```

`dist` contient maintenant le paquet : `manifest.json` avec votre signature, `plugin.wasm` et `publisher.pub`. L'empaquetage remplit l'empreinte du fichier WebAssembly et celle de votre clé. Ne modifiez pas `dist` à la main. Modifiez le projet et empaquetez de nouveau.

## 6. Le publier et l'installer

Un registre est un dossier de paquets que CE peut installer. Publiez votre paquet dans un registre, et installez-le sur votre CE dans la même étape :

```shell
openldr artifact publish dist --to registry --install --approve
```

Le paquet est copié dans `registry/lab-hello/0.1.0`. `--install` l'installe sur le CE auquel vous êtes connecté. Connectez-vous donc d'abord avec `openldr login`, avec un compte qui peut gérer le marketplace. Si votre CE tourne sur un autre ordinateur, définissez d'abord `OPENLDR_URL` à son adresse. [Connexion CLI et clés d'accès](/docs/cli-access) montre comment. `--approve` accorde les capacités demandées par le manifeste, et `--install` en a besoin. Pour les lire et les approuver dans Studio à la place, publiez sans `--install`, ajoutez le dossier du registre dans **Paramètres**, et installez le plugin depuis **Marketplace**.

Sans `--install`, la commande copie seulement le paquet dans le dossier du registre.

Pour que d'autres laboratoires installent votre plugin, placez le dossier du registre là où leur CE peut le lire, et ajoutez-le comme registre dans **Paramètres**. Le guide intégré **Marketplace** montre comment un laboratoire l'installe depuis ce registre.

## 7. Publier une nouvelle version

Augmentez `version` dans `manifest.json`, puis compilez, empaquetez et publiez de nouveau. CE installe la nouvelle version et garde l'ancienne : un laboratoire peut revenir en arrière avec `openldr market rollback lab-hello 0.1.0`.

## Ajouter une page, une carte de tableau de bord et un panneau latéral

Un seul fichier, `ui.html`, peut être une page de la barre latérale, une carte du tableau de bord et un panneau à côté de n'importe quelle page. Studio l'affiche dans un cadre fermé et lui fournit `window.openldr`.

### 1. Écrire la page

Placez `ui.html` à côté de `manifest.json` :

```html
<style>
  :root { color-scheme: light; --bg: #ffffff; --text: #0f172a; }
  :root[data-openldr-theme="dark"] { color-scheme: dark; --bg: #0c1322; --text: #e6edf6; }
  body { margin: 0; padding: 16px; font-family: system-ui, sans-serif; background: var(--bg); color: var(--text); }
</style>
<h1 style="font-size:16px;margin:0 0 8px">Lab hello</h1>
<p>Drawn in: <strong id="site">…</strong></p>
<p>Last visit: <span id="last">…</span></p>
<script>
  (async function () {
    await window.openldr.ready;
    // 'page', 'widget' (a dashboard card) or 'panel' (a side panel).
    document.getElementById('site').textContent = window.openldr.site || 'page';
    var saved = await window.openldr.storage.get('visits', 'last');
    document.getElementById('last').textContent = saved ? saved.at : '(first visit)';
    await window.openldr.storage.put('visits', 'last', { at: new Date().toISOString() });
  })();
</script>
```

Attendez `window.openldr.ready` avant toute autre chose. `window.openldr.site` indique où Studio a affiché la page : un même fichier peut donc s'organiser autrement à chaque endroit. `window.openldr.storage` garde de petits enregistrements pour votre plugin. Studio place `data-openldr-theme` à `dark` ou `light` sur la page, qui peut ainsi suivre le thème de l'utilisateur.

### 2. La déclarer dans le manifeste

Ajoutez un bloc `ui` dans `payload` :

```json
"ui": {
  "entry": "ui.html",
  "sha256": "<the hash of ui.html>",
  "uiSdkVersion": "1",
  "nav": { "label": "Lab hello", "icon": "puzzle", "section": "apps" },
  "sites": {
    "widget": { "title": "Lab hello", "height": "small" },
    "panel": { "title": "Lab hello" }
  }
}
```

| Champ | Ce qu'il fait |
| --- | --- |
| `entry` | Le fichier de la page, un simple nom de fichier à côté du manifeste. |
| `sha256` | L'empreinte SHA-256 de ce fichier. L'empaquetage ne la remplit pas. |
| `nav` | L'entrée de la barre latérale : son libellé, son icône et sa section. [Permissions des plugins](/docs/plugin-permissions) traite de l'icône et de qui voit l'entrée. |
| `sites.widget` | Une carte de tableau de bord, avec son titre et une hauteur `height` de `small`, `medium` ou `large`. Omettez-la pour ne pas avoir de carte. |
| `sites.panel` | Un panneau latéral, avec son titre. Omettez-le pour ne pas avoir de panneau. |

Calculez l'empreinte après chaque modification de `ui.html`, et placez-la dans `sha256` :

```shell
sha256sum lab-hello/ui.html
```

Sous Windows, utilisez `(Get-FileHash lab-hello\ui.html).Hash.ToLower()` dans PowerShell : le manifeste n'accepte l'empreinte qu'en minuscules. L'empaquetage refuse un manifeste qui a `entry` sans `sha256`.

### 3. Empaqueter, publier et vérifier

Augmentez la version, puis compilez, empaquetez et publiez comme aux étapes 3, 5 et 6. Rechargez Studio :

- **Lab hello** apparaît dans la barre latérale et ouvre la page.
- Le tableau de bord affiche une carte **Lab hello**.
- **Side panels**, en haut de Studio, propose **Lab hello**.

Chacun indique où il est affiché : `page`, `widget` ou `panel`.

Un laboratoire peut désactiver la carte ou le panneau sans retirer le plugin, avec **Places** dans Marketplace ou `openldr market sites lab-hello widget off`. Le guide intégré **Cartes et panneaux latéraux des plugins** traite de ce point.

## Dépannage

**`ui.entry and ui.sha256 must be provided together`.** Ajoutez `sha256` avec l'empreinte de `ui.html`.

**`publisher key does not match the pinned key`.** Le paquet est signé avec une autre clé que le premier paquet installé par ce CE. Signez-le avec votre clé d'origine.

**`emitted Patient, which is not permitted by its emit-fhir capability grant`.** Le plugin a renvoyé un type de ressource que le manifeste ne liste pas. Ajoutez le type à la capacité `emit-fhir`, ou cessez de le renvoyer.

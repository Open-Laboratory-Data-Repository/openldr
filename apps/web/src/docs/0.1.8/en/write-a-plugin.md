# Write a plugin

This page takes you from an empty folder to a signed plugin installed on your own OpenLDR CE. The second part adds a page, a dashboard card and a side panel.

A plugin is a WebAssembly file plus a signed `manifest.json`. The manifest says what the plugin may do. A plugin with a page also carries one `ui.html` file.

[Plugin tables and host functions](/docs/plugin-host-functions) and [Plugin permissions](/docs/plugin-permissions) are the reference for what a plugin can call. This page does not repeat them.

## What you need

- Rust, with the WebAssembly target: `rustup target add wasm32-wasip1`.
- The `openldr` command line on the same computer as Rust. In a source checkout of OpenLDR CE it is `pnpm openldr`. With a standalone install it is `openldr-standalone cli --`. The commands below start with `openldr`, so type the one you have in its place.
- A CE you may install plugins on, for the last step. Use a test install while you learn.

The `./openldr` launcher in a Docker install folder cannot build a plugin. It runs inside the `api` container, which has no Rust, and the build stops with `cargo: not found`. Use it only to install a bundle you built elsewhere, from the install's `data` folder (see [Command-line interface](/docs/cli)).

## 1. Make your publisher key

Every plugin is signed. Make the key once and keep it.

```shell
openldr artifact keygen --out keys
```

It writes `keys/publisher.priv` and `keys/publisher.pub`, and prints the key's fingerprint.

Keep `publisher.priv` private and backed up. A CE remembers the key of the first bundle it installs from you. It then refuses a bundle from the same publisher signed with any other key, with `publisher key does not match the pinned key`.

## 2. Scaffold the plugin

```shell
openldr artifact new plugin lab-hello --publisher-id my-lab --sdk-git https://github.com/Open-Laboratory-Data-Repository/openldr
```

This makes a `lab-hello` folder:

| File | What it is |
| --- | --- |
| `Cargo.toml` | The Rust project. `--sdk-git` points it at the OpenLDR plugin SDK. |
| `src/lib.rs` | The plugin code. The starter is a converter: it takes a file and returns FHIR. |
| `manifest.json` | The plugin's id, version, publisher and capabilities. |
| `README.md` | The commands in this guide, in short. |

The plugin id is the folder name. Keep the id and the publisher id the same in every version.

The starter's `convert` function returns one FHIR Patient as newline-delimited JSON. Every resource type you return must be listed in the manifest's `emit-fhir` capability. The host refuses a batch with any other type. Change the code to read your own files, and change the list to match.

## 3. Build it

```shell
openldr artifact build lab-hello
```

The first build downloads the SDK, so it takes longer. Later builds are quick.

## 4. Test it with a sample

```shell
openldr artifact test lab-hello --sample lab-hello/README.md
```

`--sample` is a file your plugin should be able to read. The starter ignores its input, so any file will do until your code reads real files; this uses the scaffold's own README. The test runs the plugin as CE would, and checks what it returns against the manifest:

```
artifact test PASSED  emitted=[Patient]  egress=[]
```

## 5. Pack and sign it

```shell
openldr artifact pack lab-hello --key keys/publisher.priv --out dist
```

`dist` now holds the bundle: `manifest.json` with your signature, `plugin.wasm` and `publisher.pub`. Pack fills in the WebAssembly file's hash and your key's fingerprint. Do not edit `dist` by hand. Change the project and pack again.

## 6. Publish and install it

A registry is a folder of bundles that CE can install from. Publish your bundle into one, and install it on your CE in the same step:

```shell
openldr artifact publish dist --to registry --install --approve
```

The bundle is copied to `registry/lab-hello/0.1.0`. `--install` installs it on the CE you are signed in to, so sign in first with `openldr login`, as an account that may manage the marketplace. If your CE runs on another computer, set `OPENLDR_URL` to its address first. [CLI sign-in and access keys](/docs/cli-access) shows how. `--approve` grants the capabilities the manifest asks for, and `--install` needs it. To read and approve them in Studio instead, publish without `--install`, add the registry folder in **Settings**, and install the plugin from **Marketplace**.

Without `--install`, the command only copies the bundle into the registry folder.

To let other labs install your plugin, put the registry folder where their CE can read it, and add it as a registry in **Settings**. The in-app **Marketplace** guide shows how a lab installs from there.

## 7. Ship a new version

Raise `version` in `manifest.json`, then build, pack and publish again. CE installs the new version and keeps the old one, so a lab can go back with `openldr market rollback lab-hello 0.1.0`.

## Add a page, a dashboard card and a side panel

One file, `ui.html`, can be a page in the sidebar, a card on the dashboard and a panel beside any page. Studio draws it in a closed frame and gives it `window.openldr`.

### 1. Write the page

Put `ui.html` next to `manifest.json`:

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

Wait for `window.openldr.ready` before anything else. `window.openldr.site` says where Studio drew the page, so one file can lay itself out differently in each place. `window.openldr.storage` keeps small records for your plugin. Studio sets `data-openldr-theme` to `dark` or `light` on the page, so it can follow the user's theme.

### 2. Declare it in the manifest

Add a `ui` block inside `payload`:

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

| Field | What it does |
| --- | --- |
| `entry` | The page file, a plain file name next to the manifest. |
| `sha256` | The SHA-256 hash of that file. Pack does not fill this one in. |
| `nav` | The sidebar entry: its label, icon and section. [Plugin permissions](/docs/plugin-permissions) covers the icon and who sees the entry. |
| `sites.widget` | A dashboard card, with its title and a `height` of `small`, `medium` or `large`. Leave it out for no card. |
| `sites.panel` | A side panel, with its title. Leave it out for no panel. |

Work out the hash after every change to `ui.html`, and put it in `sha256`:

```shell
sha256sum lab-hello/ui.html
```

On Windows, use `(Get-FileHash lab-hello\ui.html).Hash.ToLower()` in PowerShell: the manifest takes the hash in lowercase only. Pack refuses a manifest that has `entry` without `sha256`.

### 3. Pack, publish and look

Raise the version, then build, pack and publish as in steps 3, 5 and 6. Reload Studio:

- **Lab hello** appears in the sidebar and opens the page.
- The dashboard shows a **Lab hello** card.
- **Side panels** at the top of Studio offers **Lab hello**.

Each says where it was drawn: `page`, `widget` or `panel`.

A lab can switch the card or the panel off without removing the plugin, with **Places** in Marketplace or `openldr market sites lab-hello widget off`. The in-app **Plugin cards and side panels** guide covers this.

## Troubleshooting

**`ui.entry and ui.sha256 must be provided together`.** Add `sha256` with the hash of `ui.html`.

**`publisher key does not match the pinned key`.** The bundle is signed with a different key from the first one this CE installed. Sign it with your original key.

**`emitted Patient, which is not permitted by its emit-fhir capability grant`.** The plugin returned a resource type the manifest does not list. Add the type to the `emit-fhir` capability, or stop returning it.

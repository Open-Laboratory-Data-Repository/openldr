# Author guides for plugins and content packs

Date: 2026-12-04. Status: approved by the operator on 2026-12-04 ("Yes, both pages").

## Why

Goal audit G3, G4 and G5 (`docs/testing/goal-audit-2026-12-04.md`). The author tools exist, but no guide
takes a person from nothing to an installed plugin or content pack.

- `openldr artifact keygen/new/build/pack/sign/test/publish` exist (`packages/cli/src/program.ts`). The web
  CLI guide gives them one table row.
- `openldr artifact new plugin` scaffolds only an ingest converter (`packages/marketplace/src/scaffold.ts`).
  A page, a dashboard card and a side panel are shown only by the reference plugin, from a source checkout
  (`apps/studio/src/docs/0.1.8/en/plugin-sites.md`). Both computer-use testers failed task O6 there.
- CE installs 12 content-pack step kinds (`packages/marketplace/src/content-pack.ts`).
  `apps/web/src/docs/0.1.8/en/profile-packs.md` documents 4 of them.

## Goal

Two new web-doc pages, in en, fr and pt.

1. **Write a plugin** (G3 and G4). It covers the following steps, in order:
   - make a key;
   - scaffold;
   - build;
   - test with a sample;
   - pack and sign;
   - publish to a local registry folder;
   - install on your own CE.

   A second part adds a page, a dashboard card and a side panel through `ui.html` and the manifest's `ui`
   block. It links to the existing permissions and host-function pages and does not repeat them.
2. **Write a content pack** (G5). For each of the 12 step kinds, it gives the fields and one small example.
   It then covers building, signing and installing the pack, including `openldr market add --dry-run`.
   `profile-packs.md` stays, and it links to the new page.

## Proof

Each guide is followed word for word on a throwaway install, with a throwaway key, before it is called done.
Where a step fails, the guide is changed, or the failure is listed as a product gap. The guide must not
describe what the tool does not do.

## Not in scope

- Publishing to the public marketplace.
- The G4b test plugin, which needs the laptop's signing key.
- Changes to the tools. A gap found while following a guide is listed, not fixed, under AGENTS.md section 4.

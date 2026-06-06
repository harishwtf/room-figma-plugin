# Room

A Figma plugin that preps layered designs for motion work — detaching, flattening,
ungrouping, outlining, and cleaning up artwork so it's ready to animate (in Figma,
After Effects, Lottie, etc.).

## How it works

`code.js` is the plugin's main thread (it runs against the Figma document) and
`ui.html` is the panel. There is **no build step** — `code.js` is plain JavaScript
that Figma runs directly, and it is the source of truth. Edit it directly.

> Note: an older TypeScript source (`code.ts`) used to live here and had drifted
> out of sync with the shipping `code.js`. It was removed so the build can never
> overwrite the real code. If you want to reintroduce TypeScript, set up a proper
> `outDir`/build and treat the compiled `code.js` as a generated artifact.

## Running locally

1. In Figma desktop: **Plugins → Development → Import plugin from manifest…**
2. Select `manifest.json` in this folder.
3. Run **Room by Harish** from the Plugins menu. Edits to `code.js` / `ui.html`
   take effect on the next run (no rebuild needed).

## Features

**Shambles** (the main one-click clean), configurable via toggles:

- **Safe Mode (Duplicate)** — works on a duplicate of the selection, leaving the
  originals untouched.
- **Clean Instances & AL** — detaches all instances and removes auto-layout.
- **Ungroup Wrappers** — flattens out structural frames/groups that carry no
  visual style, preserving each child's absolute position.
- **Delete Hidden / Empty** — removes hidden, fully-transparent, and zero-size layers.
- **Outline All Text** — converts text (including mixed-font text) to vectors.

**Quick Actions:**

- **Smart Rename** — renames generic layers (`Vector 12`, `Rectangle 3`, …) to
  their type and strips ` copy` / `.svg` import noise.
- **Release Masks** — turns off masking on all masks in the selection.
- **Rasterize** — replaces each selected layer with a 2× PNG image fill.
- **Flatten Selection** — flattens everything into one vector.
- **Flatten Individual Layers** — flattens each selected layer on its own.

## Linting

```
npm install   # one-time, installs eslint + Figma typings
npm run lint
```

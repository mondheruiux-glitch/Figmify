# LayerMap Capture (`lmcap`)

Captures authorized websites into a Figma Design file as editable native layers using Playwright and Figma's official `generate_figma_design` MCP tool.

## Use it only on sites you have the right to capture

lmcap copies a live site's layout, text and images into a Figma file. Capture only sites you own, build for a client,
or have written permission to capture. `--authorized` is your statement that you have that right; lmcap cannot check it.
It never logs in for you, never bypasses MFA or access limits, and skips logout, delete and payment actions. Captured
content can be copyrighted or personal data: keep the Figma file as private as the source site.

## What you provide

1. `<site-url>`: a website you have the right to capture.
2. `<your-Figma-File-link>`: a Figma Design file you can edit.

lmcap fills that file with the screens, flows, design tokens and components.

## Install

In Claude Code (details, requirements and updating: [docs/INSTALL.md](docs/INSTALL.md)):

```text
/plugin marketplace add mondheruiux-glitch/Figmify
/plugin install lmcap@figmify
```

Then run `/lmcap:lmcap <site-url> <your-Figma-File-link>`. The first run installs lmcap and a browser (a few minutes).
Figma's MCP server must be connected to Claude Code first.

## Develop

```bash
pnpm install
pnpm exec playwright install chromium
pnpm build
```

The whole skill with a real Claude Code session and a stand-in Figma server (uses some of your Claude quota):
`node test/e2e/run.mjs`, or with `--no-hooks`.

To try your checkout as the plugin: `claude --plugin-dir .` (or `/plugin marketplace add ./`).

## Quick start

The commands below are written for a clone (`pnpm lmcap …`). Installed as a plugin, the same commands run as
`node "<plugin folder>/bin/lmcap.mjs" …` (see [docs/INSTALL.md](docs/INSTALL.md)); `/lmcap:lmcap` runs them for you.

- **Single page (`M1`):**
  ```bash
  pnpm lmcap capture-one --url https://example.com --figma https://figma.com/design/<FILE_KEY>/Site --capture-id <ID> --authorized
  ```
- **Full site (`Claude Code`):** run `/lmcap:lmcap <site-url> <figma-file-url> [--viewports desktop,mobile] [--max-pages 30]`.
- **Pre-flight check (no Figma calls):**
  ```bash
  pnpm lmcap probe --url https://example.com --authorized --viewports desktop,mobile
  ```

## Login for private sites

```bash
pnpm lmcap login --url https://staging.example.com/login --success-url "/dashboard/**" --login-path "/login*"
```

Opens a dedicated Chromium profile (`.lmcap/profile`), waits for you to log in manually (including MFA), and saves the session (`0600`) for `lmcap scan` and the daemon.

## Configuration (`lmcap.config.json`)

```json
{
  "readySelectors": { "/dashboard/**": "[data-loaded]" },
  "hideSelectors": ["#cookie-banner"],
  "maskSelectors": [".pii-email"],
  "responsive": { "dedupe": "verify", "similarity": 0.97, "protect": ["desktop", "mobile"] },
  "interactions": {
    "auto": false,
    "manifestPath": "./lmcap.interactions.json",
    "maxStatesPerRoute": 4
  },
  "lighten": { "enabled": true, "flatten": true, "images": true },
  "run": { "maxUploadBytes": 20000000, "uploadFloorBps": 150000 },
  "routeOverrides": {
    "/hero*": { "freeze": false, "maxPageHeight": 6000 },
    "/gallery/**": { "lighten": { "images": false } }
  }
}
```

### Heavy pages

Before each capture lmcap makes the page lighter without changing how it looks: blocks of hundreds of elements with no text and no controls (decorative grids, particle backgrounds) become one image, and images much larger than they appear are cut down to twice their displayed size (JPEG when they have no transparency). A capture larger than `run.maxUploadBytes` fails at once (`LMC-CAP-006`) and is retried lighter, up to two more levels. Check a page without touching Figma:

```bash
pnpm lmcap size --url https://example.com/ --authorized --viewport desktop --compare
```

See [docs/examples/lmcap.interactions.json](docs/examples/lmcap.interactions.json) for an interaction manifest example (tabs, menus, search, validation, mocked empty/loading states).

## Recapture incomplete screens & inspect

- `pnpm lmcap status --run <id>` lists failed, incomplete, unchanged, and verified screens.
- `pnpm lmcap recapture --run <id> --incomplete` re-queues screens flagged with placeholders, skeletons, or hidden content; `organize.js` marks old frames `[replaced]`.
- `pnpm lmcap bench --run <id>` prints p50/p95 navigation, readiness, capture, and upload metrics.

## Organize the file (flows, site map, handoff)

After a run is captured and arranged, `/lmcap` can organize the Figma file the way product teams do
(`lmcap scan` captures interaction states, form steps and sign-in views by default; `--preset basic` captures pages only). The structure adapts to the site:
its type (shop, SaaS, content, docs, app, marketing), its own header navigation and its size.

```
Cover            file thumbnail: site, date, counts
Read me          how the file works, naming, statuses, changelog
Site map         every page by area, linked to its screens
Flows            F1 Browse and buy, F2 Sign in … step by step with thumbnails
---
Screens          one Section per area (or one page per area on large sites)
---
Archive          frames replaced by newer captures
```

Naming:

- Area: `2 Shop`. Page Section: `2.03 Product — /products/:item`.
- Frame: `2.03 Product / Desktop 1440 / Default` (states replace `Default`, e.g. `Menu open`).
- Spec card: `Spec · 2.03` (URL, role, template, sizes, states, reached from / leads to, forms, headings, fonts, colors, accessibility).
- Flow: `F1 Browse and buy`, step `F1.3 · 2.03`.

Every screen gets Dev Mode annotations and click-through prototype hotspots to the pages it links to (same page only).

### Design tokens and components (on by default)

The captured layers are measured and turned into real Figma assets, then linked to them:

```
Design tokens    colours, type, spacing, radii, elevation: variables, text and effect styles, one Section per group
UI kit           navigation, buttons, links, form fields, tabs, badges, cards, footer: sets with Type, Size and State variants
Icons            every distinct vector icon as a component, named from the page when it gave a name
Patterns         other UI that repeats across screens, built once (`design.components`)
```

- Colours have two layers. _Primitives_ are every colour once (`color/blue/500`). _Semantic_ variables say what a colour is
  for and point at a primitive (`text/primary`, `surface/subtle`, `action/primary/hover`, `border/default`). Roles come from
  how the site uses the colour; its own CSS name (`--color-brand`) is in the description and in Dev Mode.
- Each variable is offered only where it fits: text colours on text, spacing on gaps, radii on corners.
- Text styles are sorted into Display, Heading, Title, Body, Label and Caption. Spacing follows the site's own step.
  A fraction such as 8.94 is not a token unless the site declares it. Review or rename with `lmcap tokens --raw` / `--set`.
- A layer is linked only when it has the token's value (0.05 px of browser rounding is allowed), and paint opacity stays on
  the layer, so screens look the same.
- Fonts are found under other spellings too (`__Inter_a1b2c3`, `Geist Variable`, `SemiBold`). For a font Figma does not have,
  the style uses the nearest one, says so, and the captured texts stay as they are.
- `design.swap: true` replaces repeats with instances (undone for any that change size). Off by default.
- The kit reads the page while it is captured (`design.kit`): element kind and style from the DOM, plus hover, focus and
  pressed styles. Those are read with Chrome's forced pseudo-states, so nothing is clicked, typed or submitted and no page
  script runs. Components are copies of the captured layers; hover, focus, pressed and disabled variants copy the Default
  layer and apply the colours the site's CSS gives that state (linked to your token variables). No state is invented.
- The Components page reads like the iOS 15 UI kit: a header per category (Atoms, Molecules, Organisms), a title per
  component, then a board with the states across the top, one row per Type/Size, and a light and a dark surface band
  per row. Each variant sits on the surface its text can be read on (WCAG contrast 3:1). The headers, labels and bands
  are copied from the pieces in `templates/figma/for-claude/components-pieces.json` (the "for claude" page).
  Look-alikes (banners taller than 64 px, pills, repeated cards) and variants that would be invisible are left out and
  counted in `dropped`; a state that only changes opacity is written in the description instead of a variant.
- `lmcap organize-next --rebuild-kit` removes the kit Sections lmcap made and builds them again. It
  refuses (`LMC-ORG-004`) when screens use the components; add `--force` to rebuild anyway.
- Every kit set has a `Label` text property. Review, rename or drop sets with `lmcap kit --raw` / `--set` / `--reset`.
- Screens captured before the kit existed have no UI facts: recapture them (`lmcap recapture`) to build the kit.
- `lmcap export` writes `tokens.json` (W3C Design Tokens) and `tokens.css`. Publishing the library is done in Figma.
  Commands: `lmcap blueprint` (review or `--set` an edited structure), `lmcap tokens`, `lmcap kit`,
  `lmcap audit` (check the file as it is now; `--show` prints every check), `lmcap organize-plan` (the steps), `lmcap organize-next` (what Figma runs next), `lmcap figma-script <step>` (print a script).

### How scripts reach Figma

The plugin comes with Claude Code hooks (`hooks/hooks.json`). Claude sends a one-line placeholder to Figma's `use_figma`; the
hook puts lmcap's script in its place and records the answer. It leaves every other call alone and never approves one for
you. If hooks are turned off, lmcap still works, more slowly: scripts go in small checked pieces.

## Docs

- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Known limitations](docs/LIMITATIONS.md)
- [Benchmarks](docs/BENCHMARKS.md)
- [Plan](docs/PLAN.md)
- [Decisions](docs/DECISIONS.md)

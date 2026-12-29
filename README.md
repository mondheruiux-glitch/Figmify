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

## Install: ask Claude

Paste this into Claude Code on your computer:

```text
Install this for me: https://github.com/mondheruiux-glitch/Figmify
```

Claude installs everything, and Claude Code asks you to approve its commands. Then you do three things:

1. Restart Claude Code.
2. Connect your Figma account: type `/mcp`, choose `figma` (listed as `plugin:lmcap:figma`), then **Authenticate**, and allow it in the browser.
   The desktop app may not have the `/mcp` menu: then paste the sign-in command Claude gives you into a Terminal (or press
   Run), and click **Allow** on the Figma page that opens.
3. Give Claude two links: the website, and a Figma Design file you can edit. Answer its questions, then wait.

### Choose what is captured

Claude asks before it starts. You can also just say it, for example "desktop and mobile, no blog":

- **Sizes:** desktop, tablet and mobile: all of them, two, or one.
- **Pages that repeat:** for a blog, a shop or a list, lmcap captures the list page and **one** example (one post, one product),
  not every one. Ask for two examples, or for every page, if you want more.
- **Parts of the site:** "leave out `/help`", "only `/shop`", or "the city pages are all the same, one is enough".

The Read me in Figma lists what was left out.

### A case study, if you want one

When the file is ready, Claude asks if you want a case study of the project. Say yes and answer its questions, or send your notes:
your role, what was wrong, your decisions and what they cost, what improved. lmcap then draws a **Case study** page in the
same Figma file, in the colours and fonts of your site, with your captured screens.

It holds only what you said. What you do not know is left out, and nothing is made up. Old screens are empty places for your own
pictures. You can also ask later: `/lmcap case study of my last capture`.

### Steps for Claude, when asked to install this

Do them yourself and in this order. Do not clone or build this repository.

1. Run `node --version`. It must be 24 or newer: if it is older or missing, ask the user, then install it.
2. Run `claude plugin marketplace add https://github.com/mondheruiux-glitch/Figmify`, then `claude plugin install lmcap@figmify`.
   A warning that packages "were not installed, because it uses a yarn or pnpm lockfile" is expected: go on.
   If there is no `claude` command, use `"$CLAUDE_CODE_EXECPATH"` in its place; if that is empty too, ask the user to
   type the same two commands as `/plugin …` in Claude Code.
3. Set lmcap up now, so the first capture does not wait: run `claude plugin list --json`, take `installPath` of
   `lmcap@figmify`, and run `node "<installPath>/bin/lmcap.mjs" doctor` (timeout 10 minutes). It must print `"ok":true`.
4. Tell the user, in short words, the three things above. The install brings Figma's connection with it, so do not run
   `claude mcp add`. The sign-in is theirs: it cannot be done for them. Do give them the command for it, for when there is
   no `/mcp` menu: run `echo "$CLAUDE_CODE_EXECPATH"` and put the printed path in place of `<claude>`:
   `"<claude>" mcp login plugin:lmcap:figma`

### By hand

```bash
claude plugin marketplace add https://github.com/mondheruiux-glitch/Figmify
claude plugin install lmcap@figmify
```

Then the three things above. Details, requirements and updating: [docs/INSTALL.md](docs/INSTALL.md).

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
- **Full site (`Claude Code`):** run `/lmcap:lmcap <site-url> <figma-file-url> [--viewports desktop,mobile] [--max-pages 30] [--samples 2] [--exclude '/help/**']`.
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
Case study       only if you want one: see below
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
Components       foundations and icons, then atoms, molecules and organisms: one board per component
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
- Components are **built from what the page measures** (size, padding, gap, corners, colours, text), not copied from the
  captured layers. Everything is in Auto Layout with layers named by role (`Label`, `Leading icon`), and linked to the
  tokens above.
- Three levels: _atoms_ (button, link, input, checkbox, tag…), _molecules_ (form field, search, nav item, tab…) and
  _organisms_ (header, footer, sidebar, card, form…). A larger component holds instances of smaller ones. Only what the site
  has is built.
- The properties are always `Size`, `Variant`, `State`, in this order, plus text and icon properties. A set has every
  combination, no two that look the same, and at most 30 variants.
- Buttons, tags and links are as wide as their label. Fields, cards and bars fill the room they get, between a smallest and a
  largest width.
- Hover, focus and pressed come from the site's own CSS, read with Chrome's forced pseudo-states: nothing is clicked, typed
  or submitted. A state the site does not have is listed as _Not on site_, never invented.
- Each board has the purpose, all variants with labels, a size table, anatomy, do and do not, the accessibility result with the
  nearest token that passes, and links to the screens that use it.
- On the screens, controls become instances of these components and keep their own text and pictures (`design.swap`). A swap
  that moves anything by more than 1 px is undone and counted.
- Review, rename or drop components with `lmcap kit --raw` / `--set` / `--reset`. Running again updates components in place,
  so instances stay. `lmcap organize-next --rebuild-kit` starts them over; it refuses (`LMC-ORG-004`) when screens use them,
  unless you add `--force`.
- Screens captured before version 0.5.0 have no measured components: recapture them (`lmcap recapture`).
- With `design.components` on and `design.kit` off you get only _Patterns_: layouts that repeat across screens, built once.
- `lmcap export` writes `tokens.json` (W3C Design Tokens) and `tokens.css`. Publishing the library is done in Figma.
  Commands: `lmcap blueprint` (review or `--set` an edited structure), `lmcap tokens`, `lmcap kit`,
  `lmcap audit` (check the file as it is now; `--show` prints every check), `lmcap organize-plan` (the steps), `lmcap organize-next` (what Figma runs next), `lmcap figma-script <step>` (print a script).

### How scripts reach Figma

The plugin comes with Claude Code hooks (`hooks/hooks.json`). Claude sends a one-line placeholder to Figma's `use_figma`; the
hook puts lmcap's script in its place and records the answer.

So that you are not asked before every step, the hook approves the Figma calls lmcap asked for: its own scripts, the captures
of the current run, and the look at the file before it, only in the Figma file you gave to `/lmcap`. It leaves every other
call alone, so Claude Code asks you about those as usual. To be asked every time, add
`mcp__plugin_lmcap_figma__use_figma` and `mcp__plugin_lmcap_figma__generate_figma_design` to `permissions.ask` in your
Claude Code settings (if you had connected Figma yourself before: `mcp__figma__use_figma`, `mcp__figma__generate_figma_design`).
If hooks are turned off, lmcap still works, more slowly: scripts go in small checked pieces, and you approve them yourself.

## Docs

- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Known limitations](docs/LIMITATIONS.md)
- [Benchmarks](docs/BENCHMARKS.md)
- [Plan](docs/PLAN.md)
- [Decisions](docs/DECISIONS.md)

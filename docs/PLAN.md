# Plan: a finished Figma file for every user

**Goal.** Someone installs the plugin, gives a website and a Figma file, and gets a file a senior designer would hand
over: five clear pages, real components, everything linked to tokens, every link accounted for. No manual repair.

**This is a product, not a project.** Every fix goes in the base code and must work on a site nobody here has seen.
Never add a rule, name or value for one site. Never repair a user's file by hand instead of fixing the cause.

## What went wrong in a real run, and why

| Result in the file                                   | Cause                                                                                                                                                | Status                                                   | Phase |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ----- |
| Cover, Read me, site map, flows and components empty | Claude must retype each script (up to 50,000 characters) as the `use_figma` argument. Long ones fail or arrive changed                               | Confirmed by the run report                              | 1     |
| Cover template "corrupt" twice                       | Same: the checksum caught a changed copy                                                                                                             | Confirmed                                                | 1     |
| The run still ended as if finished                   | Nothing checks the finished file                                                                                                                     | Confirmed: no such step                                  | 6     |
| No text styles, "fonts not installed"                | The fonts are in Figma. Captured names are compared letter by letter (`figma/profile.js`), so a different family or style spelling counts as missing | Mismatch confirmed; exact spelling to be recorded in 3.1 | 3     |
| Spacing tokens such as 3.25, 5.69, 8.94              | Measured values become tokens with no scale                                                                                                          | Confirmed (`src/design/tokens.ts`)                       | 3     |
| Components not linked to screens                     | `design.swap` is off, also in the handoff preset                                                                                                     | Confirmed (`src/config/load.ts`)                         | 4     |
| Components look like pasted layers                   | The kit clones captured layers, then guesses names and Auto Layout. What does not line up stays absolute                                             | Confirmed (`figma/kit/`)                                 | 4     |
| "Hidden: …" flows, no site-wide picture              | Flows come from 8 fixed recipes plus leftovers                                                                                                       | Confirmed (`src/structure/flows.ts`)                     | 5     |
| Many pages "not captured"                            | Only 2 pages per layout are captured (`samplesPerTemplate`), even far below the page limit                                                           | Changed in 0.5.6: the user chooses                       | 2     |
| Click search stopped early                           | Fixed budget of 4 minutes and 40 clicks a page                                                                                                       | Fixed in 0.5.8                                           | 2     |
| A page captured blank at every size                  | No check for a blank page before upload; a page with no text at all passes as "had no text"                                                          | Fixed in 0.5.8                                           | 2     |
| Video pages nearly empty                             | Videos are paused, never turned into a picture                                                                                                       | Fixed in 0.5.8                                           | 2     |

## The file every run must produce

| #   | Page               | Holds                                                                                   |
| --- | ------------------ | --------------------------------------------------------------------------------------- |
| 1   | **Cover**          | The cover, with the Read me beside it                                                   |
| 2   | **Experience map** | Section 1 _Site map_, Section 2 _User flows_                                            |
| 3   | **Design tokens**  | Colour, type, spacing, radius, elevation, each shown and explained                      |
| 4   | **Components**     | Atoms, Molecules, Organisms, Icons                                                      |
| 5   | **Screens**        | One Section per site area, named from the captured pages. _Archive_ is the last Section |

With the user's yes at the end, a **Case study** page comes after the Read me (built in 0.6.0).

Five pages instead of ten. Over 60 screens, page 5 becomes one page per area: `Screens · <Area>`. If Figma refuses a new
page (a plan's page limit), pages merge in this order instead of failing: 3 into 4, then 2 into 1.

## Phase 1: scripts reach Figma intact

**Built in 0.2.0**, and run with a real Claude Code session against the stand-in Figma server (`test/e2e/run.mjs`). Still to
check with Figma's real server and the desktop app.

Fixes most of the table, so it comes first. **Tested before planning:** with a stand-in Figma server, a `PreToolUse` hook
turned a 14-character placeholder into a 45,000-character script, and `PostToolUse` received the full answer.
Not yet tested: Figma's real server, the desktop app, and what a permission prompt shows.

- **1.1 Hook in.** `hooks/hooks.json` and `bin/hook.mjs`. Claude sends
  `// lmcap:<run>:<step>[:part]` + `return { placeholder: true }`; the hook replaces `code` with the script from disk.
  It must finish in under a second, and pass every other `use_figma` call through untouched.
- **1.2 Hook safety.** Replace only when the whole code matches the placeholder, the run exists on this machine and
  `fileKey` is that run's file. (Changed in 0.5.x: calls lmcap wrote down first, in the run's own file, are approved, so
  that the user does not have to.)
- **1.3 Hook out.** After the call, record the result (`figma-organized`, `figma-bind`, `figma-verified`, `figma-arranged`)
  and give Claude one line: `cover ok · next: …`. A failed record says so and names the code.
- **1.4 Capture loop too.** Record `generate_figma_design` tickets and answers the same way.
- **1.5 Without hooks.** the placeholder's own answer comes back: send the script in checked pieces of at most 6,000 characters,
  stored in the file, then run it. A damaged piece is sent again alone.
- **1.6 One driver.** `lmcap organize-next --run R` returns only the next placeholders. A step that fails is retried twice,
  then reported; steps that do not need it still run. SKILL.md §6 shrinks to this loop.

**Done when:** the full organize runs on the fixture site with a real `claude -p` and the stand-in server, both with hooks and
without, and all steps are recorded. No script text appears in the transcript.

## Phase 2: strict capture

**Built:** 2.2 in 0.5.6; 2.3, 2.4 and 2.5 in 0.5.8, tested with the fixture sites only. **Not built:** 2.1 as a table of every
link (gaps are listed, totals are not) and 2.6.

- **2.1 Link ledger.** Every internal link and control found on every page gets one row: `captured`, `same screen as X`,
  `external`, `unsafe`, `needs login`, `over limit` or `failed`. No row may be empty. `lmcap report` prints the totals.
- **2.2 Pages that repeat** with other content are captured once; the user chooses one, two or all (0.5.6). Every other page
  is captured, up to the page limit.
- **2.3 Click search** continues while it still finds new screens, up to 15 minutes, best candidates first.
- **2.4 Blank gate.** Before upload, count visible text and media. Nearly nothing: wait longer, then without the animation
  freeze, then with requests lmcap blocked listed in the report. Still blank: `LMC-CAP-0xx`, no empty frame in the file.
- **2.5 Media.** Replace each video, embedded player and canvas with a picture of what it shows (poster, else a screenshot of
  the element) in the copy that is captured.
- **2.6 Compare.** Store the page's text and image counts; verification fails a frame that has under half of them in Figma.

**Done when:** new fixtures (live page that never goes quiet, video page, late page, 12 pages of one layout) are all captured or
listed with a reason, and the ledger has no empty row.

## Phase 3: design tokens

**Built in 0.4.0**, tested only with the stand-in Figma. Components reach 100% linked (3.7) with Phase 4.

- **3.1 Font matching.** Compare without case, spaces, hyphens, generated prefixes or suffixes (`__Name_a1b2c3`, `Variable`,
  `Fallback`), and map weights (600 → `SemiBold` or `Semi Bold`). Font truly missing: nearest style in Inter, marked as substitute.
- **3.2 Two layers.** _Primitives_ (`color/blue/500`, `space/4`) and _Semantic_ tokens that point at them
  (`text/primary`, `surface/raised`, `border/default`, `action/primary/hover`). The site's own CSS names go in descriptions.
- **3.3 Real scales.** Fractions within 0.05 px merge; others are no token (linking them would move layers). Spacing follows the site's own step (usually 4), rare values stay raw and
  are counted. Radius: `none, sm, md, lg, xl, full`.
- **3.4 Exact scopes** for every variable: text colours only offer on text, spacing only on gaps, and so on.
- **3.5 Type styles** `Display, Heading, Title, Body, Label, Caption`, with size, line height and use. Elevation as effect styles.
- **3.6 Token page.** One Section per group: swatch, name, value, contrast on light and dark, where it is used.
- **3.7 Link everything.** Components: 100% of colours, type, spacing and radii. Screens: at least 90% of solid colours and
  text; the rest is listed, never changed to fit.

**Done when:** a fixture using the common web-font loaders gets text styles, and no token has a fractional value unless the site declares it.

## Phase 4: components (the largest phase)

Components are **built from a specification** measured on the site, not cloned from captured layers.

- **4.1 Specification.** For each component: anatomy, sizes, padding, gap, radius, token per property, states. Taken from the
  most used form; near-copies (≤ 2 px, same colours) join it instead of becoming variants.
- **4.2 Levels.** Each level is made of instances of the one below.
  - _Atoms:_ Icon, Button, Icon button, Link, Input, Select, Checkbox, Radio, Switch, Badge, Tag, Avatar, Divider, Progress.
  - _Molecules:_ Form field (label + input + help), Search, Nav item, Tab, Breadcrumb, Pagination, Card parts, Menu item, Alert.
  - _Organisms:_ Header, Footer, Sidebar, Card, Card row, Hero, Form, Table, Dialog, Drawer, Player.

  Only what the site has is built. Nothing is invented to fill a list.

- **4.3 Construction rules**, checked by a script for every component:

  | Rule        | Requirement                                                                                          |
  | ----------- | ---------------------------------------------------------------------------------------------------- |
  | Auto Layout | Every container. Absolute only for overlays such as a badge on an avatar                             |
  | Sizing      | Buttons, tags: hug. Fields, cards, bars: fill, with min and max width                                |
  | Properties  | `Size`, `Variant`, `State` in this order; text, icon switch and icon swap as properties              |
  | Names       | `Button`, `Card / Media`. Layers by role: `Container`, `Label`, `Leading icon`. No `Frame 12`, `div` |
  | Tokens      | No raw colour, type, spacing or radius                                                               |
  | Nesting     | Molecules and organisms use instances, never copies                                                  |
  | Variants    | No missing combinations, no two alike, at most 30 a set                                              |

- **4.4 States.** Default, Hover, Focus, Pressed, Disabled; fields add Filled and Error. States read from the site are marked
  _From site_; missing ones are listed as _Not on site_, not drawn as if they were real.
- **4.5 Accessibility.** Contrast 4.5:1 for text and 3:1 for borders and icons, visible focus, target at least 24 × 24 px
  (44 × 44 advised on touch), an accessible name for icon buttons, never colour alone. Failures show on the component's card
  with the nearest token that passes. The captured design is not changed silently.
- **4.6 Page layout.** One board per component, same grid: title and purpose, all variants with labels, size table
  (height, padding, gap, radius, type), anatomy, do and don't, accessibility result, "used in" links to screens.
- **4.7 Connect screens.** Turn `design.swap` on. Replace matching layers with instances, keeping text, pictures and icons.
  A swap that moves anything by more than 1 px is undone and counted. Target: 80% of buttons, links, fields, nav items and cards.

**Done when:** the rules script finds 0 problems on three different fixture sites, and changing one colour token changes its
components and screens.

**Built in 0.5.0**, tested only with the stand-in Figma. Card parts are layers of the card, not components of their own.

## Phase 5: Cover, Experience map, Screens

- **5.1 Cover page.** Cover and Read me side by side. The Read me has five short blocks: what this is, how to use the file, what
  was captured, what was not and why, how to update it. Long lists stay in `lmcap report`.
- **5.2 Site map.** A tree from the home page: thumbnail, name, address, code. Screens behind clicks, dialogs and login have their
  own marker with a legend. Every box links to its screen.
- **5.3 User flows by goal.** Named by what a person wants ("Find and watch a show"), built from the real links, with start,
  steps, choices and end. Arrows are attached to the screens and carry the control pressed. Steps no link supports are not
  drawn. Every captured screen is in at least one flow or listed under "Reached only from".
- **5.4 Order.** Main journey first, then account, search, help. No flow named "Hidden: …", and every page no flow passes
  through is listed with how to get to it (both in 0.5.8).
- **5.5 Screens.** `2.03 Pricing / Desktop / Default`. Sizes left to right, states top to bottom, equal gaps.
- **5.6 Prototype.** Every captured link between two screens becomes a prototype link; each flow is a starting point.

**Done when:** no overlapping boxes, no crossed labels and no dead links on the fixtures at 5, 30 and 150 screens.

## Phase 6: nothing is "done" until it is checked

- **6.1 `lmcap audit`.** **Built in 0.3.0** (`src/figma/audit.ts` holds the checks and limits; tested only with the stand-in
  Figma). Still to add with the phase that builds them: the five pages (5), every link in the ledger (2), nesting of
  components (4), prototype links (5). One read-only script checks the real file: five pages, none empty; ledger complete; component rules;
  token links; swap rate; names; overlaps; flow links. Each result is a number with a limit.
- **6.2 Repair.** A failed check reruns the step that owns it, twice at most, then audits again.
- **6.3 Honest ending.** The final message says "Complete" only when the audit passes. Otherwise "Finished with N problems", listed first.
- **6.4 Release test in real Figma.** A new scratch file, three sites (this repository's fixture site and two public demo sites
  whose licence allows it), then a review by eye of every page. Results go in `docs/VERIFICATION.md`.
- **6.5 Fresh user test.** Install from GitHub on macOS and Linux, run the README's exact commands, nothing else.

## Order

1 → 6.1 → 3 → 4 → 2 → 5 → the rest of 6. Phase 1 alone should fill the pages that were empty. The audit comes second so every later phase
is measured. Tokens come before components because components are built from them. Each phase ends with `pnpm check`, a
version bump and updated docs, and is useful on its own.

## Limits this plan does not remove

- Figma's own call limits. Phase 2 needs more calls on large sites; a stopped run continues where it stopped.
- Screens behind a login need the user to sign in. Pay, delete and send actions are never pressed.
- A component can only be as good as what the site shows. A site with six different buttons gets them merged where they are
  nearly equal, and listed where they are not.

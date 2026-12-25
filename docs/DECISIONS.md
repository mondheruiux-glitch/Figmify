# Decisions

Record changes to how lmcap works here: date, what was decided, and why.

## 2026-12-25 · Direction for the finished file (`docs/PLAN.md`)

- Scripts reach Figma through Claude Code hooks, not through Claude's own output. Long scripts retyped by Claude failed.
- Five pages: Cover (with the Read me), Experience map (site map and flows), Design tokens, Components, Screens.
- Components are built from a measured specification, not cloned from captured layers.
- Every internal link ends in the file or in the list of what is missing, with a reason.
- A run is "Complete" only when an audit of the real file passes.

## 2026-12-25 · Scripts reach Figma through hooks (`src/relay`, `bin/hook.mjs`)

- lmcap saves each script under `<state folder>/relay/<run>/`; Claude sends a one-line placeholder; a PreToolUse hook
  swaps in the script. Claude never copies code, so a script cannot arrive damaged and does not fill the conversation.
- The hook acts only when the whole code is a placeholder. It checks that the run is on this computer and that the call
  goes to the run's own file. It never approves a call. It refuses one only for an lmcap placeholder it cannot serve,
  because running the bare placeholder would waste a Figma call and look like "hooks are off".
- An answered script is deleted, so a placeholder sent twice runs once.
- PostToolUse hooks record answers and replace them with one small object that holds the next `calls`. For
  `generate_figma_design` this happens only for tickets `lmcap next` asked for and captures lmcap uploaded.
- `lmcap organize-next` drives organizing. It keeps its state in the run's events, so it can be called at any time. A step is
  tried three times; steps that need a failed one are left out and listed; the rest still run.
- Without hooks, scripts go in pieces of at most 6,000 characters, each with a checksum. Nothing runs until all are intact.
- Removed: `figma-bind`, `figma-arranged`, `figma-verified`, `figma-organized`, `figma-template`, `kit-audited`.
  `figma-answer` records any step. `figma-script` only prints.
- `test/e2e/run.mjs` runs the skill with a real Claude Code session and a stand-in Figma server. It is not in `pnpm check`
  because it needs a signed-in `claude` and uses quota.
- Every `organize-next` answer names the pages that are `stillEmpty`, and `lmcap report` lists an unfinished pass first. In a
  test without hooks Claude stopped 12 steps early because it took the cover for decoration.

## 2026-12-25 · A run that thinks the hooks are off repairs itself

- The placeholder said `lmcapHookMissing`. In a test Claude read that in lmcap's own output, took it for Figma's answer and
  went on without hooks. It now says `placeholder: true`, and only Figma's answer counts.
- A hook that records an answer proves that hooks work, so lmcap leaves the slow mode by itself. A later `--no-hooks` wins.

## 2026-12-25 · The finished file is checked (`figma/audit.js`, `src/figma/audit.ts`)

- Organizing ends with `audit:file` and `audit:screens:<n>` (40 screens a call, sent together). They only read the file, so
  they carry their code every time instead of storing it there.
- The limits are the ones of the plan, not what lmcap reaches today. Later phases have to turn the failing checks green;
  a limit is not lowered to make a run look good.
- Two levels: `broken` (missing, empty, blank, dead link) and `quality` (there, but not clean enough). Broken comes first.
- `lmcap audit` checks again without building; `organize-next` after it goes back to building. A check older than the last
  arranged screens does not count (`LMC-ORG-008`).
- The skill calls a file complete only when every check passes, otherwise it lists the problems with links.
- "Controls connected to a component" compares the number of instances with the number of controls found on the page. It does
  not match them one by one.
- The Flows page is always written. Without flows it was left empty; now it says why.

## 2026-12-25 · Design tokens in two layers (`src/design/palette.ts`, `typography.ts`, `tokens.ts`)

- Primitives are named by hue and lightness, not by the site's CSS names: those are often generated or say nothing. The CSS
  name goes into the description and the code syntax.
- A role belongs to one colour and one use (text, fill, border, icon). White can be `surface/default` and `text/on-action`,
  so changing the page background does not change button text. A colour without a role links to its primitive.
- The page background is the fill that covers the most, not the one used most often. Status colours are never guessed.
- A primitive that has a role for every use has no scope: Figma then offers only the role.
- A layer is linked within 0.05 px, not the 0.5 px of the first plan. Browsers round to 1/64 px; a larger difference is a real
  value, and linking it would move the layout. Such values are counted, not hidden.
- Font names are compared without case, spaces and what web-font loaders add; weights by number. The style has the real font,
  and linking a layer replaces the broken name. A substitute is never put on a captured layer.
- A shadow of several layers is one elevation. Before, its layers became separate tokens and nothing was linked.
- `md` is the most used size of a text group, so adding a page rarely renames the body style.
- The saved token set stays version 1: a set without roles still works, so an edited one is not lost.

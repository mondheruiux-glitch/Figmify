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

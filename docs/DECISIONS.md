# Decisions

Record changes to how lmcap works here: date, what was decided, and why.

## 2026-12-25 · Direction for the finished file (`docs/PLAN.md`)

- Scripts reach Figma through Claude Code hooks, not through Claude's own output. Long scripts retyped by Claude failed.
- Five pages: Cover (with the Read me), Experience map (site map and flows), Design tokens, Components, Screens.
- Components are built from a measured specification, not cloned from captured layers.
- Every internal link ends in the file or in the list of what is missing, with a reason.
- A run is "Complete" only when an audit of the real file passes.

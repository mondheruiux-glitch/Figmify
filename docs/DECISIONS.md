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

## 2026-12-25 · Components are built from measurements (`src/design/kit.ts`, `layout.ts`, `looks.ts`, `figma/kit/`)

- The page script reads the layers of each control and block (boxes, texts, icons, pictures). `layout.ts` turns the positions
  into Auto Layout: direction, gap, padding, alignment. Before, components were clones of captured layers, so they kept `div`
  names, fixed positions and raw values.
- `catalog.ts` holds the known components with level, purpose, do and do not. A component gets its name from what it is and
  holds, never from text on the page.
- Sizes and looks nobody can tell apart are one: before the tokens (2 px, near colours) and again after them, because two
  sizes can land on the same tokens.
- A set always has every combination. One the site never shows is drawn from the size and the look, and its board says so. A
  state the site does not have is only listed, because drawing it would invent a design.
- The kit's values take part in making the tokens (`needsOf`), then the kit moves to the nearest token (`snapKit`). That way
  no raw value is left, at the price of a pixel or two. The screens are not moved.
- Text styles keep the name they had in the file. After a swap the counts change, and names that follow counts would make
  every run rename styles.
- Icons are built before the components that use them. With the kit on, _Patterns_ is not built: those were copies.
- Components are updated in place by key, so instances and links stay. One that is no longer needed is removed only when no
  screen uses it.
- Each swap is checked: size, and place of every text, icon and picture, within 1 px. If not, the captured layer comes back.
- A text's line starts a whole number of pixels below the top of its element. The letters sit half a pixel off the middle of
  the line in many fonts, which made a gap of 6 read as 7 and move to the token 8. Found on a machine without the test pages'
  font; the tests now run one page with another font.
- Findings about the website itself (contrast, target size) are shown on the board and in the audit as `site`. They do not
  fail the audit: the file is right, the website is not, and the design is not changed silently.
- Tested on three unlike pages (`test/fixtures/sites`) in a mock Figma that computes Auto Layout (`figma-layout.ts`).
- `kit-audit` is gone; the audit of the file has its rules.

## 2026-12-27 · A picture is fetched and shrunk once in a run (`src/capture/image-cache.ts`)

- The next screen mostly shows the same pictures. Fetching and shrinking them again, one after another, was most of the
  time spent making a page lighter. They are now fetched 6 at a time, and originals and copies are kept while the run's
  daemon lives.
- A copy is made for the shown box rounded up to the next 100 px, so one made for a screen is never too small for another.
- "Not worth shrinking" is kept too. The cache holds 256 MB at most, oldest out first, and belongs to one run: a run can
  have a login.

## 2026-12-27 · A header or footer control is captured once (`planStateJobs`)

- A menu in the header opens on every page, and each page captured it again. A state now remembers whether a header, nav
  or footer control opened it, and a hash of the words, links and pictures it added.
- Same part of the page, same name, same size and nearly the same content: captured on the first page only. The other
  pages are listed as "same as", with the page that has the screen, and their spec cards link to it.
- A control in the page's own content (inside `main`, `article`, `section`, `aside` or a dialog) is never merged, even
  under the same name: the same label opens something else there.

## 2026-12-27 · Three pages are explored at a time (`src/interactions/explore-routes.ts`)

- Opening every control of every page one after another was most of a long scan, with nothing in the log for many minutes.
- Findings are collected per page and written in page order, so the run does not depend on which page finished first.
  Sign-in views still come from the first page in order that offers them: a later page that was quicker has its own
  dropped.
- The log has one `explore.page` line per page and size, with the time it took.

## 2026-12-27 · Estimates say "at least", and the run says how long is left

- `preflight` counts only what it can see before a scan, so its numbers are the least to expect. Scanning and capturing
  are counted apart (about 50 s a page and 40 s a screen).
- `next` and `status` give `eta`: the screens left × the median time of one in this run, from the fifth on. That time is
  the whole time between batches divided by their screens, so it holds page loads, Figma's answers and relaying, not
  only the upload. A gap over 10 minutes counts as a pause.

## 2026-12-27 · Images that are not displayed are sent empty (`blankHiddenImages`)

- Single-page apps keep every view in the page and hide it. Figma's script sends the full file of each of those images with
  every screen: most of the weight, and the cause of most attempts lost to size.
- Only an image with no box at all (`display: none` on it or a parent) is emptied. One off screen, see-through,
  `visibility: hidden` or in a carousel keeps its file: it has a box, so it has a place in the layers.

## 2026-12-27 · A smaller image copy has an address of its own, not a `data:` URL

- The capture sends a file once however often the page shows it. A `data:` URL is sent again for every use, so a page with
  repeated pictures got heavier by being made lighter.
- One copy per file, large enough for its largest use, is served at an address only this page can load.

## 2026-12-27 · A too large page is sent again from where it is (`src/figma/injector.ts`)

- The size was known only when the upload had started. The job went back to the queue: a new page load, a new capture ID
  and one attempt less, up to twice.
- The upload is now held until its size is known. One that is too large is stopped before it leaves, the page is made
  lighter where it is, and sent again with the same capture ID, at most twice in one attempt. Anything else fails as before.

## 2026-12-27 · A state found on desktop and on mobile is captured on both (`mergeSizes`)

- The same control has the same key at both sizes, and writing it once per size let the second replace the first: the
  desktop screen of a menu was silently dropped.
- A page's findings are now merged by key before they are written, with every size they were found at. What a header or
  footer control opened is kept per size, so the "same as" comparison never crosses sizes.
- Runs have more screens than before and take longer: these screens were missing.

## 2026-12-27 · The hook approves lmcap's own Figma calls (`src/relay/approvals.ts`)

- A run makes over a hundred Figma calls. Asking the user about them made a run that should go by itself wait for clicks.
  This replaces the earlier rule that the hook never approves a call.
- lmcap writes down what it is about to ask for, and the hook approves only that: a script it saved for the run, a capture
  `lmcap next` listed, and, for two hours after `preflight`, the look at the file it was given. Always in that Figma file, never
  with a field lmcap does not send. Allowing the Figma tools in the skill would have been shorter, but then text on a captured
  website could lead Claude to change any file of the user without a question.
- Whether the user may capture the site is still asked: only they know.
- Without hooks nothing is approved.
- The skill itself allows only lmcap's launcher and reading its own help pages. `test/e2e/run.mjs` now gives Claude nothing
  beforehand and lists every call the user would have been asked about (`refused`): it should be empty.
- When Figma does not offer `generate_figma_design`, the skill stops before the scan and says that no setting changes it.

## 2026-12-27 · The stand-in Figma draws the captured page (`test/fixtures/layers.ts`)

- `test/e2e/run.mjs` used one made-up frame of three layers for every capture, so no control could ever be connected to a
  component and the audit always said 0%. The stand-in now builds the layers the page really had, the way
  `test/integration/site-scene.ts` already did; both use the same code.
- It is still a model of a capture. Only a run with real Figma shows how its own layers fit.

## 2026-12-28 · Installing is one message to Claude; the plugin brings Figma's connection

- Users paste the repository's link and ask Claude to install it. The README says what Claude then does, including the
  first-run setup, so the first capture does not wait for packages and a browser.
- `.claude-plugin/plugin.json` declares Figma's MCP server, so there is no `claude mcp add`. A user who had connected
  Figma already keeps theirs: Claude Code does not start a second one with the same address.
- Signing in to Figma stays the user's step. `claude mcp login` refuses to run without a real terminal, which is how Claude
  runs commands.

## 2026-12-28 · A sign-in command for where there is no `/mcp` menu

- The desktop app may not offer `/mcp`. `claude mcp login plugin:lmcap:figma` in a Terminal opens the same Figma page.
- Claude gives the command with the path of the program it runs in (`CLAUDE_CODE_EXECPATH`): a desktop install may not put
  `claude` on the Terminal's path, and that path differs on every computer, so it is never written in the repository.

## 2026-12-29 · The user chooses the sizes, and repeated pages are captured once

- The skill asks once, in one step: the right to capture, which sizes, and how many examples of repeated pages. What the user
  already said is not asked again. Presets, page limits and organizing are still not asked about.
- `discovery.samplesPerTemplate` is 1 (was 2): one post shows the design of every post. `--samples N|all` changes it.
- Pages are grouped after they were opened, by address **and** by what they are built of (`PageFacts.layout`: element kinds and
  class names, without header, nav, footer and plain text tags). By address alone, a blog with fewer than 8 posts was captured
  in full, and an app with 8 screens under `/app/` lost all but two of them.
- Pages the site's menu lists are screens of their own, even when they share a frame; previous/next links are not a menu.
  Pages with too few named elements to compare are all kept. When unsure, lmcap keeps a page.
- Three alike pages make a group, two do not: `/company/about` and `/company/team` often share a frame and are both wanted.
- `/en/…` holds a whole site, so it is not a collection.
- Pages at the top are never grouped by lmcap (`/about` and `/careers` are often built the same). The user can say it:
  `--one-of '/city-*'`.
- With only a size chosen that menus and form steps are not looked for at (the tablet), they are looked for at that size.
- `preflight` counts the start page's links as well as the sitemap, which often leaves posts out, so the question can name them.

## 2026-12-29 · The desktop app's Figma connector does not count

- It has `use_figma` but not `generate_figma_design`, so the skill took a desktop session for a cloud session and never
  asked for the sign-in.
- With two Figma servers the skill uses the one with the capture tool, for every call.

## 2026-12-29 · What a full audit found, and what changed (0.5.8)

- **The scan runs in a process of its own.** Measured with Claude Code 2.1: a command without a timeout goes to the background
  after 2 minutes and is stopped 10 minutes later. A large scan takes longer, was stopped, and started over each time.
  `lmcap scan` now waits at most 9 minutes and answers `scanning`; the same command goes on waiting. In a terminal it runs as
  before. One scan per site and file: other options need `--fresh`, which replaces the running one.
- **An install that was stopped no longer blocks the next one** for ten minutes: the lock names its process.
- **Blank pages are not uploaded.** Judged by what is painted, not by the text in the page: text can be there and invisible.
  One more try with the animations running, because stopping them can leave a page at its empty start. Then `LMC-CAP-007`.
- **A page the site links to is never dropped because the site's "not found" page is empty.** It vanished without a word; now
  it is captured or reported as blank. Addresses only guessed from the site's scripts are still dropped.
- **Videos, canvases and embedded pages become pictures.** Everything else is hidden while the picture is taken, so a title over
  a video stays text. The element is hidden, not removed: an embedded page that is taken out and put back loads again. The page
  is compared before and after, with the exact picture; only then is a large one saved as JPEG.
- **The click search** may take 15 minutes instead of 4, but after 4 only while the last 80 clicks found a new screen.
- **Flows** are named "Open …", never "Hidden: …". Pages no flow passes through are drawn under "Other screens" with how to get
  to each: inventing a flow for each page would hide the real ones.
- **Component widths are not a look.** A footer that is only narrower on a phone was two variants that looked the same.
- **Signing in:** the skill no longer reads a site's scripts by itself. It cost the user an extra approval, for screens they had
  not asked for.

## 2026-12-29 · A case study page, when the user wants one (0.6.0)

- **Asked at the very end**, after the report. The capture needs no answer to it, and most of the page comes from the capture.
- **A page in the same Figma file**, not a website: the screens, tokens and components it shows and links to are there.
- **Structure from a blueprint** (`skills/lmcap/reference/case-study-blueprint.md`): the project owner's file, without its
  names, links, examples from real projects and web code. Order, limits per section and page layout are in the code.
- **Words from the user, in one round of questions.** Claude writes them as JSON; lmcap checks and draws. The checks are the ones that
  keep it honest: a decision needs a cost, a result its method, a study its publisher, a persona what it is based on, a status what is
  not real. A concept and assumed personas are named on the page without being asked.
- **No approval of the text before drawing**, unlike the blueprint: the page itself is easier to judge than a list of texts, and
  a change is one more step.
- **Claude writes the text in `~/.lmcap/drafts/`**, the one folder the skill may write and read without an approval. In a real session
  a file elsewhere was refused, and so was the text on the command line. The questions use the question box for the same reason: a
  skill's permissions end with the user's next message.
- **The script knows three shapes** (box, text, picture). The whole layout is built in TypeScript, where it can be tested.
- **A page edited by hand is kept** beside the new one: the user puts old screens in it, and a recapture draws the page again.
- **It is an organize step** (`casestudy`), so retries, the audit and "only what changed" work as for every other page.

## The video on the front page

- **One video in `docs/media/`**, 1080 × 1920 at 30 frames a second: it can be posted as it is, and it stays small, because
  everyone who installs the plugin downloads it too.
- **A moving, silent preview that links to it** (`video-preview.webp`): GitHub does not play a video file from the repository
  inside a README, and an animated picture plays by itself.
- **Made-up shop and AI voice, said next to the link.** No real website, user or number is in it.

# Known limitations

- A video, canvas or embedded page becomes a picture of what it shows at that moment, not layers. A video needs a format the
  test browser can play (WebM, not always MP4) or a poster; one that shows nothing is left as it is and named in the report.
- At most 20 of them a page. One that would look different as a picture is left as it is.
- A page that stays blank is loaded a second time with its animations running, then reported as `LMC-CAP-007`. No empty frame is
  made. A page that is meant to be empty is reported too.
- The click search goes on for 4 minutes, and up to 15 while it still finds screens (at most 40 controls a page, 2,000 in all).
- A scan runs in a process of its own. `lmcap scan` waits up to 9 minutes for it, then says `scanning`; the same command goes on
  waiting. Restarting the computer ends it, and the next scan starts over.
- The case study page is as good as the answers: lmcap checks that a decision names its cost and a result its method, not that they
  are true. Claude does not look at the screens, so it says about them only what you said.
- The case study is one desktop page (1440 px) in Figma. There is no phone version and no website of it. Its pictures show the top of a
  screen, and old screens have to be put in by hand.
- Layer quality is Figma's converter's. lmcap controls readiness and scope, not how layers are built.
- Content inside inner scroll containers (app shells where `body` doesn't scroll) is captured as shown, not expanded.
- Content that mounts after more than `ready.contentQuietMs` (2 s) of complete silence (no request, no DOM change) is not waited for; the screen is flagged `incomplete` (`lmcap status`) and can be redone with `lmcap recapture --incomplete`.
- Reveal fixes touch only in-flow elements hidden by opacity or visibility. Positioned overlays (hover cards, menus, tooltips) stay as they are. Entrance offsets made of translate/scale are reset; rotations are kept.
- Observers whose root is an element (carousels, scroll panes) behave natively, so only their visible slide is captured.
- Pages taller than `maxPageHeight` (16,000 px) are scrolled only that far for lazy content; captures over 50 MB fail with LMC-CAP-003.
- Matching captured frames to jobs uses the node ID when Figma returns one, else the frame width inside the route's Section.
- Unix sockets limit path length (~104 bytes on macOS); set LMCAP_HOME to a short folder if the daemon can't start.
- Setting `routeOverrides[glob].freeze = false` skips `FREEZE_CSS`, `finishAnimations`, and animation finishing in `settle`; animations keep running at their current frame rather than snapping to their final state.
- Lighten: a flattened block is one image layer in Figma, not editable shapes. Only blocks with no text and no controls are flattened; turn it off with `lighten.flatten: false` (or per route).
- Lighten: images are resampled to 2× their displayed size (1× after a size failure), so zooming far into an image in Figma shows less detail than the original file. Opaque images become JPEG.
- Lighten: an image that cannot be fetched again (blocked, signed URL that expired) is kept as it is.
- Lighten: a picture in a view that is not displayed (`display: none`) is sent empty, so it is empty in the Figma layers, if the hidden layer is kept at all. Capture that view as its own state to get its pictures, or set `lighten.images: false`.
- A header, nav or footer control with the same content on many pages is captured on the first page only; the others are listed as "same as". If that one capture fails, none of them has the screen until it is recaptured.
- Organize: no prototype links across pages. On per-area layouts, links to other areas are NODE hyperlinks in spec cards instead.
- Organize: a state frame gets a hotspot from its opener's box on the Default frame; wizard steps get none, and a control that is hidden when the page is captured gets none. The spec card and Interaction annotations always name the steps.
- Organize: Figma allows one flow starting point per frame, so a flow that starts on the same frame as an earlier one (usually Home) has no starting point of its own.
- Organize: roles, areas and flows are heuristics. Check `lmcap blueprint` on unusual sites and adjust with `--set`.
- Organize: flow thumbnails use `exportAsync`, about 0.3–1 s per unique screen in the flows step.
- Organize: running `arrange` after a recapture repositions route Sections; run the organize steps again afterwards.
- Organize: Figma's plugin API does not offer `setFileThumbnailNodeAsync` inside `use_figma`, so the file thumbnail is not set automatically. The Read me says: right-click the Cover frame → Set as thumbnail.
- Organize: pages that share one `<title>` are named from their URL path instead, so screens and flows stay distinguishable.
- Organize: when no flow recipe fits (small sites), the Flows page shows short "visit" flows built from the header navigation and real links; with no links at all it explains why it is empty.
- Organize: "What is this screen" comes from the page role (URL patterns) plus the page's own headings and counts. It describes what is there; it does not judge intent.
- Design tokens: a font Figma does not have gets a text style with a substitute (listed as `skippedFonts`). Captured texts in that font are not linked, because another font would change the screen.
- Design tokens: gradients, images and blur effects are not tokenised; there is one mode (a capture shows one theme).
- Design tokens: a layer more than 0.05 px off a spacing or radius token stays unlinked and is counted on the Design tokens page.
- Design tokens: roles such as `text/secondary` are read from how often and where a colour is used. A colour without a clear role is linked to its primitive. Danger, success, warning and info come only from the site's own variable names.
- Design tokens: which part of the page a colour covers is estimated from layer sizes, so a site with a full-page picture can get another colour as `surface/default`. Rename it with `lmcap tokens --set`.
- Design tokens: running 0.4.0 on a file made earlier keeps the old collection for the primitives and adds the roles. Layers already linked to an old variable stay linked to it.
- Design tokens: variables lmcap made earlier that a new token set no longer contains are left in place (listed as `stale`), because layers may still be bound to them.
- Design tokens: publishing the collection as a library is done in Figma (Assets → Publish); the plugin API cannot do it.
- Components: Chromium only. Hover, focus and pressed come from CSS pseudo-classes (forced, no events). Styles a site applies with JavaScript on `mouseenter` or `focus` are not seen; open menus and dialogs come only from the interaction states captured with `--preset handoff`.
- Components: kinds are guessed from tags, ARIA and style, not from names. A link painted like a button is a Button unless it sits in a nav with look-alike siblings. Check `lmcap kit` on unusual sites.
- Components: a gradient is drawn as its first colour. A picture behind a component is not copied: it is shown on the light or dark surface by its colour only.
- Components: values are moved to the nearest token, so a component can differ from the site by a few pixels of padding. The captured screens keep the exact values.
- Components: a combination of size and look the site never shows together is drawn from the two, and named on the board. States are never combined that way.
- Components: at most `design.maxKitSets` sets (40), 3 sizes and 30 variants a set; the least used are left out. At most 400 elements are read per screen.
- Components: screens captured before 0.5.0 have no measured layers; recapture them with `design.kit` on. The first run of 0.5.0 on an older file replaces the old kit Sections.
- Patterns (`design.components` without `design.kit`): found by layer structure (text and pictures ignored, at least `design.minRepeats` copies). Look-alikes that mean different things can end up in one component; rename or split them in Figma.
- Icons: found by shape (small, no text, no pictures, only vector layers), deduplicated by size and path. The same icon in two colours is one component (the first colour seen); icons drawn as CSS or fonts, or inside flattened blocks, are not found. Names come from `aria-label`, `<title>` or `alt`; otherwise `Icon 24x24`.
- Connecting screens: a layer is found by its box in the frame. It stays as captured when its font is not installed, when an instance would lose or move something by more than 1 px, or when it is not found; each case is counted.
- The step walker only understands standard controls (radios, inputs, selects, file pickers) and buttons named Continue, Next, Get started, Start, Proceed, Preview or Review. Emailed codes and steps that need a server reply stop it; `notCaptured` lists where.
- Figma limits how many MCP calls an account can make, by plan and seat, and changes the numbers. On a Starter plan with a View seat, two full runs worked in December 2026 and a later session was refused after a few calls. If Figma refuses, lmcap cannot go on until the limit resets or the plan changes; see Figma's rate-limits page.
- `generate_figma_design` is not offered in every Claude client. Without it lmcap cannot capture. The Figma connector of the desktop app did not have it (December 2026); the plugin's own connection does.
- Safety: before lmcap clicks, the page stops sending socket messages and beacons, and requests whose address names a change (`delete`, `follow`, `checkout`…) are held back. A button with a harmless name that changes something through a plain GET to a harmless-looking address, a redirect, or a socket opened by a web worker is still not caught. Set `discovery.clickProbe.enabled` to false for a site where that matters.
- Safety words exist for English, French, Spanish, Portuguese, German, Italian and Arabic. On a page whose `lang` is another language lmcap presses only tabs, menus and disclosures, so screens behind other buttons are missed (listed in the Read me).
- A view that loads its content over a socket message after a click is captured without that content, or not at all.
- Pages that repeat with other content (blog posts, products) are captured once (`--samples 2`, `--samples all` for more); the
  Read me says how many were left out per kind. A kind is at least three pages under one address that are built the same, so
  two posts are both captured, and pages at the top (`/paris`, `/london`) repeat only when you say so: `--one-of '/{paris,london}'`.
- Left-out pages are still opened during the scan, to compare them (at most three times the page limit). They cost no Figma calls.
- A screen sent over 20 MB arrives but Figma opens it slowly. Empty blocks in a Figma screen are retried once; their cause on real sites (mostly at tablet width) is still unknown.
- The Figma call estimate is a rough target. Batches of 12 and the polling delay have not been tried against real Figma; use `--batch 6` if calls are refused.
- The hooks that carry scripts were tried with Claude Code and a stand-in Figma server, not yet with Figma's own server or in the desktop app. A client without plugin hooks uses the slower way (small checked pieces).
- The check of the finished file (`lmcap audit`) was tried with the stand-in Figma server only. It reads what is in the file: it cannot tell whether a screen looks like the site, and pages are counted as found only when the scan found them.

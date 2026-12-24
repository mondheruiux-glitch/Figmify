# Figma templates: "for claude" page

The design pieces lmcap copies into your Figma file.

| Template          | Where                                         | File                | A run changes only                                                     |
| ----------------- | --------------------------------------------- | ------------------- | ---------------------------------------------------------------------- |
| Cover for website | section Cover, frame `10720:21289`, 1920x1080 | cover-website.json  | project name, host/date text, logo, 3 stats, laptop screen photo       |
| Cover for mobile  | section Cover, frame `10721:2651`, 1920x1080  | cover-mobile.json   | project name, host/date text, logo, 3 stats, 7 phone screens           |
| Site map pieces   | section sitemap `10721:940`                   | sitemap-pieces.json | area chip text and dot colour, card photo and 3 texts, connector sizes |
| Flow pieces       | section flows `10721:954`                     | flows-pieces.json   | card photo and 3 texts, arrow length                                   |

Node IDs refer to this file only. Entries marked "inferred" must be re-read before use.

## Saved copy (works without the Figma page)

The page can disappear from a Figma file, so the template itself is saved here. The node IDs above only help while the page exists.

| File                         | What it holds                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------- |
| tree/cover.json              | Section Cover: both cover frames, the glare and the phone device (stored once, used by `use`)     |
| tree/sitemap.json            | Section sitemap: area chip, page card, connectors                                                 |
| tree/flows.json              | Section flows: step card and arrow                                                                |
| tree/components.json         | Section components: the 8 pieces in full, plus how a run assembles them                           |
| assets/iphone-13pm-bezel.png | The only picture in the template (the phone bezel, 372x750). Photos are slots filled at run time. |

Each tree node keeps `id`, type `t`, name `n`, position and size, fills, strokes, effects, auto layout `al`, text `text`, and vector `paths`.
An image fill is either `{"slot": name}` (filled by a run) or `{"asset": path}` (a file in `assets/`).

Re-export after you change the page in Figma: run `figma/template-export.js` (read-only) with `mode: "export"` for each section id.

## Optional pieces for the design-system page

`kit.js` draws these plain when the page has none. To style them, add a frame with these names to the components section, tag it, and list its id in `components-pieces.json`:

- `doc card`: text layers `Name`, and a frame for each of Purpose, Anatomy, Properties, States, Behavior, Usage, Accessibility, Developer notes, each holding text layers `Key` and `Value`.

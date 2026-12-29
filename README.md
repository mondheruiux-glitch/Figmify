# Figmify

**Turn a website into an organized Figma file: editable screens, design tokens, components, user flows and a site map.**

[![check](https://github.com/mondheruiux-glitch/Figmify/actions/workflows/check.yml/badge.svg)](https://github.com/mondheruiux-glitch/Figmify/actions/workflows/check.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![You give Claude Code a website link and a Figma file link. Figmify fills the file with a cover, a read me, a site map, flows, design tokens, components and screens.](docs/images/overview.svg)

Figmify is a free, open source plugin for [Claude Code](https://claude.com/claude-code). You give Claude two links, a website and
a Figma Design file. It opens the site in its own browser, finds the pages, menus and pop-ups, and rebuilds them in
Figma as real layers, not as flat screenshots. Inside Claude Code the plugin is called `lmcap`.

<p align="center">
  <a href="docs/media/figmify.mp4"><img src="docs/media/video-preview.webp" width="360" alt="A 40-second video: a website and a Figma file link go in, and Figmify builds the screens, site map, flows, design tokens and components"></a>
  <br>
  <a href="docs/media/figmify.mp4"><b>▶ Play the video with sound</b></a> (40 seconds)
  <br>
  <sub>An animation with a made-up shop and an AI voice, not a screen recording.</sub>
</p>

**Contents:** [What you get](#what-you-get) · [Who it is for](#who-it-is-for) · [What you need](#what-you-need) ·
[Install](#install-ask-claude) · [Use it](#use-it) · [Rules](#rules) · [Limits](#good-to-know) · [Help](#help-and-contributing)

## What you get

| Page in Figma     | What is in it                                                                            |
| ----------------- | ---------------------------------------------------------------------------------------- |
| **Cover**         | The site, the date and the numbers                                                       |
| **Read me**       | How the file works, how things are named, and what was not captured                      |
| **Case study**    | Only if you want one: your project's story, from your own answers                        |
| **Site map**      | Every page by area, linked to its screens                                                |
| **Flows**         | What people do on the site, step by step, with pictures                                  |
| **Design tokens** | Colours, type, spacing, corners and shadows, as Figma variables and styles               |
| **Components**    | Buttons, fields, cards, headers… in Auto Layout, with sizes, variants and states         |
| **Screens**       | The pages on desktop, tablet and mobile, also menus and pop-ups that have no own address |

At the end Figmify checks the file and tells you what is missing. It does not hide gaps.

## Who it is for

- **Designers** who have a live site but no design file, or an old one.
- **Teams** who want to audit or redesign a site, or start a design system from what is already there.
- **Freelancers and agencies** who take over a client's website.
- **Anyone who writes a case study** and needs the screens and the structure in one place.

## What you need

- **[Claude Code](https://claude.com/claude-code)** 2.1.275 or newer, on your own computer: macOS, Linux, or Windows with WSL.
- **[Node.js](https://nodejs.org) 24** or newer. Claude checks this for you.
- **A Figma account** and a Figma **Design** file you can edit. Figma decides which plans can use its MCP server and how often: a free
  plan can reach its limit in the middle of a large site.
- **A website you have the right to capture.** See [Rules](#rules).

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

<details>
<summary>Install by hand</summary>

```bash
claude plugin marketplace add https://github.com/mondheruiux-glitch/Figmify
claude plugin install lmcap@figmify
```

Then the three things above. Updating, removing and private sites: [docs/INSTALL.md](docs/INSTALL.md).

</details>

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

## Use it

```text
/lmcap:lmcap https://your-site.example <your-Figma-File-link>
```

Claude asks a few questions first, then works by itself. You can also just say what you want, for example "desktop and mobile, no blog":

- **Sizes:** desktop, tablet and mobile: all of them, two, or one.
- **Pages that repeat:** for a blog, a shop or a list, Figmify captures the list page and **one** example (one post, one product),
  not every one. Ask for two examples, or for every page, if you want more.
- **Parts of the site:** "leave out `/help`", "only `/shop`", or "the city pages are all the same, one is enough".

A small site takes minutes. A large one, on three sizes, can take hours: Claude says how long is left.

### A case study, if you want one

When the file is ready, Claude asks if you want a case study of the project. Say yes and answer its questions, or send your notes:
your role, what was wrong, your decisions and what they cost, what improved. Figmify then draws a **Case study** page in the
same Figma file, in the colours and fonts of your site, with your captured screens.

It holds only what you said. What you do not know is left out, and nothing is made up. Old screens are empty places for your own
pictures. You can also ask later: `/lmcap case study of my last capture`.

## Rules

### For you

1. **Capture only what you may capture:** sites you own, build for a client, or have written permission to copy. Claude asks you, and
   your yes is your statement. Figmify cannot check it.
2. **Keep the file as private as the site.** A capture can hold personal data and work under copyright.
3. **Use a Figma file you are happy to have changed.** After your yes, Figmify writes to it without asking again.
4. **Do not use it to imitate a brand** or to pass off somebody else's design as yours.

### What Figmify does and does not do

- It never logs in for you, and never goes around a login, a captcha or two-step sign-in. For a private site you sign in once yourself.
- It skips buttons that log out, delete or pay. A button with a harmless name that still changes something can be missed, so be
  careful with a live site where you are signed in.
- It approves only its own Figma steps, only in the file you gave. For everything else Claude Code asks you as usual.
  To be asked every time, add `mcp__plugin_lmcap_figma__use_figma` and `mcp__plugin_lmcap_figma__generate_figma_design` to
  `permissions.ask` ([details](docs/REFERENCE.md#how-scripts-reach-figma)).
- Captures, logs and saved logins stay on your computer, in `~/.lmcap/`. The screens go to Figma. What Claude reads, such as page names and
  your answers, goes to Anthropic, like everything in Claude Code.

## Good to know

- Figmify is young. Look through the file before you hand it over.
- Figma's own tool turns the page into layers, so some layers need cleaning up. Videos and animations become still pictures.
- Page areas, flows and component names are good guesses. You can ask Claude to change them.
- It does not run in Claude Code on the web when Figma does not offer its capture tool there.

The full list: [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## Help and contributing

- **Something went wrong?** Look in [Troubleshooting](docs/TROUBLESHOOTING.md), then [open an issue](https://github.com/mondheruiux-glitch/Figmify/issues/new/choose).
- **Want to help?** Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).
- **Found a security problem?** Do not post the details in an issue. See [SECURITY.md](SECURITY.md).

| Document                             | For                                        |
| ------------------------------------ | ------------------------------------------ |
| [Install](docs/INSTALL.md)           | Updating, removing, private sites          |
| [Reference](docs/REFERENCE.md)       | Every command and setting                  |
| [Limitations](docs/LIMITATIONS.md)   | What it cannot do                          |
| [Changelog](CHANGELOG.md)            | What changed in each version               |
| [Plan](docs/PLAN.md)                 | Where the project is going                 |
| [Decisions](docs/DECISIONS.md)       | Why it works the way it does               |
| [Verification](docs/VERIFICATION.md) | What was checked by hand, and what was not |

## License

[MIT](LICENSE). The license covers Figmify, not the websites you capture. Figmify is an independent project. It is not made or endorsed by
Figma or Anthropic; their names belong to them.

# Install lmcap in Claude Code

lmcap is a Claude Code plugin. You do not clone this repository to use it.

## You need

- **Claude Code** 2.1.275 or newer, on macOS, Linux, or Windows through WSL.
- **Node 24 or newer** (`node --version`). Get it from nodejs.org.
- A **Figma account** that can edit the Design file you capture into.

## Install

The easy way is to ask Claude Code: `Install this for me: https://github.com/mondheruiux-glitch/Figmify`
(it follows [the steps in the README](../README.md#install-ask-claude)). By hand, in a terminal:

```bash
claude plugin marketplace add https://github.com/mondheruiux-glitch/Figmify
claude plugin install lmcap@figmify
```

Then restart Claude Code. The same inside Claude Code: `/plugin marketplace add https://github.com/mondheruiux-glitch/Figmify`,
then `/plugin install lmcap@figmify`.

The install warns that "the packages it lists were not installed, because it uses a yarn or pnpm lockfile, which plugin
installs do not support". You can ignore it: lmcap installs its packages itself on the first run (below).

## Connect Figma (once)

The plugin brings the connection to Figma's MCP server (`https://mcp.figma.com/mcp`). In Claude Code, type `/mcp`, choose
`figma` (listed as `plugin:lmcap:figma`), then **Authenticate**, and allow it in the browser. If you connected Figma before, Claude Code uses that one and
there is nothing to do.

The desktop app may not have the `/mcp` menu. Sign in from a Terminal instead, then click **Allow** on the Figma page that
opens:

```bash
claude mcp login plugin:lmcap:figma
```

If the Terminal does not know `claude`, ask Claude in the app for this command with the full path to its program.

Which Figma plans and seats can use the MCP server, and its rate limits, are Figma's to set:
https://developers.figma.com/docs/figma-mcp-server/

## Run it

```text
/lmcap:lmcap https://the-site.example https://www.figma.com/design/<FILE_KEY>/<Name>
```

Claude asks once: do you have the right to capture that site, which sizes (desktop, tablet, mobile), and is one example of
repeated pages such as blog posts enough? Then it finds the pages, captures them,
and organizes the Figma file (Cover, Read me, Site map, Flows, Design tokens, Components, screens).

After your yes it runs by itself: the plugin approves its own Figma steps, only in the file you gave
([what it approves](../README.md#how-scripts-reach-figma)). It writes to that file without asking again, so use one you are
happy to have changed.

Run it in Claude Code on your computer. Figma may not offer its capture tool (`generate_figma_design`) in cloud sessions;
lmcap then says so before it scans.

**The first run installs lmcap** inside the plugin folder: packages, a build, and a Chromium browser of about 150 MB
in Playwright's shared cache. It takes a few minutes (it is printed step by step with its time). Later runs start at once. After a plugin update the packages are installed again
(a few seconds; the browser is reused).

On Linux, Chromium needs some system libraries. If `doctor` reports them missing, run the command it prints (it needs sudo).

## Where things live

| What                               | Where                                                                        |
| ---------------------------------- | ---------------------------------------------------------------------------- |
| The plugin                         | `~/.claude/plugins/cache/figmify/lmcap/<version>/`                           |
| Runs, captures, logs, saved logins | `~/.lmcap/` (or `.lmcap/` in a project that already has one with runs in it) |
| Settings per project (optional)    | `lmcap.config.json` in the folder you run Claude from                        |

The plugin adds hooks for Figma's `use_figma` and `generate_figma_design` tools: they send lmcap's scripts from disk and
record the answers. `/hooks` in Claude Code lists them. If your organization turns hooks off, runs are slower but work.

Set `LMCAP_HOME` to keep the state folder somewhere else (keep the path short: Unix sockets allow about 100 characters).

## Update, check, remove

```text
/plugin update lmcap@figmify
```

```bash
claude plugin update lmcap@figmify          # same, from a shell
claude plugin uninstall lmcap@figmify       # remove the plugin
rm -rf ~/.lmcap                             # delete runs, logs and saved logins (optional)
```

To check the install, ask Claude to run lmcap's `doctor` command; every check should say `ok`.
When a check fails, its message names the fix.

## Private sites

lmcap never logs in for you. Run the login command once yourself; Claude prints it with the right path when a run needs it:

```bash
node "<plugin folder>/bin/lmcap.mjs" login --url https://staging.example.com/login
```

If the login page is on another host than the site (`auth.example.com` for `app.example.com`), add `--site https://app.example.com`.

## Use it only on sites you may capture

See the note at the top of the [README](../README.md).

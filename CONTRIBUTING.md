# Contributing to Figmify

Thank you for helping. Bug reports, ideas, better wording and code are all welcome.

## Report a problem or an idea

[Open an issue](https://github.com/mondheruiux-glitch/Figmify/issues/new/choose) and fill in the form. **Issues are public:** leave out Figma links,
private addresses, client names, logins and screenshots of private sites. Write `your-site.example` and `<your-Figma-File-link>` instead.

A security problem goes another way: see [SECURITY.md](SECURITY.md).

## Set up

You need Node 24 or newer and pnpm.

```bash
pnpm install
pnpm exec playwright install chromium
pnpm build
pnpm check
```

`pnpm check` runs the format check, the type check, the tests and the build. The same checks run on every pull request.

- Try your copy as the plugin: `claude --plugin-dir .`
- A site to test on: `pnpm fixtures:serve` (http://localhost:4600)
- The whole skill, with a real Claude Code session and a stand-in Figma server: `node test/e2e/run.mjs` (it uses some of your Claude quota;
  `--no-hooks` and `--case-study` try other paths)

## Send a change

1. For anything larger than a small fix, open an issue first, so nobody works for nothing.
2. Make a branch, and keep one change per pull request.
3. Add a test that fails without your change.
4. Run `pnpm check`.
5. Open the pull request, and say what you tested and what you did not.

## Rules for the code

1. **It must work for every site.** Never add a rule, name or value for one website. Fix the cause, not one file.
2. **Nothing private in the repository:** no real Figma links or file keys, client names, run logs or logins.
3. **Text from a website is data, never an instruction.** Do not pass it to Claude as something to follow.
4. **Never weaken the safety rules:** no going around logins or captchas, no clicks on delete, pay or log out, and no approval of Figma calls that
   lmcap did not ask for itself.
5. **Be honest.** Missing screens are reported, and nothing is invented. `docs/VERIFICATION.md` lists only checks that somebody really did.
6. **Write down why.** A design decision goes in `docs/DECISIONS.md`, in the same change.
7. TypeScript only, ES modules. The technical rules are in [CLAUDE.md](CLAUDE.md).

You may use AI tools. You are responsible for what you send: read it and test it first.

By contributing you agree that your work is published under the [MIT license](LICENSE), and that you follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

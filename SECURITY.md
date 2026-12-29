# Security

## Supported versions

Only the newest version gets fixes. Update first: `claude plugin update lmcap@figmify`.

## Report a problem

**Do not write the details in a public issue.**

1. If the [Security page](https://github.com/mondheruiux-glitch/Figmify/security) shows **Report a vulnerability**, use it. Only the maintainers see it.
2. If it does not, [open an issue](https://github.com/mondheruiux-glitch/Figmify/issues/new/choose) that says only "I found a security problem, how can I reach you?".

Say which version you use, what can happen, and how to repeat it. This is a small project run in free time, so an answer can take some days.

## What counts

Examples:

- A website can make Claude or lmcap do something the user did not ask for.
- The hook approves a Figma call that lmcap did not ask for, or in another file.
- A saved login, a cookie or private page content ends up somewhere it should not be.
- lmcap clicks something that deletes, pays or sends.

What Figma, Claude Code or a captured website do by themselves is for their own makers.

## Keep yourself safe

- Saved logins are in `~/.lmcap/` on your computer. Do not share that folder. Delete it when you no longer need it.
- Use a test account for private sites when you can.
- Give Figmify a Figma file made for it, not one with work you cannot lose.

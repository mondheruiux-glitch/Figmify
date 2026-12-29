# Choosing sizes and pages

Every option goes on `lmcap scan`. Quote patterns, so the shell does not read `*`.

| The user wants                                        | Option                                                                 |
| ----------------------------------------------------- | ---------------------------------------------------------------------- |
| One, two or three sizes                               | `--viewports desktop,tablet,mobile`, with only the ones they chose     |
| Their own size                                        | `--viewports 1280x800`, or `390x700:mobile` for a phone                |
| The blog home and one post, one product…              | nothing: one example of each kind is the default                       |
| More examples, or every page                          | `--samples 2`, `--samples all`                                         |
| One of some pages lmcap cannot tell are the same kind | `--one-of '/city-*'`, `--one-of '/{paris,london,rome}'` (repeatable)   |
| To leave a part out                                   | `--exclude '/blog' --exclude '/blog/**'` (repeatable)                  |
| Only one part of the site                             | `--include '/shop/**'`, and `--url` with that part's address (`/shop`) |

How lmcap finds pages of one kind: they share an address (`/blog/…`) and are built the same. Three are enough. Pages in the site's menu, and pages that share
an address but look different (`/app/inbox`, `/app/reports`) are all kept. Pages at the top (`/paris`, `/london`) are never
grouped by themselves: use `--one-of` when the user says they repeat.

`scan` answers with `repeated: [{group, captured, left}]`. Say it in one line, for example "Blog posts: 1 captured, 13 more
left out". If the user wanted those pages: `scan … --fresh` with `--samples` or another pattern, before capturing.

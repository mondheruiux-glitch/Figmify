# Troubleshooting

First ask Claude: "run lmcap status and tell me what failed". It names the screen and the code. You do not have to run commands
yourself; where a setting is named below, tell Claude the page and what is wrong.

## Installing and connecting

| What you see                                      | Likely cause                                         | Fix                                                                                      |
| ------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| "Node 24 or newer is needed"                      | An older Node, or none                               | Install it from [nodejs.org](https://nodejs.org), then open a new session                |
| The first run takes minutes                       | It installs packages and a browser (150 MB), once    | Wait. If it was stopped, run `/lmcap` again: it goes on                                  |
| "This session does not have Figma's capture tool" | Not signed in, or only the app's own Figma connector | Follow the sign-in step Claude shows ([INSTALL.md](INSTALL.md)), then open a new session |
| Figma refuses calls                               | The limit of your Figma plan                         | Run `/lmcap` again later: it goes on from there                                          |
| Pages behind a login are missing                  | lmcap captures what a visitor sees                   | Run the `login` command from the report once in a Terminal, then `/lmcap` again          |

## In the Figma file

| What you see                     | Likely cause                                                | Fix                                                                                                            |
| -------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| A page is missing, `LMC-CAP-007` | The page stayed blank                                       | Open it in a private window. If it is not blank there, set `readySelectors: { "/path": "[data-loaded]" }`      |
| Half-empty frame                 | Content renders long after load                             | The same `readySelectors` setting                                                                              |
| An empty video or player         | It did not start in the test browser                        | Add a poster on the site, or add the click that starts it as a state (the interaction manifest)                |
| Missing images low on the page   | Lazy loading past `maxPageHeight` or inner scroll container | Raise `maxPageHeight` in `routeOverrides["/path"]`; see [LIMITATIONS.md](LIMITATIONS.md) for scroll containers |
| Elements invisible               | Reveal animation without `forwards` fill                    | Set `routeOverrides["/path"].freeze = false`                                                                   |
| Cookie or chat box in the frame  | Unknown widget                                              | Add its selector to `hideSelectors`                                                                            |
| Upload fails `LMC-CAP-003`       | Page over 50 MB                                             | Lower `maxPageHeight`, or split the site with `--include`                                                      |
| Wrong layout at a size           | The site looks at the device, not the width                 | Set `responsive.dedupe: "off"` for the run                                                                     |
| Text turned into pixels          | A limit of Figma's converter                                | No lmcap setting changes this                                                                                  |

# Troubleshooting

| Symptom in Figma               | Likely cause                                                | Fix                                                                                                                  |
| ------------------------------ | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Blank or half-empty frame      | Content renders after load                                  | Set `readySelectors: { "/path": "[data-loaded]" }`                                                                   |
| Missing images low on the page | Lazy loading past `maxPageHeight` or inner scroll container | Raise `maxPageHeight` in `routeOverrides["/path"]`; see [LIMITATIONS.md](LIMITATIONS.md) for inner scroll containers |
| Elements invisible             | Reveal animation without `forwards` fill                    | Set `routeOverrides["/path"].freeze = false` and add a `wait` step via the interaction manifest                      |
| Cookie/chat overlay in frame   | Unknown widget                                              | Add its selector to `hideSelectors`                                                                                  |
| Upload fails `LMC-CAP-003`     | Page over 50 MB                                             | Lower `maxPageHeight`, keep DPR 1, or split routes with `include`                                                    |
| Wrong layout at a size         | JS layout keyed on UA, not width                            | Set `responsive.dedupe: "off"` for the run                                                                           |
| Logged-out pages               | Session expired                                             | Run `pnpm lmcap login --url <site>`, then run `/lmcap` again                                                         |
| Text turned into pixels        | Figma converter limitation                                  | Report with `send_feedback`; no `lmcap` setting changes this                                                         |

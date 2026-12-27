# Benchmarks

## Before 0.5.1 · one real run (17 pages, 126 planned screens, 3 sizes)

The scan took about 45 minutes. Capturing 44 screens took 82 minutes, 1.9 minutes each:

| Capture time                                          | Minutes  | Share |
| ----------------------------------------------------- | -------- | ----- |
| Reading and uploading screens that worked             | 31       | 38%   |
| Attempts thrown away (51 too large, 2 failed uploads) | 24       | 30%   |
| Page loading, waits, Figma's answers, relaying        | about 16 | 20%   |
| Shrinking images                                      | about 10 | 12%   |

- 89 to 214 of about 220 images on a page were not displayed, and the capture sent their full files with every screen.
- A page over the 20 MB limit was found out only when the upload started.
- 30 of 75 extra states were two header menus captured on 15 pages each.

No real run has measured 0.5.1 yet. Expected, not measured: 30 to 45 seconds a screen, close to no attempt lost to size,
and a scan under 15 minutes.

## 2026-12-18 · 30-screen local fixture run (`scripts/bench-fixture.ts`)

- **Environment:** macOS, Node `v26.12.1`, Chromium (Playwright `1.66.0`), fake Figma endpoint (`test/fixtures/fake-figma.ts`), 10 fixture routes × 3 viewports (`desktop`, `tablet`, `mobile`).
- **Results:**
  - `jobs`: 30 (`completed`: 30)
  - `navMs`: p50 = 11 ms, p95 = 84 ms
  - `readyMs`: p50 = 1029 ms, p95 = 3044 ms
  - `captureMs`: p50 = 59 ms, p95 = 68 ms
  - `figmaLatencyS` (fake endpoint): p50 = 1.21 s, p95 = 9.39 s
  - `wallMinutes`: 0.5 min (`60` screens/min)

## Overview §6 targets (local fixture check)

| Stage                       | Target p50 | Target p95 | Fixture p50 / p95 | Status              |
| --------------------------- | ---------- | ---------- | ----------------- | ------------------- |
| Navigate + ready per screen | 2.5 s      | 8 s        | 1.04 s / 3.13 s   | Met (fixture)       |
| Inject + upload per screen  | 1.5 s      | 5 s        | 0.06 s / 0.07 s   | Met (fake endpoint) |
| 30 screens end to end       | ≤ 8 min    | —          | 0.5 min           | Met (fixture)       |

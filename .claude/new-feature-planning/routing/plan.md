# Routing — BV-11 (Linear BV-5)

Status: **done** · 2026-12-15
Story: [stories.md → BV-11](../v2-redesign-and-replan/stories.md) · D24, D30, D37, D38 · wireframes: [page-wireframes](../page-wireframes/plan.md)

Goal: three pages «Бібліотека» (Library), «Композиція» (Composition), «Інструменти» (Instruments) behind the Angular router, a shared left rail with the nav icons (variant B), start on «Бібліотека». The real page designs come later (BV-13, BV-21, BV-34); here the pages host what exists today.

## Decisions

| # | Question | Answer | Status |
|---|---|---|---|
| G1 | Content of «Бібліотека» / «Інструменти» before BV-21 / BV-34 | Move what exists: the library list (now the «Бібліотека» dialog) becomes the Library page body; the «Калібрування» (Calibration) button + dialog moves to Instruments | approved |
| G2 | Nav rail in BV-5? | Yes: shell = left rail (3 icons) + `<router-outlet>`; composition groups come in BV-13 | approved |
| G3 | Path vs hash URLs | Path (`/library`, `/composition`, `/instruments`): main already falls back to `index.html` for extension-less paths (`serveApp`), `ng serve` does too | default |
| G4 | Lazy routes | No: local app, three small pages; plain `component:` routes. **Changed by K6** ([composition-page](../composition-page/plan.md)): «Інструменти» lazy | default → changed |
| G5 | Playback when leaving «Композиція» | Keeps playing; `PlayerSession` is root, nothing is unloaded (story: going back does not unload) | default |
| G7 | Initial bundle 555 kB > 500 kB budget (main: 453 kB; +102 kB is the router) | Raise the warning budget to 600 kB (`angular.json`): local app, size does not cost load time. **700 kB since BV-11** ([banduras](../banduras/plan.md)) | approved |
| G6 | Start URL in Electron | `loadURL(APP_ORIGIN + '/')`; `''` redirects to `library`; unknown paths → `library` | default |

## Design

```
App (shell)            app.ts / app.html: rail (nav icons, routerLink + routerLinkActive → aria-current) + <router-outlet>
  routes               app.routes.ts: '' → library · library · composition · instruments · ** → library
  pages/composition/   the current player screen (today's app.html / app.scss / imports), unchanged inside
  pages/library/       heading + the library list (LibraryPanel without the <dialog> and its toolbar button)
  pages/instruments/   heading + <app-calibration-panel>
```

- **Open from the library** → after `LibrarySession.open(id)` succeeds, navigate to `/composition`.
- **«Калібрувати за цим записом»** (recorder, on «Композиція») → navigate to `/instruments`; `CalibrationPanel` opens itself there from `RecordingRecognizer.panelOpen` (already how it works).
- Player toolbar (`player-controls`) loses `<app-library-panel>` and `<app-calibration-panel>`; the rest stays until BV-13.
- Errors of `RecordingRecognizer` during calibration must be visible on «Інструменти» (today they show in `player-controls`).
- `app.ts` header comment (the module map) stays in the shell and gains `pages/` + routes; each page gets a one-line header.
- Smoke (`electron/main.ts`): scan and audio drivers navigate first — click `a[href="/composition"]` / `a[href="/instruments"]` in the rail — then run as today. The basic smoke checks stay as they are.
- Icons: inline SVG paths from the wireframe (`page-wireframes/wireframes/wireframe.js`, `ICONS.lib / comp / inst`); colours only from `colors.scss`.

## Chunks

| # | Chunk | Agent | Status |
|---|---|---|---|
| 1 | Router, shell + rail, three pages, library list on its page, calibration on Instruments, navigation on open / calibrate; specs | angular-specialist (Sonnet) | ✅ reviewed: 323 tests green, build OK (budget raised, G7) |
| 2 | Electron: `loadURL` root, smoke drivers navigate before scan / audio; `electron:compile`, basic smoke run | electron-specialist (Sonnet) | ✅ reviewed: start URL `/`, smoke navigates by rail links, deep-link reload check; `tsc` green |
| 3 | ✅ You: UI check (start on «Бібліотека», open → «Композиція», back keeps the piece, reload on each page in Electron) | owner | ✅ |

## Done when (from the story)

- [x] Start — «Бібліотека» (D30, D37)
- [x] Opening a composition leads to «Композиція»; going back to the library does not unload the composition
- [x] Reloading the window on any page gives no 404 under `app://`
- [x] Tests, build, electron:compile green — tests ✅, electron tsc ✅, build ✅ (budget 600 kB, G7)

## Log

| Date | Event |
|---|---|
| 2026-12-15 | Plan; G1, G2 answered; G3–G6 defaults |
| 2026-12-15 | Chunks 1 and 2 started in parallel on `feat/bv-5-routing` |
| 2026-12-15 | Both chunks reviewed; tests / electron tsc green; build warns on budget (G7) |
| 2026-12-15 | G7: warning budget → 600 kB; build clean |
| 2026-12-15 | UI check passed; BV-11 done |

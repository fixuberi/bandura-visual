# The «Бібліотека» page — plan (BV-21, Linear BV-10)

Status: **done** (waiting for PR) · 2026-12-15 · branch `feat/bv-10-library-page` (from `feat/bv-9-library-scans`, PR #3)
Story: [stories.md → BV-21](../v2-redesign-and-replan/stories.md) · Wireframe: [library.html](../page-wireframes/wireframes/library.html) (D38, W6, W10, W12–W15) · Model: [library-scans/plan.md](../library-scans/plan.md)

## Decisions

| # | Question | Answer | Status |
|---|---|---|---|
| B1 | «Відкрити ▾» on the page | A menu with the existing actions: «Скан…», «Файл…» (MusicXML, MIDI), «Запис…» (WAV), «Демо». Once a file is picked (dialog not cancelled) → go to «Композиція», where loading / recognition progress shows. BV-12 later replaces it with its dialog | approved |
| B2 | Changing a scan's type | An item in the scan's «⋯»: «Зробити вправою» / «Зробити композицією» (L2) | approved |
| B3 | «Зараз відкрито» card | Yes, without time: title + «До «Композиції» →»; for the demo «демо (не зберігається)». The playing row is marked ▶ (`--bv-now`) | approved |
| B4 | «Показати файл» for recordings | New IPC channel `recordings:show-file(path)` → `shell.showItemInFolder`; main checks: string, absolute, exists, audio extension. Item hidden when the row has no `recording.path` | approved |
| B5 | «Розпізнати ще раз» | Not in this story (T1 in library-scans) — the item is not shown | default |
| B6 | Bandura name on recording rows («Моя бандура») | Not shown: no data until BV-30 | default |
| B7 | «Версії (N)» | Needs a count: `CompositionInfo.versionCount` filled by `shelf()` / `trash()` (one read of `versions` by `compositionId`) | default |
| B8 | Trash view | `trash()` as given: a trashed scan = a card with its compositions (titles only), «Відновити» / «Видалити назавжди» act on the whole scan; compositions trashed alone = rows | default |
| B9 | Dialogs and menus | Native `<dialog>` (modal) and the `popover` attribute — no CDK. One shared confirm dialog and one «⋯» menu component, reused later by «Інструменти» (BV-34) | default |
| B11 | Column counts | Count what the filter shows | default (chunk 2) — check at UI check |
| B12 | Filter in the trash view | Disabled (it does not apply there) | default (chunk 2) |
| B13 | Trash meta of a composition trashed alone | Its source: «MusicXML», «MIDI», «запис», «композиція зі скану» (new wording) | default (chunk 2) — check at UI check |
| B14 | «Зараз відкрито» without a library id | «· демо (не зберігається)» (also when the library is unavailable) | default (chunk 2) |
| B15 | «змінено» under a scan | Only when it differs from «розпізнано» at minute resolution | default (chunk 2) |
| B16 | Library errors | Shown on the page (`session.error`), as on «Інструменти» | default (chunk 2) |
| B10 | Colours | Only `--bv-*` tokens and `color-mix` of `--bv-ink` / `--bv-paper`, as the current panel does. A missing colour → ask, no new tokens | default |

## Design

**Page** (`pages/library/`) = header (h1 «Бібліотека», «Відкрити ▾», filter «усі / композиції / вправи», «Кошик (N)» toggle) → «Зараз відкрито» card → three columns `2fr 1fr 1fr`: «Скани (N)», «Файли (N)», «Записи (N)»; or the trash list instead of the columns.
- Filter (W6): covers scans only; «вправи» shows only scans of type exercise and hides «Файли» / «Записи»; «композиції» shows scans of type composition + files + recordings.
- Scan card: title, tag «композиція» / «вправа», «Переглянути скан», «⋯» (Перейменувати, Зробити вправою / композицією, — , У кошик*); meta «N сторінок · завантажено dd.mm.yyyy hh:mm»; its compositions as rows.
- Composition row (under a scan, in Файли, in Записи): title, meta, «Відкрити» (primary on the playing row), «Версії (N)», «⋯» (Перейменувати, [Показати файл], — , У кошик*).
  - meta under a scan: «розпізнано <createdAt>[ · змінено <updatedAt>]»; file: tag MusicXML / MIDI, «відкрито <createdAt> · N версій»; recording: tag = file extension upper-case, «m:ss · розпізнано <createdAt>».
- Rename: inline input in place (Enter saves, Esc cancels), as now; for scans too.
- `*` = confirm dialog (W10): scan → «Перенести скан у кошик?» / «Разом з усіма композиціями з нього. Можна відновити з «Кошика».»; composition → «Перенести композицію в кошик?» / «Разом з версіями. Можна відновити з «Кошика».»; delete forever → «Видалити назавжди?» / «Разом з усіма версіями. Відновити вже не вийде.».
- Versions dialog (W13): «Версії — <title>»; «Зберегти версію» (enabled only for the playing composition, as now) + table Дата / Причина / «Відновити»; status line after an action.
- Scan pages dialog (W14): «Скан — <title>»; −, «По ширині», +; pages = `pages(firstCompositionId)` as object URLs, revoked on close.
- Empty states: no entries → «Поки порожньо. Відкриті файли й скани зберігаються сюди самі.»; empty trash → «Кошик порожній.».

**App layer**
- `LibrarySession`: `shelf` / `trashed` signals from `shelf()` / `trash()` (replace `items` / `trash` from `list()`); scan ops `renameScan`, `setScanType`, `scanToTrash`, `restoreScan`, `purgeScan`; `showFile(id)`. Everything through `guard`.
- `src/app/library/`: `panel/` is replaced by folders named after what they show, e.g. `shelf/` (columns, scan card, row), `trash/`, `dialogs/` (versions, scan pages), `wording.ts`. Shared UI in `src/app/ui/` (`confirm/`, `menu/`).
- `core/library`: `list()` goes (only the old panel used it) — unless something else still calls it.

## Steps

- [x] Chunk 1 — core + IPC (code-writer, Sonnet) ✅
  - `CompositionInfo.versionCount` in `shelf()` / `trash()` (and `get` if cheap), specs
  - `recordings:show-file`: type in `desktop-api.ts`, preload, `ipcMain.handle` in `main.ts` with validation (reuse the audio extensions of `audio:open`)
- [x] Chunk 2 — page: session, groups, filter, trash, menus, confirm (angular-specialist, Opus) ✅
  - `LibrarySession` on `shelf()` / `trash()` + scan ops; `ui/confirm`, `ui/menu`; page header, «Зараз відкрито», columns, scan card, rows, rename, trash; old panel removed; `list()` removed if unused; specs
- [x] Chunk 3 — dialogs + «Відкрити ▾» (angular-specialist, Sonnet) ✅
  - versions dialog, scan pages dialog, «Відкрити ▾» (B1), «Показати файл» (B4); specs
- [x] Review: tests 375 ✅, build ✅ (595.1 kB of 600 — little headroom left), electron tsc ✅
- [x] Smoke (`BANDURA_SMOKE=1`, userData copy): ok, no problems
- [x] You: UI check (also B11–B16) ✅
- [x] Story BV-21 ✅, Linear BV-10 Done

## Log

| Date | Event |
|---|---|
| 2026-12-15 | B1–B4 answered; plan |
| 2026-12-15 | Chunk 1: `versionCount` in every read, `recordings:show-file` (validated in electron/audio-files.ts); 347 tests |
| 2026-12-15 | Chunk 2: page, `ui/confirm`, `ui/menu`, shelf / trash folders, old panel and `Library.list()` removed; B11–B16; 361 tests, bundle 581.5 kB |
| 2026-12-15 | Chunk 3: versions and scan pages dialogs, «Відкрити ▾» (`OpenActions`; `onPicked` callbacks in ScanImport / RecordingRecognizer → navigate once a file is picked), «Показати файл»; menu got `trigger` / `primary` / `align`; 375 tests, bundle 595.1 kB |
| 2026-12-15 | Smoke ok; UI check passed (B11–B16 kept) |

# Multiple banduras: model and active bandura — plan (BV-30, Linear BV-11)

Status: **done** · 2026-12-17 · branch `feat/bv-11-banduras` (PR #7, merged)
Story: [stories.md → BV-30](../v2-redesign-and-replan/stories.md) · decisions D14, D21, D25, D28, D32, D37, D39 in [plan.md](../v2-redesign-and-replan/plan.md) · critic: [critic-objections.md](critic-objections.md)

## What exists

- `core/instrument`: `InstrumentDef` = id, name, 21 `StringDef` (id `s1…s21`, order, group, name, `writtenMidi`, `hz`, `geometry`). One preset `MY_BANDURA` (id `my-bandura`; table Hz ≈ −3 semitones and 6–64 cents flat of ET). `createInstrument(def)` adds `mapPitch` / `mapFrequency`. Constant `myBandura`.
- No transposition field; it is implicit in `writtenMidi` vs `hz`.
- `myBandura` is wired into `PlayerSession.instrument` (plain field), the DSP worker (`transcription/dsp/run-job.ts`), the default of `transcribeRecording`. ~9 app consumers read `session.instrument`, 3 of them once at construction (bandura-view, chord-sheet, missing-notes).
- Synth: one voice per string at `strings[i].hz`; voice track Hz follows the nearest string (`voiceHz`).
- Calibration: `calibrateStrings` uses `s.hz` as reference (search window, ±100-cent check, stored `presetHz` / `cents`). Library `calibrations` (Dexie v2): append-only, newest = active, no `rev` / `deletedAt`. `RecordingRecognizer` keeps its own `active` / `history`, read once per app life.
- Start: `main.ts` reopens the last piece right after bootstrap.
- Manual string (`stringOverride`) = string id; the «поза строєм» panel lists overrides only when the pitch has no string.

## Design

**core/instrument** — a bandura as data, and how it becomes playable:
- `layout.ts`: the 21-string layout (D39): order → id `s${order}`, group, geometry. Taken from today's table; never stored.
- `InstrumentDef` (stored): `id`, `name`, `transposition` (integer semitones, N5), `strings`: 21 × { `order`, `name`, `writtenMidi`, `referenceHz` }. `checkInstrument(def)` throws (Ukrainian) unless 21 strings, orders 1…21, unique `writtenMidi`, integer transposition (#12).
- `referenceHz` = what the string should be: «Моя бандура» seed = its table; a new bandura = ET from written note + transposition, A4 = 440, computed at creation (N2, helper `equalTemperedHz`). No branch on the id (#7).
- `createInstrument(def, calibration?)` → `Instrument`: each string has `referenceHz` and `hz` (sounds) = the calibration's measured Hz for that string id when `calibration.instrumentId === def.id`, else `referenceHz` (D32, N9). String id = `s${order}` invariant (#8).
- Calibration and (later) the tuner / suggested note use `referenceHz`, never the sounding `hz` (#1). `transcribeRecording` needs an instrument (no default).
- `MY_BANDURA` becomes the seed def (transposition −3, D14 / D37); `myBandura` constant removed once the app no longer uses it.

**core/library** — Dexie v5:
- `instruments` (`'id'`; `deletedAt` not indexed, #11): def + `createdAt`, `updatedAt`, `rev`, `deletedAt`, `activeCalibrationId` (null = newest; setter comes with BV-34 «Зробити поточним», #9).
- `settings` (`'key'`: `value`, `rev`, `updatedAt`): `activeInstrumentId` (N1, #10).
- `calibrations` get `rev: 1`, `deletedAt: null` in the upgrade (#9).
- Seed «Моя бандура» (id `my-bandura`, existing calibrations stay linked) exactly once: `version(5).upgrade` for existing DBs + `on('populate')` for new ones; never "when empty" later, so the BV-33 "no banduras → wizard" state stays possible (#6).
- API: `instruments()`; `saveInstrument(def)` (validated, rev+1); `activeInstrument(): { def, calibration } | null` in one transaction — an invalid / deleted active id falls back to the oldest active bandura, then null (#3, #10); `setActiveInstrument(id)` (validated); `saveCalibration` rejects an unknown / deleted instrument (#9).

**app**
- `InstrumentSession` (root, `app/instrument/`): the one owner of the active bandura — `def`, `calibration`, `history`, `instrument` (computed with `equal`: same id + same `hz[]` + same `writtenMidi[]` + same names, #4a), `ready` (promise), `setActive(id)`, `saveCalibration(cal, sourceName)` (keyed by `cal.instrumentId`, then re-read, #2). Without a library (jsdom, browser fallback) = `createInstrument(MY_BANDURA)`.
- `main.ts`: `await InstrumentSession.ready` before `reopenLast()` (#3).
- `PlayerSession.instrument` = read-only signal; `setInstrument(i)` rebuilds through the `replaceScore` path: same Score object, keeps position, loop range, loop on, tempo, play state and undo history (N3, #4b). `InstrumentSession` calls it explicitly — no effect (#4c).
- Consumers read the signal (#5): bandura view, piano-roll (rows, labels), edit session, missing-notes (dropdown) — names follow the active bandura (N10). The chord sheet reads the fixed layout / `MY_BANDURA` names (N6).
- «поза строєм» panel: lists every bandura note with a manual string that differs from what the active bandura would pick (N11, #8).
- `RecordingRecognizer` drops its own `active` / `history` / `loaded` and reads `InstrumentSession` (#2). The worker job carries the `InstrumentDef` (plain data) + calibration; `createInstrument` runs in the worker (#13).
- Piece header: «… · грає на «<name>»» (N4).
- Specs: spy transport recording `load(timeline, instrument)` (#14); `InstrumentSession` on `fake-indexeddb`; switch while playing with loop + undo stack.

## Decisions

| # | Question | Answer | Status |
|---|---|---|---|
| N1 | Where the active bandura is kept | Library DB (`settings`); syncs later (BV-50/51) | approved |
| N2 | Hz of a bandura without calibration (not «Моя бандура») | ET from written note + transposition, A4 = 440, stored as `referenceHz` at creation. «Моя бандура» keeps its measured table. For wizard-made / recalibrated banduras `referenceHz` = ET + transposition + the take's offset (BV-14 W3 / W10). Since BV-16 (library v6) every bandura's `referenceHz` = ET + T + its own offset, «Моя бандура» too (T2 / T2b: its measured table is normalized, offset −16.4 c) | approved |
| N3 | Changing the active bandura while a piece plays | Recompute strings, «поза строєм», Hz; keep position and play state | approved |
| N4 | «грає на «…»» in the piece header | Show it now; UI check | approved |
| N5 | Transposition unit | Whole semitones; fine offset lives in `referenceHz` / calibration | approved |
| N6 | Chord sheet for other banduras | Fixed: same chords and names by string number | approved |
| N7 | Store shape | `instruments` + `settings` tables, Dexie v5; seed once (upgrade + populate) | default (critic #6, #10, #11) |
| N8 | Geometry / groups | Not stored; `layout.ts` by order (D39) | default |
| N9 | Calibration ↔ synth | Synth plays the active bandura's calibration Hz (D32); calibration measures against `referenceHz` | default (critic #1) |
| N10 | String names on drawing / roll / dropdown | The active bandura's names; update on a switch | approved |
| N11 | Manual string across banduras | Keeps playing; the panel lists every manual string that differs from the active bandura's own choice | approved |

## Critic objections → answers

| # | Objection | Answer |
|---|---|---|
| 1 | Calibration measured against the last calibration | `referenceHz` per string; calibration / tuner use it; spec: calibrate twice with a stored calibration → same `presetHz` / `cents` |
| 2 | Two sources of the active calibration | `InstrumentSession` owns def, calibration, history, `saveCalibration`; recognizer reads it |
| 3 | Piece reopened before the active bandura is known | One-transaction `activeInstrument()`; `main.ts` awaits `ready`; fallback `MY_BANDURA` without a library |
| 4 | Reload on every emit; `load()` loses loop / undo | `computed` with `equal`; explicit `PlayerSession.setInstrument` via `replaceScore` path; spec |
| 5 | ~9 consumers, 3 read once | All listed in chunk 3; N10 decides names; chord sheet on the fixed layout |
| 6 | Seed whenever empty blocks the wizard | Seed once (upgrade + populate), fixed id |
| 7 | Preset Hz special-cased by id | `referenceHz` stored per string; no id branch |
| 8 | `stringOverride` across banduras | Id `s${order}` invariant; N11 listing |
| 9 | Newest = active, no rev / deletedAt on calibrations | `activeCalibrationId` on the instrument row (setter in BV-34); calibrations get `rev` / `deletedAt`; save checks the instrument |
| 10 | No settings table / no fallback | `settings` table; validated set; fallback oldest → null |
| 11 | `deletedAt` indexed | `'id'` only |
| 12 | `saveInstrument` unvalidated | `checkInstrument` in core |
| 13 | Worker protocol | Job carries `InstrumentDef` + calibration |
| 14 | Tests can't see Hz | Spy transport; fake-indexeddb; v4 fixture → v5 |
| 15 | Unused scope | Core API kept; no app-side list signal until BV-34 |

## Steps

- [x] Answers N1–N6 ✅
- [x] Critic → 15 objections; N10, N11 answered; answers above ✅
- [x] Chunk 1 — core/instrument: `layout.ts`, `InstrumentDef` with `referenceHz` + transposition, `createInstrument(def, calibration?)`, `checkInstrument`, `equalTemperedHz`; calibration on `referenceHz`; `transcribeRecording` needs an instrument; specs (code-writer, Opus) ✅
- [x] Chunk 2 — core/library v5: `instruments`, `settings`, calibrations rev / deletedAt, seed once, API, checks; v4 fixture → v5 specs (code-writer, Opus) ✅
- [x] Chunk 3 — app: `InstrumentSession`, `main.ts` order, `PlayerSession.setInstrument`, consumers (N10), chord sheet fixed, N11 panel, recognizer + worker, piece header (N4); specs (angular-specialist, Opus) ✅
- [x] Chunk 4 — docs (module headers, `app.ts` map, CLAUDE.md: schema 5, instrument flow); budget 700 kB (routing G7); review: 448 tests ✅ (1 unidentified failure in the first cold run, 8 reruns green), build 603.28 kB ✅, electron tsc ✅, smoke ✅: `_IDB` write/read, a copy of the real profile through `--dev` (localhost:4300 origin, v4 → v5: 2 scans / 2 compositions / 7 versions read, «Моя бандура» row seeded) ✅
- [x] You: UI check (N4, N10, N11, calibration panel wording) ✅
- [x] Story BV-30 ✅, Linear BV-11 Done

## Log

| Date | Event |
|---|---|
| 2026-12-16 | Plan drafted; N1–N6 open, N7–N9 defaults |
| 2026-12-16 | N1–N6 answered |
| 2026-12-16 | Critic: 1 blocker (#1), 8 major, 6 minor; N10, N11 answered; design revised; 4 chunks |
| 2026-12-16 | Chunk 1: `layout.ts`, `check.ts`, `InstrumentDef` {transposition, strings: order/name/writtenMidi/referenceHz}, `createInstrument(def, Tuning?)` (checks the def), `equalTemperedHz`; calibration on `referenceHz`; `transcribeRecording` needs an instrument; 420 tests. Kept names: `MAX_CENTS_FROM_PRESET`, stored `presetHz` (= referenceHz at calibration time), UI text «від пресета» |
| 2026-12-16 | Chunk 2: Dexie v5 (`instruments`, `settings`), seed in upgrade + populate only, calibrations rev / deletedAt; `instruments()`, `saveInstrument`, `activeInstrument()`, `setActiveInstrument`; `saveCalibration` rejects unknown instruments and clears a pinned `activeCalibrationId` (a new calibration becomes active); no settings row → oldest bandura; 433 tests; bundle 601.17 kB (over the 600 kB warning — K6: ask) |
| 2026-12-16 | Chunk 3: `InstrumentSession` (one owner; `ready` awaited in main.ts), `PlayerSession.setInstrument` via replaceScore, consumers on the signal (N10), chord sheet on `MY_BANDURA` (N6), N11 listing, worker jobs carry `InstrumentDef`, N4 «грає на «…»»; `myBandura` export removed; calibration panel sentence changed (synth now plays calibration Hz); 448 tests; 603.28 kB |
| 2026-12-16 | Bundle: warning budget 700 kB (user, instead of more lazy routes) |
| 2026-12-16 | Chunk 4: docs, checks, smoke on a real-profile copy (v4 → v5 ok) |
| 2026-12-17 | UI check passed; story BV-30 ✅, Linear BV-11 Done |

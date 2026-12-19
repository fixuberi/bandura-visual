# Backlog v2 — stories for Linear

Source of truth for scope and statuses. Decisions and questions are in [plan.md](plan.md).

## How to enter into Linear

| Here | In Linear |
|---|---|
| Epic `E*` | Milestone of project «Bandura Visual» (name = epic name) |
| Story `BV-*` | Issue in project «Bandura Visual» (P-BV-2); title = the text after `(Linear BV-N)`; keep the story ID in the description as `ref: BV-*`. Linear numbers its own IDs, so story BV-NN ≠ Linear BV-N |
| "What" + "Done when" | Description (checklist as is) |
| Priority | Priority: Urgent / High / Medium / Low |
| Estimate | Estimate, points 1 · 2 · 3 · 5 · 8 |
| Assignee | Label: `agent:opus`, `agent:sonnet` or `owner:me` (you do it) |
| Depends on | Relation "blocked by" |
| Status ⬜ / 🔄 / ✅ / ⏸ / ❌ | Backlog / In Progress / Done / Blocked (waiting for input) / Canceled |

Every story has the same format: heading `### BV-NN (Linear BV-N) Title`, a fields line, "What", "Done when". You do the UI check — it is the last checklist item in UI stories.

---

## E0 Checks of existing work

### BV-00 (Linear BV-1) Check existing features before refactoring
- **Status:** ✅ · **Priority:** High · **Estimate:** 2 · **Assignee:** owner:me · **Depends on:** —
- **What:** go through the UI checks that are not done yet, so the refactoring has a baseline.
- **Done when:**
  - [x] MV.3 — scan "Pro Supruna": voice visible and audible, can be turned off, volume adjustable
  - [x] M3a′ — edits on the scan: shift, string, duration, grace note, undo, autosave after a restart (hands not checked, D22)
  - [x] M3b′ — the «Скан» (Scan) panel: boxes on the heads, click strip ↔ scan, «За грою» (Follow playback), «Зсунути далі» (Shift later), «Вирівняти з іншим станом» (Align with other staff), undo; by ear the staves are together
  - [x] MR.3′ — «Калібрування» (Calibration) → `strings-1-21.wav` → «Зберегти» (Save); «Відкрити запис…» (Open recording…) → `chords.wav` → notes, play; after a restart the recording is in the library

## E1 Refactoring: remove hands (D22)

Other refactoring stories are added by the refactoring-sessions workflow.

### BV-01 (Linear BV-2) Remove hands from the core
- **Status:** ✅ · **Priority:** High · **Estimate:** 2 · **Assignee:** agent:sonnet · **Depends on:** BV-00
- **What:** remove `Note.hand` and everything that reads or writes it: `src/core/`, plus the app code that stops compiling without it (highlight and piano-roll models, `hand-l` / `hand-r` classes in `paint-strings`, `setHand`, keys L / R / 0). Plan: [remove-hands/plan.md](../remove-hands/plan.md).
- **Done when:**
  - [x] The Score model has no hand
  - [x] MusicXML import does not parse «пр.р.» / «л.р.» (r.h. / l.h.) and the "[" brackets; export does not write hands
  - [x] `applyEdit` without a hand edit; timeline without a hand; no hand data in the app (keys L / R / 0 gone)
  - [x] Old library records with a `hand` field open without errors
  - [x] Tests, `ng build`, `electron:compile` green

### BV-02 (Linear BV-3) Remove hands from the UI
- **Status:** ✅ · **Priority:** High · **Estimate:** 1 · **Assignee:** agent:sonnet · **Depends on:** BV-01
- **What:** what is left after BV-01 is the look: legend items in `app.html`, `.hand-l` / `.hand-r` in `bandura-view.scss`, `handLeft` / `handRight` in `roll-colors.ts`, `--bv-hand-*` tokens.
- **Done when:**
  - [x] Highlighting — only «зараз» (now) / «наступна» (next) / «поза строєм» (out of tuning) / «цикл» (loop)
  - [x] No `hand` tokens in `colors.scss` or in the code
  - [x] You: UI check

## E2 Pages and redesign (D24, D29, D30)

### BV-10 (Linear BV-4) Page wireframes
- **Status:** ✅ · **Priority:** High · **Estimate:** 2 · **Assignee:** agent:opus + owner:me · **Depends on:** —
- **What:** HTML wireframes ([page-wireframes/plan.md](../page-wireframes/plan.md)): «Композиція» (Composition) — 2 variants; «Бібліотека» (Library) and «Інструменти» (Instruments) — one each. Colors — only from `colors.scss`.
- **Done when:**
  - [x] «Композиція»: vertical panel on the left (buttons, seek, ▶ / ⏸), groups per D29, the bandura at full height, the «Акорди» (Chords) cheat sheet next to the drawing, «Звук» (Sound) next to the horizontal piano-roll
  - [x] «Бібліотека»: groups «Скани» (Scans) with compositions, «Файли» (Files), «Записи» (Recordings); filter «композиції / вправи» (compositions / exercises); versions under the composition
  - [x] «Інструменти»: list of banduras, strings, calibration history, tuner
  - [x] You: chose a variant, edits made (variant B, D38)

### BV-11 (Linear BV-5) Routing: «Бібліотека», «Композиція», «Інструменти»
- **Status:** ✅ · **Priority:** High · **Estimate:** 2 · **Assignee:** agent:sonnet · **Depends on:** BV-10
- **What:** Angular router (there is none now) and navigation between the three pages; works under `app://` and on the dev server. Plan: [routing/plan.md](../routing/plan.md).
- **Done when:**
  - [x] Start — «Бібліотека» (D30, D37)
  - [x] Opening a composition leads to «Композиція»; going back to the library does not unload the composition
  - [x] Reloading the window on any page gives no 404 under `app://`
  - [x] Tests, build, electron:compile green

### BV-12 (Linear BV-6) The «Відкрити» dialog
- **Status:** ✅ · **Priority:** High · **Estimate:** 3 · **Assignee:** agent:sonnet · **Depends on:** BV-11, BV-20 · **Plan:** [open-dialog/plan.md](../open-dialog/plan.md)
- **What:** one dialog instead of separate buttons: scan / file (MusicXML, MIDI) / recording (WAV) / from the library. («Відкрити» = Open)
- **Done when:**
  - [x] For a scan the dialog asks «Композиція чи вправа» (Composition or exercise) (D27), the type is stored on the scan
  - [x] "From the library" opens what is already recognized without re-recognition
  - [x] Scan recognition progress and «Скасувати» (Cancel) — in the dialog
  - [x] You: UI check

### BV-13 (Linear BV-7) Redesign of the «Композиція» page
- **Status:** ✅ · **Priority:** High · **Estimate:** 5 · **Assignee:** agent:opus · **Depends on:** BV-10, BV-11, BV-02
- **What:** layout per the chosen wireframe: [composition-b.html](../page-wireframes/wireframes/composition-b.html) (D38). Dashed annotation blocks in the wireframes are notes, not UI — do not build them.
- **Done when:**
  - [x] Vertical panel on the left: «Відкрити ▾» (Open ▾), «Відтворення» (Playback) (▶ / ⏸, vertical seek, loop), «Вигляд ▾» (View ▾) (string labels, the «Скан» panel), «Редагування» (Editing), «Запис» (Recording) (microphone, ●, «Розпізнати» (Recognize))
  - [x] The bandura takes the whole available height
  - [x] The «Акорди» cheat sheet — in free space next to the drawing
  - [x] «Звук» — one row above the piano-roll, the roll keeps the full width (D38): tempo, metronome, «Голос» (Voice) + volume, sound latency — all on that row, no ▾
  - [x] Piano-roll horizontal, under the bandura
  - [x] You: UI check

### BV-14 (Linear BV-8) Piano-roll: note name on hover
- **Status:** ⬜ · **Priority:** Medium · **Estimate:** 1 · **Assignee:** agent:sonnet · **Depends on:** —
- **What:** hovering the mouse over a note rectangle highlights the name of its row in the left column.
- **Done when:**
  - [ ] The highlight disappears when the mouse leaves the note; works in the «Редагувати» (Edit) mode too
  - [ ] You: UI check

## E3 Library (D31)

### BV-20 (Linear BV-9) Model: scans, type, groups
- **Status:** ✅ · **Priority:** High · **Estimate:** 3 · **Assignee:** agent:opus · **Depends on:** BV-01
- **What:** a "Scan" entity (pages, title, type "composition / exercise", date) → compositions under it; files and recordings — separate groups. Dexie schema 3 with migration. Architecture: [library-scans/architecture.md](../library-scans/architecture.md).
- **Done when:**
  - [x] Existing records with scan pages migrate into a "Scan" + composition, nothing is lost
  - [x] Re-recognizing the same scan — a new composition under the same "Scan"
  - [x] Type "exercise" — only a filter; in the player an exercise behaves as a composition
  - [x] Migration tests on fake-indexeddb

### BV-21 (Linear BV-10) The «Бібліотека» page
- **Status:** ✅ · **Priority:** High · **Estimate:** 5 · **Assignee:** agent:opus · **Depends on:** BV-10, BV-11, BV-20 · **Plan:** [library-page/plan.md](../library-page/plan.md)
- **What:** a separate page instead of the «Бібліотека» dialog, per [library.html](../page-wireframes/wireframes/library.html) (D38). Dashed annotation blocks in the wireframes are notes, not UI — do not build them.
- **Done when:**
  - [x] Groups «Скани» (with compositions under each), «Файли», «Записи»; filter «усі / композиції / вправи» (all / compositions / exercises)
  - [x] Open, rename, to trash, restore, delete forever; on a row only «Відкрити» and «Версії (N)» are visible, the rest is in a «⋯» menu; «У кошик» and «Видалити назавжди» ask in a confirm dialog (D38)
  - [x] A scan card has no thumbnail; «Переглянути скан» (View scan) opens its pages in a dialog (D38)
  - [x] Versions: the row's «Версії (N)» button opens a dialog with «Зберегти версію» (Save version) and the list with «Відновити» (Restore) (D38)
  - [x] The old «Бібліотека» dialog is removed
  - [x] You: UI check

## E4 Instruments (D25, D28, D32)

### BV-30 (Linear BV-11) Multiple banduras: model and active bandura
- **Status:** ✅ · **Priority:** High · **Estimate:** 5 · **Assignee:** agent:opus · **Depends on:** BV-01 · **Plan:** [banduras/plan.md](../banduras/plan.md)
- **What:** instruments in the library (name, tuning transposition, strings: note + measured Hz), one active; calibration — per instrument.
- **Done when:**
  - [x] The «моя бандура» (my bandura) preset — the first instrument, transposition ≈ −3 semitones (D14, D37)
  - [x] The «Акорди» cheat sheet is the same for all banduras (D37)
  - [x] A composition always plays on the active bandura (D32): changing the active one recomputes note → string and «поза строєм»
  - [x] Synth plays the measured Hz of the latest calibration (D32, replaces part of D21); without calibration — the preset Hz
  - [x] Recording recognition uses the active bandura's calibration
  - [x] Tests
  - [x] You: UI check

### BV-31 (Linear BV-12) Bandura drawing for N strings
- **Status:** ❌ canceled (D39: always 21 strings, the current drawing stays) · **Priority:** High · **Estimate:** 5 · **Assignee:** agent:opus · **Depends on:** BV-30
- **What:** a parametric SVG in the blueprint style for any number of strings (D32); string geometry is generated, not set by hand.
- **Done when:**
  - [ ] 21 strings look as they do now
  - [ ] Other counts in the range from R5 — no overlaps, labels readable
  - [ ] String highlighting and click work
  - [ ] You: UI check

### BV-32 (Linear BV-13) Calibration: suggested note per string
- **Status:** 🔄 (waiting for UI check) · **Priority:** High · **Estimate:** 2 · **Assignee:** agent:sonnet · **Depends on:** BV-30 · **Plan:** [calibration-suggested-note/plan.md](../calibration-suggested-note/plan.md)
- **What:** a string's note is suggested from the measured pitch; 21 strings as now (D39).
- **Done when:**
  - [x] For each pluck — the nearest note (in the bandura's tuning — with the instrument's transposition, D37)
  - [x] Tests on `strings-1-21.wav` give the same Hz as now

### BV-33 (Linear BV-14) Bandura setup wizard
- **Status:** ✅ · **Priority:** High · **Estimate:** 5 · **Assignee:** agent:opus · **Depends on:** BV-11, BV-30, BV-32 · **Plan:** [bandura-wizard/plan.md](../bandura-wizard/plan.md)
- **What:** name → pluck of each of the 21 strings (D39) → suggested note (can be entered manually) → table → save the instrument + calibration.
- **Changed vs this text (plan decisions W4, W9):** the wizard replaces the one-take «Калібрування» (Calibration) dialog (and `InstrumentSession.add()`); «Калібрувати» / «Перекалібрувати» on a bandura and the recorder's «Калібрувати за цим записом» open the wizard too. A 1 → 21 take still works as «Заповнити з запису» (Fill from a recording). A wizard-made bandura gets `referenceHz` = ET + transposition + the take's offset (W3).
- **Done when:**
  - [x] Launched from "«Інструменти» → «Додати бандуру» (Add bandura)" and when there are no instruments (D37)
  - [x] One string can be re-recorded without starting over
  - [x] You: UI check

### BV-34 (Linear BV-15) The «Інструменти» page
- **Status:** ✅ · **Priority:** High · **Estimate:** 3 · **Assignee:** agent:sonnet · **Depends on:** BV-10, BV-11, BV-30 · **Plan:** [instruments-page/plan.md](../instruments-page/plan.md)
- **What:** the list of banduras and the calibration history; the «Калібрування» dialog moves here (since BV-14 the wizard does the calibrating). Per [instruments.html](../page-wireframes/wireframes/instruments.html) (D38). Dashed annotation blocks in the wireframes are notes, not UI — do not build them.
- **Done when:**
  - [x] Banduras as horizontal tabs; make active, rename, delete, recalibrate in the tab's «⋯» menu; delete asks in a confirm dialog (D38)
  - [x] Strings of the active one: note, Hz, deviation in cents
  - [x] Calibration history: date, notes, Hz; «Зробити поточним» (Make current) for an earlier one
  - [x] You: UI check

### BV-35 (Linear BV-16) Tuner
- **Status:** 🔄 (code done, waiting for UI check) · **Priority:** High · **Estimate:** 3 · **Assignee:** agent:opus · **Depends on:** BV-34 · **Plan:** [tuner/plan.md](../tuner/plan.md)
- **What:** on the «Інструменти» page: microphone → current pitch live, deviation in cents from the string's note in the bandura's tuning (the instrument's transposition, D37).
- **Changed vs this text (plan decisions T2 / T2b):** the target is not the bare equal-tempered note but ET + transposition + the bandura's own offset; for that, library v6 normalizes the stored `referenceHz` of every bandura, «Моя бандура» included (offset −16.4 c), so the strings table and the tuner agree.
- **Done when:**
  - [x] The string is chosen manually or automatically (nearest)
  - [x] Response ≤ 100 ms, a stable reading on a decaying string — algorithmic: first reading on the right string ≤ 75 ms after the pluck (median 48 ms) at 48 kHz, 80 ms at 44.1 kHz; no jitter on decay (T8, T9); perceived latency is your check
  - [x] Tests on the recordings from `inputs/recordings/`
  - [ ] You: check with a bandura

## E5 Kobzar recording: bandura + voice (F11, D33)

### BV-40 (Linear BV-17) Kobzar recording samples
- **Status:** ⏸ · **Priority:** Medium · **Estimate:** 1 · **Assignee:** owner:me · **Depends on:** —
- **What:** 2–3 recordings with both bandura and voice sounding → `inputs/recordings/`.
- **Done when:**
  - [ ] The recordings are in the repository, for one there is a list of strings, at least for a fragment

### BV-41 (Linear BV-18) Spike S4: bandura from a recording with voice
- **Status:** ⏸ · **Priority:** Medium · **Estimate:** 5 · **Assignee:** agent:opus · **Depends on:** BV-40
- **What:** separate and discard the voice, recognize the bandura with the MR.3 method; compare with a recording without voice.
- **Done when:**
  - [ ] Report: accuracy, speed, whether it works locally without a network
  - [ ] Decision: take into the app or not

### BV-42 (Linear BV-19) Kobzar recording → bandura notes
- **Status:** ⏸ · **Priority:** Medium · **Estimate:** 5 · **Assignee:** agent:opus · **Depends on:** BV-41, BV-12
- **What:** in the «Відкрити» dialog → «Запис з голосом» (Recording with voice) → bandura notes in free time (D37); the voice is discarded.
- **Done when:**
  - [ ] A composition in the library with a link to the file
  - [ ] You: UI check

## E6 Cloud and backups (D15)

### BV-50 (Linear BV-20) Supabase: schema and nightly dump (M2a)
- **Status:** ⬜ · **Priority:** Medium · **Estimate:** 3 · **Assignee:** agent:sonnet + owner:me (account) · **Depends on:** BV-20, BV-30
- **What:** tables for compositions, versions, scans, instruments, calibrations; RLS; RPC `save_score`; a GitHub Action with a nightly pg_dump.
- **Done when:**
  - [ ] The schema matches the local one (schema 3)
  - [ ] The nightly dump arrives

### BV-51 (Linear BV-21) Sync (M2b)
- **Status:** ⬜ · **Priority:** Medium · **Estimate:** 8 · **Assignee:** agent:opus · **Depends on:** BV-50
- **What:** outbox, `rev`, conflicts, `deletedAt` on top of the local library.
- **Done when:**
  - [ ] Works offline, syncs when the network appears
  - [ ] A conflict loses no version

### BV-52 (Linear BV-22) Restore test (M2c)
- **Status:** ⬜ · **Priority:** Medium · **Estimate:** 2 · **Assignee:** agent:sonnet + owner:me · **Depends on:** BV-51
- **Done when:**
  - [ ] Restoring from a dump and from a version is done and documented

## E7 Packaging

### BV-60 (Linear BV-23) Installer with Audiveris (M5)
- **Status:** ⬜ · **Priority:** Medium · **Estimate:** 5 · **Assignee:** agent:sonnet · **Depends on:** —
- **What:** `engines/audiveris/runtime` → extraResources (the resolver in main already looks there), own Java; works offline.
- **Done when:**
  - [ ] Clean machine: install → scan recognition without internet
  - [ ] You: installation check

## E8 Low priority

### BV-70 (Linear BV-24) Comparing a recording with the synth (MR.4 + MR.5)
- **Status:** ⬜ · **Priority:** Low · **Estimate:** 5 · **Assignee:** agent:opus · **Depends on:** BV-13
- **What:** a recording track in Transport (recording / synth / both; at tempo ≠ 100% — synth only, D12), a spectrogram strip under the piano-roll.
- **Done when:**
  - [ ] You: check in the Electron window

### BV-71 (Linear BV-25) Scan preparation (M4)
- **Status:** ⬜ · **Priority:** Low · **Estimate:** 5 · **Assignee:** agent:sonnet · **Depends on:** BV-12
- **What:** a separate page or window: cropping with 4 corners, page order, resolution check, thumbnails of systems with roles, tempo on import.
- **Done when:**
  - [ ] You: UI check

### BV-72 (Linear BV-26) Practice mode (F13)
- **Status:** ⬜ · **Priority:** Low · **Estimate:** 8 · **Assignee:** agent:opus · **Depends on:** BV-35
- **What:** the microphone listens to the playing, wait-mode, accuracy scoring. Needs a separate plan before starting.
- **Done when:**
  - [ ] The feature plan is approved

# Final plan — Bandura Visual MVP

Status: **approved, in progress** · 2026-11-09
Replanned 2026-12-12: [plan v2](../v2-redesign-and-replan/plan.md#decisions) (redesign, instruments, new priorities; D22–D36). Unfinished work from here moved to the stories in [stories.md](../v2-redesign-and-replan/stories.md); statuses are tracked there.
Documents: [prd.md](prd.md) · [architecture.md](architecture.md) · [critic-objections.md](critic-objections.md) · [objections-plan.md](objections-plan.md)

Marks: ⬜ not started · 🔄 in progress · ✅ done · `← next` — next step.
Execution: each block is a separate fresh agent (model stated). You verify the UI.

## Steps

### M−1. Reference "Pro Supruna"
- ✅ M−1.1 You: book scans, the whole piece — 7 pages (pp. 333–339), ≈900 dpi, 1-bit → `inputs/scans/pro-supruna/`
- ✅ M−1.2 Draft MusicXML of the bandura part, pp. 1–3 → [`inputs/reference/pro-supruna-bandura.draft.musicxml`](inputs/reference/pro-supruna-bandura.draft.musicxml) (12 systems, 565 notes) + [doubtful spots](inputs/reference/draft-notes.md) — Claude (Opus)
- ⏸ M−1.3 (not in tasks, D34) You: corrections in MuseScore (per `draft-notes.md`) → `inputs/reference/pro-supruna-bandura.musicxml`
- ⏸ M−1.4 (not in tasks, D34) Check the preset's octaves: how many reference notes have no string — Claude

### M0. Spike S1: choosing the OMR engine (Opus)
- ✅ M0.0 Does OMR run in the browser (public example, no accuracy measurement; [report](../../../spikes/omr-browser/REPORT.md)). Results:
  - oemer — full pipeline in Chrome (Pyodide + onnxruntime-web): WebGPU **108 s/page** ✅; without GPU (WASM) 311–494 s ❌; first load ≈150 MB gzip; needs an ONNX patch and opencv < 5
  - homr — natively 8.9 s/page, in the browser only the models so far (13 s); supports grace notes, triplets, voices; license AGPL-3.0, part of the training data CC BY-NC (D6)
  - Audiveris 5.11 needs Java 25 (11 installed); the installer ships its own Java
  - Spike code: `spikes/omr-browser/`
- ~~M0.0b Port homr to Pyodide~~ — cancelled: desktop chosen, engines run natively
- ✅ M0.1 Script for comparison with the reference: pitch + onset order within a system (LCS over chords), coverage of each staff; 11 tests — [`spikes/omr-compare/compare.py`](../../../spikes/omr-compare/compare.py)
- ✅ M0.2 Natively on 7 pages, voice masked ([report](../../../spikes/omr-compare/REPORT.md)). Time/page: homr 4–7 s, Audiveris 9–11 s, oemer 152–178 s — all ≤ 3 min. Preliminary (uncleaned draft, pp. 1–3): **Audiveris 79.6%** strict / 97% per staff; homr 72.4%, but loses ¾ of the bass notes; oemer 50% (splits the grand staff). Final — after M−1.3
- ~~M0.3~~ — not doing: we stay with Audiveris (D23, plan v2). Was: Final accuracy on the proofread reference + engine choice (gate Q-C′); candidate — Audiveris — waits for M−1.3. Count both the raw output and the output after staff alignment (M3b: on the draft 80.7% → 92.7%)

### M1. Core (does not wait for M−1: tests on synthetic MusicXML; the reference test is added in M−1.4)
- ✅ M1a Angular skeleton + `core/instrument` + the «моя бандура» (my bandura) preset, `core/score` (model, MusicXML/MIDI import, ties, repeats, hands from `<words>` (the "[" brackets — from OMR, M1.5), systems), `core/timeline` (grace notes, deduplication, missing) + tests on synthetic notes — Opus
- ✅ M1b `core/playback`: Transport, AudioWorklet (scheduling + Karplus-Strong on real Hz), tempo, loop, metronome, calibration — Opus
- ✅ M1c Angular screen, `BanduraView` (SVG per the blueprint, 21 strings), highlighting outside Angular, `PianoRoll` (view, loop by selection), warnings about missing notes — Opus (drawing per the blueprint)
- ✅ M1e Electron shell: main + sandboxed preload (`window.banduraDesktop`), build served via `app://bandura/` (not file://), strict CSP (`script-src 'self' blob:`), `npm run electron:dev` / `electron:start` / `electron:dist` → NSIS installer ≈116 MB (no signing, no icon); Electron 45.0.0 — Sonnet
- ✅ M1d You: UI, sound and sync check in the browser + colors (`src/styles/colors.scss`); demo → 4 chords + a «Акорди» (Chords) cheat sheet next to the bandura
- ✅ M1d′ You: check in the Electron window (`npm run electron:dev`, dev port 4300)

### MR. Recording my playing → notes (F15, MVP, before OMR; after M1e)
- ✅ MR.2 `core/recording` + the «Запис» (Recording) row: microphone choice, raw signal (no noise suppression/AGC), native sample rate, level + "overload", WAV 24-bit mono → `Документи/Bandura Visual/Записи/` (no overwriting), «Показати теку» (Show folder); audio-only permission for the app — Sonnet
- ✅ MR.0 You: test recordings with the app (MR.2) → [`inputs/recordings/`](inputs/recordings/): `strings-1-21.wav` (≈72 s), `chords.wav` (≈56 s), `free-play.wav` (≈77 s); WAV 24-bit mono
- ✅ MR.1 Spike S3 ([report](../../../spikes/recording-transcribe/REPORT.md)): "Chords", 65 notes — string templates from calibration + NNLS **81.5%** (string + onset ±50 ms; 92% without order within a chord), but 56 extra; Basic Pitch 34% (with lower thresholds 72% / 166 extra, barely sees bass strings 1–5). Gate barely passed; B — renderer, pure TS, ≈ 1 s/min. Calibration: all 21 strings within ±40 cents of the preset (median −11; strings 2, 21, 20: −39, −38, −27) — Opus
- ✅ MR.3 Recording → notes (D11, D21): `core/recognition/recording` — a port of spike S3's method B in pure TS (STFT 4096/256, NNLS by coordinate descent, spectral flux as in librosa, `find_peaks` as in scipy); `calibrateStrings` (21 plucks → Hz + spectrum on an Hz grid, "increasing" and ±100 cent checks) and `transcribeRecording` → Score (`source: recording`, tempo 60, one system, a note lasts until the next pluck of the string, ≤ 2 s). The port gives **the same notes as the spike**: "Chords" 119/119, strings 1–21 62/62, "free play" 336/336; Hz — < 0.1 cent from `calibration.json`. **"Chords" strict 81.5%** (53/65), cluster 92.3%, 56 extra; strings 1–21: 21/21 + 41 extra. Speed ≈ 1.4 s per minute of audio (Node; in Electron 1.3 s for 56 s) — in a Web Worker with progress. App: «Калібрування» (Calibration) (last recording or file → Hz / cents table → «Зберегти» (Save); history in the library, the newest applies), «Відкрити запис…» (Open recording…) and «Розпізнати» (Recognize) after recording → player + library with a link to the file (name, path, rate, duration; audio is not stored); without calibration — a hint. Dexie schema 2 (`calibrations`). 320 tests, build and electron:compile ok; smoke in Electron (prod `app://` and dev server): calibration 21/21 without errors ≈ 1.4 s, "Chords" → 119 notes ≈ 1.4 s, recording in the library with a path. The user verifies the UI — Opus
- ⬜ MR.3′ You: «Калібрування» → record strings 1 → 21 (or open `strings-1-21.wav`) → table, «Зберегти»; «Відкрити запис…» → `chords.wav` → notes on the bandura and piano-roll, play; new recording → «Розпізнати»; library → the recording opens after a restart
- ⬜ MR.4 (lowered, plan v2) Comparison: recording track in Transport (audio — from the file at the composition's `recording.path`, MR.3) (recording / synth / both; at tempo ≠ 100% — synth only), spectrogram strip under the piano-roll with string lines — Opus
- ⬜ MR.5 You: recording → play → comparison in the Electron window

### M1.5. End-to-end OMR → playback slice (Sonnet)
- ✅ M1.5 Audiveris as a child process of main → `recognizeScan` (preload) → import → playback, without an editor and without voice masking (D13). `electron/recognition/` + `core/recognition/scoreFromScan` + the «Відкрити скан…» (Open scan…) button; smoke on the 7 Supruna pages: 25 systems, 1083 notes, 11 without a string, ≈ 13 s/page. UI not yet verified by the user

### MV. Voice track (F16, Q14; right after M1.5)
- ✅ MV.1 Core and sound: scan → parts "Bandura" (2 lower staves) + «Голос» (Voice) (the staff above them, with text; role by position), `Timeline.melody`, flute in AudioWorklet (tone + breath noise + vibrato, 6 voices), `Transport.setVoiceEnabled` / `state().voice`; pp. 1–3: 49 + 52 + 53 voice notes; pitch — in the bandura's tuning (see the log); 171 tests — Opus
- ✅ MV.2 UI: voice strip (56 px) between the ruler and the rows in the same canvas — shared time window, cursor, loop; its own pitch axis; the «Голос» checkbox; token `--bv-voice`; 176 tests — Sonnet
- ✅ MV.2b Separate voice volume: the «Гучність голосу» (Voice volume) slider next to «Голос» (0–150%, step 5, default 100%; inactive when voice is off), `Transport.setVoiceVolume` + `voiceVolume` in the state; flute gain in the worklet with ~10 ms smoothing; tests without clipping at 150%, the master stage untouched — Sonnet
- ⬜ MV.3 You: scan "Pro Supruna" → voice visible and audible, can be turned off, volume adjustable

### M2. Library (saving)
- ⬜ M2a Supabase: schema, RLS, RPC `save_score`, `score_versions`; GitHub Action with a nightly dump — Sonnet
- ✅ M2b-L Local library without cloud (D15, D17): `core/score` `scoreToJson`/`scoreFromJson` (schemaVersion 1, fractions "n/d"); `core/library` on Dexie — `compositions` (rev, deletedAt, contentHash), `versions` (append-only), `scanPages` (PNGs Audiveris saw, + size and scale — from main); the scan and file are saved on their own, same content → existing record; on start — the last opened composition, otherwise the demo; the «Бібліотека» (Library) dialog: open, rename, versions → «Відновити» (Restore), «Зберегти версію» (Save version), trash → restore / delete forever; IndexedDB under `app://` survives a restart (smoke write → read); 212 tests. The user verifies the UI — Opus
- ⬜ M2b Sync: outbox, `rev`, conflicts, deleted_at — on top of M2b-L — Opus
- ⬜ M2c Test of restoring from a dump and from a version (acceptance criterion)

### M3. Editor (Opus)
- ✅ M3a PianoRoll editing (D16, D18): `core/score/edit` — `applyEdit(score, edit, instrument)` (add / delete / shift in time and across strings / duration / hand / grace note / `stringOverride`), `core/timeline` `snapSeconds` (seconds ↔ system grid); `app/editing/EditSession` — undo/redo (Score stack), selection, grid 1/4 · 1/8 · 1/16 · triplets 1/8 and 1/16, keys; the «Редагувати» (Edit) checkbox above the piano-roll: click / box / Ctrl·Shift, dragging = shift (preview, edit applied on release), right edge = duration, double click = new note, Delete, L / R / 0, G, Esc; the ruler and the voice strip — as before (loop). After an edit the Timeline is rebuilt, Transport is reloaded keeping position / loop / tempo / playback (≈2.4 ms per edit + Timeline on 1449 notes). The «поза строєм» (out of tuning) panel: choose a string for a note, «Струну вибрано вручну» (String chosen manually) → "—" reverts. Library: the first edit after opening → a 'before-edit' version, then autosave after 1 s; the demo is not saved; 255 tests. The user verifies the UI — Opus
- ⬜ M3a′ You: edits on the "Pro Supruna" scan — shift, string, duration, grace note, hand, undo, autosave (restart)
- ✅ M3b ScanViewer (D19, D20): note head boxes — from the Audiveris project (`.omr` → `sheet#1.xml`, exact bounds), note ↔ head by staff, position and x from MusicXML (default-x ±5 px; y from MusicXML "drifts" by up to ±1 interline — unusable) → `Note.scanBox` in pixels of the saved PNG (bandura and voice, tie — the first head; old records without boxes work). Pp. 1–3: 714 of 714 notes with a box. The «Скан» (Scan) panel (checkbox above the piano-roll): pages from the library, «по ширині» (fit width) / ± / Ctrl+wheel; click a note on the strip → the scan scrolls and marks it; click on the scan → selection + player jump; «За грою» (Follow playback) — highlights sounding notes and scrolls. Rhythm repair (`core/score/edit/repair`, via `applyEdit` → undo and autosave): «Зсунути далі» (Shift later) ← / → ([ / ]) — the staff from the selected note by a grid step, the previous note takes the difference, the system grows per D18; «Вирівняти з іншим станом» (Align with other staff) (A, anchor auto / upper / lower, "all systems") — heads one above another sound together. **Strict accuracy on pp. 1–3: 80.7% → 92.7%** (app output; spike fixtures 77.3% → 91.2%) → alignment is turned on right after the scan import (D20, «Скасувати» (Undo) returns the raw Audiveris). 290 tests, build and electron:compile ok; smoke in Electron: 2 pages → 486/486 boxes, panel 2 pages / 486 boxes, the library has the aligned document (rev 2) and the raw one as version 'create'. The user verifies the UI — Opus
- ⬜ M3b′ You (together with MV.3 and M3a′): scan "Pro Supruna" → «Скан»: boxes on the heads, click strip ↔ scan, «За грою»; «Зсунути далі», «Вирівняти з іншим станом», undo; by ear — are the staves now together
- ~~M3c~~ — removed together with hands (D22, plan v2). Was: Export / import MusicXML for MuseScore without losing hands. Known from M1a: hands in a chord with mixed hands do not survive export as `<words>`; without `<type>` and `<tuplet>` the display in MuseScore is unverified. From M3b: note boxes (`scanBox`) are not written by export — after returning from MuseScore there will be no link to the scan (decide: a `bv-scan-box` attribute in the export or matching by notes)

### M4. OMR UX (Sonnet)
- ⬜ M4 (lowered, plan v2: a separate page or window) Cropping with 4 corners, page order, resolution check, thumbnails of systems with roles (voice / bandura), tempo on import

### M5. Packaging (Sonnet)
- ⬜ M5 Installer (`engines/audiveris/runtime` → extraResources `engines/audiveris`, the resolver in main already looks there) with the Python environment / JRE of the chosen engine, model download on first recognition, offline operation (except sync)

## Decisions

| # | Question | Answer | Status |
|---|---|---|---|
| Q-A | Loop without bars | Selection on the piano-roll or a system; metronome — ♩ beats | approved |
| Q-B | Who makes the reference | Draft by Claude, you correct it in MuseScore | approved |
| Q-B′ | Reference scope | Pp. 1–3 of 7 (≈11 systems); engines are run on all 7 | approved |
| Q-C | Gate S1 | ≤ 3 min/page, ≥ 70% of notes | approved |
| Q-C′ | How to count 70% | Strict (pitch + onset order, both staves in sync) ≥ 70% **and** coverage of each staff ≥ 70% | approved |
| D6′ | homr | Not pursuing (loses bass notes); main candidate — Audiveris 5.11, final — after M−1.3 | approved |
| Q-D | Backups | Supabase Free + `score_versions` + nightly pg_dump + restore test | approved |
| Q-E | Editor | Piano-roll + link to the scan + MuseScore as a fallback path | approved |
| Q-F | Grace notes | Before the beat, groups by rule O10 | approved |
| D4 | UI framework | Angular; core — pure TypeScript | approved |
| D5 | Bandura drawing | SVG by hand per the blueprint, string geometry in the preset | approved |
| D6 | OMR engine choice and AGPL license | Compare homr / Audiveris / oemer on the reference; AGPL acceptable (the app is personal) | approved |
| Q1′ | Platform | Desktop only, no tablet (revises Q1 of the PRD) | approved |
| D7 | Desktop shell | Electron | approved |
| D9 | Palette | Current values of `colors.scss` | approved |
| D10 | Demo | The user's 4 chords (strings 1 4 6 9 11 · 2 5 7 10 12 · 3 6 8 11 13 · 4 7 9 11 14): each string by string, then together; a chord cheat sheet next to the bandura | executed |
| Q13 | Recording my playing → notes (F15) | MVP, before OMR | approved |
| Q13a | What sounds during recording | Bandura only | approved |
| Q13b | Recording rhythm | Free, as played (no metronome or grid) | approved |
| Q13c | Result | Comparison with the recording: recording next to the synth + spectrogram | approved |
| D11 | Recording recognition method | Per S3 — string templates: a calibration recording 1 → 21 gives the measured Hz and spectrum of each string; each STFT frame is decomposed by NNLS onto these spectra, a string's onset — a jump of its activity, tied to the attack (spectral flux peak ±40 ms). In the renderer in TypeScript (MR.3: in a Web Worker), no models and no native process. Basic Pitch rejected (loses bass notes, 34%). Extra notes (≈ 0.9 per correct one) are removed by the user in the editor | proposed |
| D12 | Recording track at tempo ≠ 100% | Synth only, no pitch shift | proposed |
| D13 | Voice in the M1.5 slice | Not masked: the page is only downscaled (≤ 20 Mpixel), bandura = the two lower staves from the Audiveris output (without mask: 78.9% strict vs 79.6%); with F16 the upper staff is not discarded but becomes the voice | proposed |
| Q14 | Voice from the notes (F16) | A separate track: a strip above the piano-roll, flute, the «Голос» checkbox; color #2f8a57; right after M1.5 | approved |
| D14 | Flute pitch | In the bandura's tuning: the voice's written "D" = the string "D" (≈ a minor third below concert pitch); on by default | approved |
| D15 | Saving to Supabase | Locally first (Dexie in the renderer); cloud — M2a/M2b on top of the same `rev`/`deletedAt` fields. A version — on creation, before the first edit after opening, no more often than once per 5 min of edits, and also via the «Зберегти версію» button | proposed |
| D17 | Local library details | "Same content" = SHA-256 of the canonical Score JSON without id and title: reopening a file / scan opens the existing record (not from the trash); after edits the original file becomes a new record. A version is not written if the newest one already has the same content (both for «Зберегти версію» and for M3a "before edits"). Scan pages — PNG bytes in IndexedDB (not Blob: this works in tests too; Chromium moves large values to files anyway), outward — Blob. Record title = file name without extension / scan title; the "(скан)" suffix is no longer added to the title | proposed |
| D16 | Editing model | Edits are pure functions `core/score/edit` (Score → Score), time in musical fractions (from seconds via systems); undo/redo in app; the «Редагувати» mode is separate from loop selection; voice is not edited in M3a | proposed |
| D18 | Editing details (M3a) | Time shift — within its own system (a limit for the whole selection); duration / a new note may extend the system — the following systems and notes shift (system = longest staff, does not shrink); the "out of tuning" row = string 0: a note without a string, raised by k rows, goes onto string k; a new string → its written pitch, new spelling, `stringOverride` cleared; new note: staff by pitch (from C4 — upper), voice — the most frequent on the staff, 3:2 triplet for triplet durations; G: note → grace note of the nearest following note (not a grace note) of the same part, joins the existing group before its notes; reverse — duration = grid step; drag shift: the anchor note snaps to its system's grid, a shift < ½ step does not change the time; undo — a stack of whole Scores (up to 200), works outside the mode too; the demo is edited without saving; duplicate notes on one string (O9) are visible and selected only via the first | proposed |
| D19 | Note coordinates on the scan (M3b) | Head bounds — from the Audiveris project (`.omr`, zip → `sheet#1/sheet#1.xml`: inter `head` with `bounds` and position on the staff); main extracts the sheet, the renderer matches: system → part Pk → staff, the same position on the staff (from pitch and clef), nearest x from MusicXML (system left-margin + measure widths + default-x, within 2 interlines). MusicXML alone is not enough: x is exact (±5 px), but y from top-system-distance / staff-distance "drifts" by up to ±1 interline toward the bottom of the page. `scanBox` = {page, bbox} in pixels of the saved PNG (scaled if the sheet has a different size); a unison of two voices — two notes with one box; without `.omr` — no boxes | proposed |
| D20 | Aligning staves by heads | The system's target staff is retimed against the anchor one: heads one above another (centers closer than 0.6 head width; the result is the same for 0.35–1.0) → the same onset; between anchors durations are kept, a note that runs into the next anchor is stretched to it; if it does not fit — the segment is scaled linearly; the system grows per D18. The "auto" anchor — the staff whose last note ends at the end of the system (both / neither — the one that ends later; tie — the upper); on pp. 1–3 auto ≥ "always upper" / "always lower" (91.2 / 91.0 / 90.8%). Turned on right after the scan import as a regular edit: «Скасувати» returns the raw Audiveris, in the library it is version 'create'. Voice is not aligned | proposed |
| D21 | Calibration and the recording Score (MR.3) | Calibration does not change the preset's Hz: synth plays the preset, the measured Hz and spectra are for recognition only. Stored in the library (table `calibrations`, history, the newest applies for the instrument), versioned (version 1), spectra on an Hz grid (another sample rate — interpolation). Rejected if plucks < 21, pitch does not increase, or a string is > ±100 cents from the preset. Recording Score: one system for the whole recording (no splitting on pauses), a note lasts until the next pluck of the same string, but ≤ 2 s; two plucks of a string closer than 20 ms — one note; written pitch = the string's note. A link to the audio file (name, path, rate, duration) — in the composition row, not in the Score; audio is not stored in Dexie. Files not in our WAV (24-bit mono) — via `decodeAudioData`, 48 kHz. **Partly replaced by D32:** synth will play the measured Hz | proposed |
| D22–D36 | Hands, engine, pages, instruments, priorities, exercises, calibration, redesign, library, bandura instruments, backlog | See [plan v2](../v2-redesign-and-replan/plan.md#decisions) | approved |
| D8 | Repository | Private [fixuberi/bandura-visual](https://github.com/fixuberi/bandura-visual), branch `main` | approved |
| — | All 16 critic objections | Accepted, see [objections-plan.md](objections-plan.md) | approved |

## Log

| Date | Event |
|---|---|
| 2026-11-08 | PRD v1.0 approved |
| 2026-11-08 | Architecture v0.1 + feasibility check |
| 2026-11-08 | Critic: 16 objections (5 high) |
| 2026-11-09 | Decisions Q-A…Q-F, D4 (Angular); architecture v0.2; final plan |
| 2026-11-09 | D5 approved; plan approved. With no original scans yet — start M1a and M0.0 in parallel |
| 2026-11-09 | M1a ✅: Angular 21.2 (Node 22.12 does not pull 22), core `src/core/` — 54 tests, build ok. Limits: one tempo per piece; D.C./D.S. repeats are not expanded |
| 2026-11-09 | M0.0 ✅: oemer in the browser on WebGPU — 108 s/page; homr — main candidate (faster, knows grace notes and triplets), decision D6 |
| 2026-11-09 | Commits planning / M1a / M0.0 pushed to the private repository `fixuberi/bandura-visual` |
| 2026-11-09 | Platform → desktop only (Electron). PRD v1.1, architecture v0.3; M0 — native engine comparison, M0.0b cancelled, M5 → packaging, M1e added |
| 2026-11-09 | M1b ✅: Transport on AudioContext, plucks in AudioWorklet with sample accuracy, Karplus-Strong on real Hz (±10 cents in tests), loop, tempo, metronome; 120 tests. Not yet wired to the UI |
| 2026-11-09 | M1c ✅: bandura SVG in blueprint coordinates, string geometry in the preset, highlighting outside Angular, canvas piano-roll, control panel, demo. Real Transport wired up; 120 tests, build ok. Colors — placeholders, awaiting a decision |
| 2026-11-09 | M1d: colors approved; demo → «Акорди» (`public/demo/chords.musicxml`, ≈20 s) + the cheat sheet `app/chord-sheet/`; 122 tests |
| 2026-11-09 | M1d ✅ (verified by the user). Start M1e |
| 2026-11-09 | New feature F15 "Recording my playing → notes" (Q13–Q13c): MVP, before OMR. PRD v1.2, architecture v0.4, block MR |
| 2026-11-09 | M1e ✅: Electron 45, `app://` protocol, strict CSP; smoke check (secure context, worklet from blob:, demo fetch) passed in dev, prod and from the installer; 122 tests. Port 4200 is taken by another project — `BANDURA_DEV_PORT` |
| 2026-11-09 | M1d′ ✅ (verified by the user in Electron); dev port → 4300 |
| 2026-11-09 | Block MR: MR.2 first (recording in the app), the MR.0 test recordings — already with it |
| 2026-11-09 | MR.2 ✅: recording in the app (WAV 24-bit, native rate, no browser processing); 133 tests; smoke: microphone 48 kHz, full pipeline under strict CSP. A real recording through the UI not yet verified |
| 2026-11-11 | M−1.1 ✅: scans of all 7 pages of "Pro Supruna" (≈900 dpi); reference — pp. 1–3 (Q-B′). Start M−1.2 and M0.1–0.2 in parallel |
| 2026-11-11 | M−1.2 ✅: reference draft pp. 1–3 — 12 systems, 565 notes; our import reads it; 3 notes without a string (B♭2, E3, F2 — in question) |
| 2026-11-11 | M0.1–0.2 ✅: three engines natively (Audiveris 5.11 unpacked without installing into the system, own JRE 25); Audiveris leads preliminarily (79.6% strict, 97% per staff) |
| 2026-11-12 | Decisions Q-C′ (gate + staff coverage), D6′ (Audiveris — candidate, homr not pursued); Audiveris MSI removed from the spike |
| 2026-11-12 | Spike S1 commit. Check without voice mask: Audiveris 78.9% (with mask 79.6%) → D13. Start M1.5 on Audiveris before M0.3 |
| 2026-11-12 | M1.5 ✅ (code): scan → Audiveris (main, downscaling to ≈ 8.5 Mpixel) → `scoreFromScan` (2 lower staves) → player; smoke on 7 pages: 25 systems, 1083 notes, 11 without a string; 144 tests. Engine — `engines/audiveris/runtime` (not in git). The user verifies the UI |
| 2026-11-12 | M1.5 commit. New feature F16 "Voice track" (Q14–Q14d): PRD v1.3, architecture v0.5, block MV |
| 2026-11-12 | MV.1 ✅: voice from the scan in Score and `Timeline.melody`, flute in the worklet, a toggle in Transport; MusicXML export/import keeps the voice; 171 tests. Deviation from D14: the flute sounds in the bandura's tuning (written D4 = string "D" 244 Hz), because the bandura is ≈ 3 semitones below concert tuning. Systems are now by the longest of the 3 staves (p. 3 shifted by ¾ ♩) |
| 2026-11-12 | MV.2 ✅: voice strip in the piano-roll canvas (hidden without notes), dragging on it = loop selection as on the rows; voice off → the strip dims; the «Голос» checkbox only with a melody; 176 tests. The user verifies the UI |
| 2026-11-12 | MV.2b ✅: separate voice volume — slider 0–150% (step 5), `Transport.setVoiceVolume`, flute gain in the worklet with smoothing; independent of the «Голос» checkbox; 180 tests |
| 2026-11-12 | MV.2 commit. Automatic mode: M2b-L → M3a → M3b, commit after each; D15, D16 (proposed) |
| 2026-11-12 | M2b-L ✅: local library (Dexie + fake-indexeddb in tests), Score ⇄ JSON, scan pages from main, the «Бібліотека» dialog, start from the last composition; 212 tests. Smoke in Electron (`BANDURA_SMOKE_IDB`, separate profile `BANDURA_SMOKE_USERDATA`): scan p. 1 → record + PNG 2374×3580 (1.5 MB, scale 0.32); the next launch reads it and opens it; a repeated scan does not duplicate. D17 (proposed) |
| 2026-11-12 | M3a ✅: piano-roll editing (D16, D18): core `core/score/edit` + `snapSeconds`, `app/editing` (undo/redo, selection, keys, autosave), `piano-roll/edit` (gestures, hit test, edit plan); manual string in the «поза строєм» panel; 255 tests, build and electron:compile ok. The user verifies the UI. Next M3b |
| 2026-11-12 | M3b ✅: head boxes from Audiveris `.omr` (D19), the «Скан» panel ↔ piano-roll, «Зсунути далі», «Вирівняти з іншим станом»; aligning all systems on import (D20): strict pp. 1–3 80.7% → 92.7%; 290 tests. The user verifies the UI |
| 2026-11-14 | MR.0 ✅: three recordings with the app (strings 1→21, "Chords", a minute of playing). Start MR.1 |
| 2026-11-14 | MR.1 ✅ (gate barely): string templates 81.5% / 56 extra, Basic Pitch 34% (72% / 166 extra). Recordings — 48 kHz; "string by string" played as a fast arpeggio (25–130 ms between strings), so the reference for string order within a cluster is manual ([`truth/chords.truth.json`](../../../spikes/recording-transcribe/truth/chords.truth.json)). D11 updated (proposed). Next MR.3 |
| 2026-11-22 | MR.3 ✅: method B in TS gives the same notes as the spike (119/119, 62/62, 336/336); "Chords" strict 81.5% / 56 extra; ≈ 1.4 s/min in a Web Worker; «Калібрування», «Відкрити запис…», «Розпізнати»; Dexie schema 2; 320 tests; smoke in Electron (prod and dev). D21 (proposed). Next MR.4; MR.3′ — UI check by the user |
| 2026-12-12 | Replanning → [plan v2](../v2-redesign-and-replan/plan.md): remove hands, two pages, multiple banduras + setup wizard, tuner and kobzar recording higher; MR.4, M4, F13 lower; M3c, MIDI export, F14 removed; engine — Audiveris |
| 2026-12-13 | Plan v2 approved (D29–D36); scope → stories BV-00…BV-72 for Linear |

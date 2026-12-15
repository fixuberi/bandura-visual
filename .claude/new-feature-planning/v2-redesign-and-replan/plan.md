# Plan v2 — redesign, instruments, reprioritization

Status: **approved** · 2026-12-15
Input: [inputs/user-request-2026-12-12.md](inputs/user-request-2026-12-12.md)
Scope and statuses: **[stories.md](stories.md)** — stories for Linear
Previous plan: [final-plan.md](../bandura-visual-prd/final-plan.md) (the completed MVP; unfinished work moved to stories.md)

## Epics

| Epic | Stories | Priority |
|---|---|---|
| E0 Checks of existing work | BV-00 | High |
| E1 Refactoring: remove hands | BV-01, 02 | High, first (D35) |
| E2 Pages and redesign | BV-10…14 | High |
| E3 Library | BV-20, 21 | High |
| E4 Instruments | BV-30…35 | High |
| E5 Kobzar recording | BV-40…42 | Medium, waits for samples |
| E6 Cloud and backups | BV-50…52 | Medium, after the new blocks (D35) |
| E7 Packaging | BV-60 | Medium, after the new blocks |
| E8 Low priority | BV-70…72 | Low |

Not in tasks (D34): M−1.3 proofreading the "Pro Supruna" reference, M−1.4 octave check.
Removed (D26): M3c export / import with hands, MIDI export, N10 splitting the recording into systems, N12 the 2 s limit, F14 exchange, M0.3 engine choice.

## Decisions

| # | Question | Answer | Status |
|---|---|---|---|
| D22 | Hands | Remove entirely: model, import, export, editing, colors, legend | approved |
| D23 | OMR engine | Stay with Audiveris; not doing M0.3 | approved |
| D24 | UI structure | Pages «Бібліотека» (Library) and «Композиція» (Composition) (the current one, with the bandura); opening — one dialog (scan / file / recognized) | approved |
| D25 | Instruments | Multiple banduras; first setup: number of strings, the note of each, the pluck of each; the instrument editor is part of this flow; tuner — higher in priority | approved |
| D26 | Priorities | Higher: tuner, instrument editor, kobzar recording (F11). Lower: MR.4, M4, F13. Removed: M3c, MIDI export, N10, N12, F14 | approved |
| D27 | Exercises | Via scan upload: the dialog asks "composition or exercise" | approved |
| D28 | Calibration | A separate calibration history: frequencies and notes | approved |
| D29 | Redesign (V1–V3) | Wireframes by Claude (2 variants of «Композиція»), you choose; vertical panel on the left; piano-roll horizontal; groups: «Відкрити ▾» (Open ▾), «Відтворення» (Playback), «Звук» (Sound) next to the piano-roll (latency in ▾), «Вигляд ▾» (View ▾), «Редагування» (Editing), «Запис» (Recording) | approved |
| D30 | Pages (V4, V5) | A third page «Інструменти» (Instruments) (setup, calibration history, tuner); start — «Бібліотека» (D37) | approved |
| D31 | Library (V6–V8) | A "Scan" entity with compositions under it; files and recordings — separate groups; an exercise is only a type filter, in the player it is a composition; versions on the library page — right away | approved |
| D32 | Banduras (V9–V12) | A string's note is suggested from the pluck, can be entered manually; synth plays the measured Hz (replaces part of D21); drawing — the same style for any number of strings; a composition always plays on the active bandura | approved |
| D33 | Kobzar recording (V13) | The voice is discarded (like F11 in the PRD); no samples yet — E5 waits | approved |
| D34 | Reference (V14) | M−1.3 and M−1.4 are not in tasks for now | approved |
| D35 | Order (V15, V16) | Hands first, in refactoring sessions; cloud and installer — after the new blocks | approved |
| D37 | Bandura details (R1–R4, R6, R7) | Start — «Бібліотека»; the tuner and wizard — a note in the bandura's tuning: transposition is set per instrument («моя бандура» (my bandura) ≈ −3 semitones, D14); «моя бандура» — the first instrument, the wizard — when there are no banduras or «Додати бандуру» (Add bandura); the «Акорди» (Chords) cheat sheet is the same for all banduras; the Linear layout — as in stories.md; kobzar recording — free time | approved |
| D38 | Wireframes (BV-10, W1–W16) | «Композиція» = variant B: icon rail (nav + groups as flyouts, vertical seek), «Звук» one row above the piano-roll (the roll keeps the full width) with sound latency on it too, no ▾ (replaces «latency in ▾» from D29), editing bar above it only while editing; «Скан» panel on the right; legend under «Акорди»; «Бібліотека» / «Інструменти» — same rail with nav only; filter «вправи» = scans only; tuner in ink, no new tokens; screen 2560×1440; banduras on «Інструменти» = horizontal tabs, actions in «⋯»; library rows show «Відкрити» + «Версії (N)» (opens a versions dialog), other actions in «⋯»; scan cards have no thumbnail, «Переглянути скан» opens the pages in a dialog; dashed annotation blocks in the wireframes are notes, not UI; every delete-like action (delete, to trash, delete forever) asks in a confirm dialog. [page-wireframes/plan.md](../page-wireframes/plan.md) | approved |
| D39 | String count (R5) | Always 21 strings, as now — no more, no less. Supersedes «number of strings» in D25 and «any number of strings» in D32. BV-31 canceled; BV-32 keeps only the suggested note; the wizard (BV-33) has no string-count step | approved |
| D36 | Backlog | Scope — the `BV-*` stories in [stories.md](stories.md) with fields for Linear; statuses are tracked there | approved |

## Open questions

- none (R5 → D39)

## Log

| Date | Event |
|---|---|
| 2026-12-12 | Change request; plan v2 (draft), decisions D22–D28 approved, questions V1–V16 |
| 2026-12-13 | Answers V1–V16 → D29–D35 approved; scope split into stories BV-00…BV-72 ([stories.md](stories.md), D36); questions R1–R7 |
| 2026-12-13 | R1–R4, R6, R7 → D37 approved; R5 open |
| 2026-12-15 | BV-10 wireframes done, variant B chosen → D38 |
| 2026-12-15 | R5 → D39: always 21 strings; BV-31 canceled, BV-32 / BV-33 trimmed |
| 2026-12-14 | Backlog entered into Linear: 26 issues in project «Bandura Visual» (P-BV-2, team BV); epics as milestones, not separate projects; Linear IDs in the story headings of [stories.md](stories.md); R5 not in Linear |

# Page wireframes — BV-10 (Linear BV-4)

Status: **done** — variant B chosen · 2026-12-15
Story: [stories.md → BV-10](../v2-redesign-and-replan/stories.md) · decisions D24, D29, D30, D37 in [plan.md](../v2-redesign-and-replan/plan.md)

Static HTML, open [wireframes/index.html](wireframes/index.html) in a browser. Colours: tokens from `src/styles/colors.scss` only, tints via `color-mix` of `--bv-ink` / `--bv-paper` (as `styles.scss` already does). Bandura drawing generated from the real preset geometry by [tools/make-bandura-svg.mjs](tools/make-bandura-svg.mjs).

## Decisions

| # | Question | Answer | Status |
|---|---|---|---|
| W1 | Target screen | 2560×1440 | approved |
| W2 | Page navigation | Icons at the top of the left panel; no top bar | approved |
| W3 | «Скан» (Scan) panel | Right column, full height, as now; toggled from «Вигляд ▾» (View ▾) | approved |
| W4 | Legend + «поза строєм» (out of tuning) list | Under «Акорди» (Chords), next to the drawing | approved |
| W5 | Which «Композиція» variant | B — icon rail | approved |
| W6 | Library filter «вправи» (exercises): files and recordings are always compositions? | Yes: «вправи» hides «Файли» / «Записи» | approved |
| W7 | Tuner in / out of tune colours (none in the palette) | Ink only, no new tokens | approved |
| W8 | «Бібліотека» / «Інструменти» left panel = nav icons only (≈ 72 px) in both variants | Yes — same rail as variant B | approved |
| W9 | Banduras on «Інструменти» | Horizontal tabs above the content; rename / recalibrate / delete (and make active) in a «⋯» menu on the tab | approved |
| W10 | Destructive actions | Every delete-like action asks in a confirm dialog: delete bandura, «У кошик» (to trash), «Видалити назавжди» (delete forever) | approved |
| W11 | «Звук» (Sound) in variant B | One row above the piano-roll (tempo, metronome, voice, voice volume, sound latency), so the roll gets the full width | approved |
| W12 | Row actions on «Бібліотека» | Visible: «Відкрити» (Open) and «Версії (N)» (Versions, W13); «Розпізнати ще раз» (Recognize again), «Перейменувати» (Rename), «Показати файл» (Show file), «У кошик» (To trash) — in a «⋯» menu. Trash rows keep «Відновити» / «Видалити назавжди» visible | approved |
| W13 | Versions on «Бібліотека» | No inline list: one «Версії (N)» button on the row opens a dialog with «Зберегти версію» (Save version) and the versions (date, reason, «Відновити» (Restore)) | approved |
| W14 | Scan page thumbnail on the scan card | Removed; instead a «Переглянути скан» (View scan) button opens the scan pages in a dialog (zoom −, «По ширині» (Fit width), +) | approved |
| W15 | Dashed blocks with hints in the wireframes | Annotations only, not part of the UI; hidden by default, «Нотатки» (Notes) toggle shows them | approved |
| W16 | Sound latency | On the «Звук» row next to the other controls; no «Ще ▾» (More ▾) dropdown. Replaces «latency in ▾» from D29 | approved |

## Variants of «Композиція» (Composition)

| | A — labelled panel | B — icon rail |
|---|---|---|
| Left panel | ≈ 250 px, groups with text labels, everything visible | ≈ 76 px, icons; groups open as flyouts |
| Seek | vertical slider in «Відтворення» (Playback) | vertical slider = the rest of the rail height |
| «Редагування» (Editing) | group in the panel (grid, shift, align, undo) | contextual bar above the piano-roll while editing |
| «Звук» (Sound) | row above the piano-roll | row above the piano-roll (was a column on its left; W11) |
| «Запис» (Recording) | group in the panel | rail icon → flyout |

## Steps

- [x] Collect current UI and answers W1–W4
- [x] Shared CSS + JS, generated bandura SVG
- [x] «Композиція» A and B
- [x] «Бібліотека» (Library)
- [x] «Інструменти» (Instruments)
- [x] Overview page with A / B comparison and W5–W8
- [x] You: chose B (W5), answered W6–W8; no edits
- [x] Story BV-10 ✅, Linear BV-4 Done; D38 in v2 plan; A kept for reference only

## Log

| Date | Event |
|---|---|
| 2026-12-15 | W1–W4 answered; plan written |
| 2026-12-15 | Wireframes A, B, library, instruments drafted; W5–W8 open |
| 2026-12-15 | W5 = B, W6–W8 approved; BV-10 done |
| 2026-12-15 | Edits: bandura tabs with «⋯» (W9), confirm dialog for deletes (W10) |
| 2026-12-15 | Edit: «Звук» row above the piano-roll in B (W11) |
| 2026-12-15 | Edit: library row actions in «⋯» (W12) |
| 2026-12-15 | Edit: versions in a dialog (W13) |
| 2026-12-15 | Edit: scan thumbnails removed, «Переглянути скан» dialog (W14) |
| 2026-12-15 | Annotations hidden by default; not UI (W15) |
| 2026-12-15 | Edit: latency on the «Звук» row, «Ще ▾» removed (W16) |

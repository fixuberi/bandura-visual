## Session Ended

**Date:** 2026-12-20 | **Duration:** 18:37 – 20:07 | **Session:** session-2026-12-20-1837 (focus: debt)

### Work Completed
- `9d0367e` StartSession: `debt` focus mode, Focus modes table, Capacity, "Ask, don't guess" (committed just before the session)
- Debt assessment: 10 items ranked by impact ÷ effort (table below). No code changes, no Linear changes.

### Debt table

| # | Item | Source | Impact | Effort | Risk if left |
|---|------|--------|--------|--------|--------------|
| 1 | Smoke drivers click «Скан…» / «Запис…» in `app-composition-rail`; since BV-6 they are in the «Відкрити» dialog | `electron/main.ts:300`, `:408` | H | S | No real-app check of OMR and recording |
| 2 | CI review workflows fail: no `ANTHROPIC_API_KEY` | `.github/workflows/code-review.yml`, `security-review.yml` | M | S | Every PR is red; real failures ignored |
| 3 | Flaky `instrument-session.spec` «setActive…» under full-suite load | CURRENT-STATE | M | S | Trust in the specs erodes |
| 4 | «Розпізнати ще раз» deferred to stories BV-21 / BV-12, both closed — orphaned | `library-scans/plan.md:17` | M | M | Feature dropped silently |
| 5 | Bundle 640.96 of the 700 kB warning budget | CURRENT-STATE | M | M | Next features cross the budget |
| 6 | `InstrumentSession.saveCalibration` used only by specs | `src/app/instrument/instrument-session.ts:136` | L | S | Dead code |
| 7 | `ui/menu` `trigger` / `primary` / `align` used only by its spec | `src/app/ui/menu/menu.ts:30-34` | L | S | Dead API |
| 8 | 20 merged local branches | CURRENT-STATE | L | S | Clutter |
| 9 | Stale "proposed" statuses in finished plans | `remove-hands/plan.md:43-44`, `tuner/plan.md:35-50` | L | S | Proposal and approval confused |
| 10 | Preset-era names (`MAX_CENTS_FROM_PRESET`, stored `presetHz`) | `src/core/recognition/recording/calibration/calibrate.ts:7` | L | M | Confusion; `presetHz` rename needs a Dexie version |

Score: H/M/L = 3/2/1, S/M/L = 1/2/3. Proposed top 3: #1, #2, #3.

### Carried Over
- Debt: you confirm the top 3 (#1–#3), and whether to add a `tech-debt` label to team BV (none exists); then create the 3 Linear issues
- BV-16: your check with a bandura; confirm T9, T24, T26, T27; then stories.md BV-35 ✅

### Handoff Notes
- Proposed, not approved: top 3 = smoke drivers, CI review workflows, flaky spec. #4 needs a story, not a ticket; #6–#9 fit one cleanup issue.
- Linear: no `refactor` / `tech-debt` labels in team BV; BV issues are unassigned (list by team).
- No TODO / FIXME / HACK in `src/` or `electron/`.
- Blocked: BV-17…19, kobzar recording samples (D33).

### Working Tree
Session files only, on `infr/session-state-19-12`.

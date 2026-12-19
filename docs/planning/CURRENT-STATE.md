# Current Development State

> Last Updated: 2026-12-19
> Session: session-2026-12-19-1618 (ended)

## Active Work

### In Progress
- BV-16 Tuner (story BV-35): code merged (PR #16), Linear Done. Your check with a bandura is still open; confirm the proposed choices T9, T24, T26, T27. Plan: `.claude/new-feature-planning/tuner/plan.md`.

### Blocked
- BV-17…19 (stories BV-40…42) Kobzar recording. Waiting for samples (D33).

### Recently Completed
- BV-16 Tuner (story BV-35, PR #16 merged).
- BV-14 Bandura setup wizard (story BV-33, PRs #14 and #15 merged, UI check passed).
- BV-13 Calibration: suggested note per string (story BV-32, PR #13 merged).

## Next Priorities

1. BV-16: check with a bandura, then stories.md BV-35 ✅.
2. BV-8 Piano-roll: note name on hover, or BV-20…22 Supabase.

## Open Questions

- Tuner T9, T24, T26, T27 (proposed, confirm in the UI check).

## Technical Debt

- Smoke drivers for audio «Запис…» and scan «Скан…» look in the rail; since BV-6 those buttons are in the «Відкрити» dialog.
- `instrument-session.spec` «setActive switches the bandura…» failed once under full-suite load; passes alone.
- `InstrumentSession.saveCalibration` is used only by specs since BV-14.
- Names kept from the preset era: `MAX_CENTS_FROM_PRESET`, stored `presetHz`, UI «від пресета».
- «Розпізнати ще раз» from stored pages needs a renderer → main channel (T1 in library-scans).
- CI review workflows fail: there is no `ANTHROPIC_API_KEY` secret.
- Merged branches to delete: `refactor/remove-hands`, `feat/bv-5-routing`, `feat/bv-9-library-scans`, `feat/bv-10-library-page`, `infr/session-state-15-12`, `feat/bv-7-composition-page`, `feat/bv-11-banduras`, `infr/session-state-16-12`, `feat/bv-15-instruments-page`, `feat/bv-6-open-dialog`, `fix/bv-27-scan-scroll`, `infr/session-state-17-12`, `feat/bv-13-suggested-note`, `feat/bv-14-bandura-wizard`, `feat/bv-14-wizard-ui`, `feat/bv-16-tuner`.

## Notes

- The backlog's source of truth is `.claude/new-feature-planning/v2-redesign-and-replan/stories.md`. Linear IDs (BV-1…27) differ from story refs (BV-00…72).
- Library: Dexie schema 6. The first `electron:dev` on `main` upgrades the real library (`localhost:4300`): «Моя бандура» references → ET + T − 16.4 c.
- Bundle: 640.96 kB on `main`; the warning budget is 700 kB. 737 specs.
- PRs target `main`.
- Every task: plan → critic subagent → final plan → code.

---

*This file is automatically updated by the session management system.*
*Manual edits will be preserved but may be reformatted.*

# Current Development State

> Last Updated: 2026-12-17
> Session: session-2026-12-17-1038 (ended)

## Active Work

### In Progress
- BV-27 (bug) Scan follow scroll jumps. Fixed, UI check passed, on `fix/bv-27-scan-scroll`. Not pushed: push, PR to main, then close.

### Blocked
- BV-17…19 (stories BV-40…42) Kobzar recording. Waiting for samples (D33).

### Recently Completed
- BV-6 «Відкрити» dialog (story BV-12, PR #10 merged). `OpenFlow`, a dialog in the shell, scan/recording cancel, a «З бібліотеки» list, and a status chip for hidden jobs.
- BV-15 «Інструменти» page (story BV-34, PR #9 merged). Bandura tabs, strings table, calibration history, rename/delete/pin.
- BV-11 Multiple banduras (story BV-30). UI check passed.

## Next Priorities

1. BV-27: push, PR, Linear Done.
2. BV-13 Calibration: suggested note per string (story BV-32).
3. BV-14 Bandura setup wizard (story BV-33), then BV-16 tuner.

## Open Questions

- None

## Technical Debt

- `ui/menu` inputs `trigger` / `primary` / `align` are now used only by its spec (since BV-6).
- Names kept from the preset era: `MAX_CENTS_FROM_PRESET`, stored `presetHz`, UI «від пресета».
- «Розпізнати ще раз» from stored pages needs a renderer → main channel (T1 in library-scans).
- CI review workflows fail: there is no `ANTHROPIC_API_KEY` secret.
- Merged branches to delete: `refactor/remove-hands`, `feat/bv-5-routing`, `feat/bv-9-library-scans`, `feat/bv-10-library-page`, `infr/session-state-15-12`, `feat/bv-7-composition-page`, `feat/bv-11-banduras`, `infr/session-state-16-12`, `feat/bv-15-instruments-page`, `feat/bv-6-open-dialog`.

## Notes

- The backlog's source of truth is `.claude/new-feature-planning/v2-redesign-and-replan/stories.md`. Linear IDs (BV-1…27) differ from story refs (BV-00…72).
- Library: Dexie schema 5. The real dev library is on the `localhost:4300` origin.
- Bundle: main 632.02 kB initial after BV-6; the warning budget is 700 kB.
- PRs target `main`.

---

*This file is automatically updated by the session management system.*
*Manual edits will be preserved but may be reformatted.*

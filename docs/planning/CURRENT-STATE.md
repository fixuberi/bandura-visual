# Current Development State

> Last Updated: 2026-12-18
> Session: session-2026-12-18-1131 (ended)

## Active Work

### In Progress
- BV-14 Bandura setup wizard (story BV-33), on `feat/bv-14-bandura-wizard` (not pushed). Chunks 1–2 of 6 are committed (`32ed9f0`, `7a25ac3`). The wireframe and its 17 UX choices await approval. Plan: `.claude/new-feature-planning/bandura-wizard/plan.md`.

### Blocked
- BV-17…19 (stories BV-40…42) Kobzar recording. Waiting for samples (D33).

### Recently Completed
- BV-13 Calibration: suggested note per string (story BV-32, PR #13 merged).
- BV-27 Scan follow scroll jumps (PR #11 merged).
- BV-6 «Відкрити» dialog (story BV-12, PR #10 merged).

## Next Priorities

1. BV-14: approve the wireframe, then chunks 3–6, the UI check and the PR.
2. BV-16 Tuner.

## Open Questions

- None

## Technical Debt

- `ui/menu` inputs `trigger` / `primary` / `align` are now used only by its spec (since BV-6).
- Names kept from the preset era: `MAX_CENTS_FROM_PRESET`, stored `presetHz`, UI «від пресета».
- «Розпізнати ще раз» from stored pages needs a renderer → main channel (T1 in library-scans).
- CI review workflows fail: there is no `ANTHROPIC_API_KEY` secret.
- Merged branches to delete: `refactor/remove-hands`, `feat/bv-5-routing`, `feat/bv-9-library-scans`, `feat/bv-10-library-page`, `infr/session-state-15-12`, `feat/bv-7-composition-page`, `feat/bv-11-banduras`, `infr/session-state-16-12`, `feat/bv-15-instruments-page`, `feat/bv-6-open-dialog`, `fix/bv-27-scan-scroll`, `infr/session-state-17-12`, `feat/bv-13-suggested-note`.

## Notes

- The backlog's source of truth is `.claude/new-feature-planning/v2-redesign-and-replan/stories.md`. Linear IDs (BV-1…27) differ from story refs (BV-00…72).
- Library: Dexie schema 5. The real dev library is on the `localhost:4300` origin.
- Bundle: 636.88 kB on the BV-14 branch; the warning budget is 700 kB.
- PRs target `main`.
- Every task: plan → critic subagent → final plan → code.

---

*This file is automatically updated by the session management system.*
*Manual edits will be preserved but may be reformatted.*

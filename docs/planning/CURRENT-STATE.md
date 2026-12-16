# Current Development State

> Last Updated: 2026-12-16
> Session: session-2026-12-16-1027 (ended)

## Active Work

### In Progress
- BV-11 Multiple banduras (story BV-30) — code done, PR #7 merged; waiting for UI check (N4, N10, N11, calibration panel wording)

### Blocked
- BV-17…19 (stories BV-40…42) Kobzar recording — waiting for samples (D33)

### Recently Completed
- BV-7 «Композиція» redesign (PR #6, merged): icon rail, «Звук» row, edit bar, Space = play
- Earlier: BV-4 wireframes, BV-5 routing, BV-9 library scans, BV-10 library page

## Next Priorities

1. UI check of BV-11 (PR #7 merged), then close story BV-30 and Linear BV-11
2. BV-15 «Інструменти» page (story BV-34) → BV-13 calibration note, BV-14 wizard, BV-16 tuner
3. BV-6 The «Відкрити» dialog (story BV-12)

## Open Questions

- None

## Technical Debt

- One unidentified flaky test (failed once in a cold run, 8 reruns green)
- Names kept from the preset era: `MAX_CENTS_FROM_PRESET`, stored `presetHz`, UI «від пресета»
- «Розпізнати ще раз» from stored pages needs a renderer → main channel (T1 in library-scans)
- CI review workflows fail: no `ANTHROPIC_API_KEY` secret
- Merged branches to delete: `refactor/remove-hands`, `feat/bv-5-routing`, `feat/bv-9-library-scans`, `feat/bv-10-library-page`, `infr/session-state-15-12`, `feat/bv-7-composition-page`, `feat/bv-11-banduras`

## Notes

- Backlog source of truth: `.claude/new-feature-planning/v2-redesign-and-replan/stories.md`; Linear IDs (BV-1…26) differ from story refs (BV-00…72).
- Library: Dexie schema 5 (`instruments`, `settings` added; «Моя бандура» seeded once). The real dev library is on the `localhost:4300` origin.
- Bundle: 603.28 kB initial, warning budget 700 kB.
- PRs target `main`.

---

*This file is automatically updated by the session management system.*
*Manual edits will be preserved but may be reformatted.*

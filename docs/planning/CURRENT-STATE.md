# Current Development State

> Last Updated: 2026-12-15
> Session: session-2026-12-15-0914 (ended)

## Active Work

### In Progress
- BV-10 «Бібліотека» page — done, PR #4 open (waiting for merge)

### Blocked
- BV-17…19 (stories BV-40…42) Kobzar recording — waiting for samples (D33)

### Recently Completed
- BV-4 Page wireframes (D38), BV-5 Routing (PR #2), BV-9 Library scans model (PR #3), BV-10 Library page (PR #4)
- D39: always 21 strings; BV-12 canceled

## Next Priorities

1. BV-7 Redesign of the «Композиція» page (story BV-13) — unblocked
2. BV-11 Multiple banduras (story BV-30) → BV-15 «Інструменти» (story BV-34), BV-13 calibration note, BV-14 wizard, BV-16 tuner
3. BV-6 The «Відкрити» dialog (story BV-12) — replaces the «Відкрити ▾» menu

## Open Questions

- None

## Technical Debt

- Bundle at 595.1 kB of the 600 kB initial budget
- «Розпізнати ще раз» from stored pages needs a renderer → main channel (T1 in library-scans)
- CI review workflows fail: no `ANTHROPIC_API_KEY` secret
- Merged branches to delete: `refactor/remove-hands`, `feat/bv-5-routing`, `feat/bv-9-library-scans`

## Notes

- Backlog source of truth: `.claude/new-feature-planning/v2-redesign-and-replan/stories.md`; Linear IDs (BV-1…26) differ from story refs (BV-00…72).
- Library is on Dexie schema 4 (scans, pages); builds before BV-9 cannot open it.
- PRs target `main`.

---

*This file is automatically updated by the session management system.*
*Manual edits will be preserved but may be reformatted.*

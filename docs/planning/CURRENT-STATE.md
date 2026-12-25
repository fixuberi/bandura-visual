# Current Development State

> Last Updated: 2026-12-25
> Session: session-2026-12-25-1737 (ended, focus: refactor)

## Active Work

### In Progress
- BV-28 Debt cleanup: all items done, UI check passed. Branch `chore/bv-28-menu-inputs` is not pushed, no PR yet; Done in Linear after the merge. Plan: `.claude/new-feature-planning/debt-cleanup-bv-28/plan.md`.
- BV-16 Tuner (story BV-35): code merged (PR #16), Linear Done. Your check with a bandura is still open; confirm the proposed choices T9, T24, T26, T27. Plan: `.claude/new-feature-planning/tuner/plan.md`.

### Blocked
- BV-17…19 (stories BV-40…42) Kobzar recording. Waiting for samples (D33).

### Recently Completed
- BV-28 last item (`0baf63d`): `ui/menu` inputs `primary` / `align` removed; `trigger` stays, the bandura wizard uses it.
- `planning-lead` agent (PR #18) and stricter rules for it after its first run (`484bc86`).
- BV-28 items 1, 3, 6 (PR #17 merged): smoke drivers through the «Відкрити» dialog (real smoke runs ok); `createdAt`-tie flake reproduced and fixed; `InstrumentSession.saveCalibration` removed.
- 16 merged local branches deleted.
- Debt assessment (2026-12-20): 10 items ranked in `docs/planning/session-summary-2026-12-20.md`; `/StartSession focus="debt"` (`170e40d`).
- BV-16 Tuner (story BV-35, PR #16 merged).

## Next Priorities

1. Push `chore/bv-28-menu-inputs`, open and merge the PR to `main`.
2. BV-28 → Done in Linear; tick its checkboxes and fix the `trigger` item.
3. BV-16: check with a bandura, then stories.md BV-35 ✅.
4. BV-8 Piano-roll: note name on hover, or BV-20…22 Supabase.

## Open Questions

- Tuner T9, T24, T26, T27 (proposed, confirm in the UI check).
- CI review workflows: add the `ANTHROPIC_API_KEY` secret or disable them (debt #2).
- `angular-specialist` runs on Opus when the spawn passes `model: opus` (11 of 18 spawns), despite `model: sonnet` in its frontmatter. Proposed (not approved): CLAUDE.md «Agent Routing» line "spawn it without a `model` override". Sessions 2026-12-22 and 2026-12-25 spawned it without an override.

## Technical Debt

- CI review workflows fail: there is no `ANTHROPIC_API_KEY` secret.
- «Розпізнати ще раз» from stored pages needs a renderer → main channel (T1 in library-scans). It points to stories BV-21 / BV-12, both closed: needs its own story.
- Bundle 639.95 kB of the 700 kB warning budget.
- Finished plans still say "proposed": `remove-hands/plan.md` D1–D2, `tuner/plan.md` T6, T7, T10, T18–T21.
- Names kept from the preset era: `MAX_CENTS_FROM_PRESET`, stored `presetHz`, UI «від пресета».
- Local branch `infr/session-state-19-12` is redundant (its only extra commit was cherry-picked into PR #17, now merged): delete it.

## Notes

- The backlog's source of truth is `.claude/new-feature-planning/v2-redesign-and-replan/stories.md`. Linear IDs (BV-1…28) differ from story refs (BV-00…72).
- Library: Dexie schema 6. The first `electron:dev` on `main` upgrades the real library (`localhost:4300`): «Моя бандура» references → ET + T − 16.4 c.
- Smoke from Git Bash: pass `C:/...` paths in `BANDURA_SMOKE_SCAN` / `_AUDIO` (`/c/...` is not found); use a fresh `BANDURA_SMOKE_USERDATA`. Scan page: `inputs/scans/pro-supruna/супрун 1.png`; WAVs in `inputs/recordings/` (bandura-visual-prd).
- Specs: a second bandura goes through `saveOtherBandura`; a calibration through `saveCalibrationFor` (`src/app/testing/banduras.ts`).
- Bundle: 639.95 kB on `chore/bv-28-menu-inputs`; the warning budget is 700 kB. 737 specs.
- PRs target `main`.
- Every task: plan → critic subagent → final plan → code.

---

*This file is automatically updated by the session management system.*
*Manual edits will be preserved but may be reformatted.*

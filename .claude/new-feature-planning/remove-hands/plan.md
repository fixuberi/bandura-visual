# Plan — remove hands from the core (story BV-01, Linear BV-2)

Status: **executed** (BV-01 and BV-02 done; merge of the branch pending) · 2026-12-14 · branch `refactor/remove-hands`
Basis: decision D22 ([v2 plan](../v2-redesign-and-replan/plan.md)); story BV-01 in [stories.md](../v2-redesign-and-replan/stories.md). Follow-up: BV-02 (Linear BV-3), UI.

## Goal

The Score has no hand. Import ignores «пр.р.» / «л.р.», export writes none, editing has no hand edit, the timeline carries no hand. Old library records with `hand` still open. Tests, `ng build` and `electron:compile` are green.

## What exists (verified 2026-12-14)

| Layer | File | Hand code |
|---|---|---|
| model | `src/core/score/model/score.ts` | `type Hand = 'L' \| 'R'`, `Note.hand?` |
| export | `src/core/score/index.ts` | re-exports `Hand`; header describes hands |
| import | `src/core/score/musicxml/read.ts` | `HAND_WORDS`, `handFromWords`, `RawHandMark`, `RawMeasure.hands` filled from `<direction><words>` |
| import | `src/core/score/linearize/assemble.ts` | `Placed.hand`, `marks`, `assignHands` (word applies until the next word on its staff) |
| export | `src/core/score/musicxml/write.ts` | `handMarks`, `<words>` writing |
| storage | `src/core/score/json/score-json.ts` | `ScoreJson` note `hand?`, write + read |
| edit | `src/core/score/edit/index.ts` | `Edit` kind `'hand'`, `add.hand?`, the `'hand'` case |
| timeline | `src/core/timeline/model.ts`, `index.ts`, `rules/same-string.ts` | `StringEvent.hand?`, copy from note, `prev.hand ??= e.hand` |
| app (compile) | `bandura/highlight/string-highlights.ts`, `paint-strings.ts` | `StringHighlight.hand`, classes `hand-l` / `hand-r` |
| app (compile) | `piano-roll/model/roll-model.ts`, `render/draw-roll.ts` | `RollNote.hand`, `noteColor` |
| app (compile) | `editing/edit-session.ts`, `editing/keyboard.ts` | `setHand`, actions `hand-left/right/none`, keys L / R / 0 (+ Cyrillic) |
| app (look) | `app.html`, `bandura/bandura-view.scss`, `piano-roll/render/roll-colors.ts`, `styles/colors.scss` | legend, `.hand-l/.hand-r`, `handLeft/Right`, `--bv-hand-*` |
| specs | 8 core + 5 app spec files | assertions on hands |

Facts that shape the plan:
- The «[» bracket is **not** parsed today (only text words, `assemble.ts:132`). That "Done when" item needs no code.
- `scoreFromJson` builds each note field by field (`score-json.ts:96`). Dropping the `hand` line means old records load, and the field is ignored.
- `contentHash` hashes `scoreToJson` (`content-hash.ts`). A stored record that had hands gets a different hash once it loads without them, see Q2.
- Playback, the worklet and recognition never read `hand`.
- Removing `Hand` from the core breaks the app build. So BV-01 has to change every app file that reads hand data, see Q1.

## Decisions

| # | Question | Proposal | Answer | Status |
|---|---|---|---|---|
| Q1 | Split between BV-01 and BV-02 | BV-01 = **data**: core + every app file that fails to compile without `Hand` (highlight and roll models, `paint-strings` classes, `setHand`, keys L / R / 0). BV-02 = **look**: legend, `.hand-l/.hand-r` SCSS, `roll-colors` fields, `--bv-hand-*` tokens, UI check. Update both stories to match | yes | approved |
| Q2 | Old records that have hands | **Lazy**: `hand` is ignored on read. The next save of such a record is a normal change (rev+1, maybe an `auto` version). Re-importing the same file can create a duplicate of an old record, because the stored hash still includes hands. No Dexie migration | yes | approved |
| Q3 | Wait for BV-1 (your baseline UI checks)? | Yes: BV-1 blocks BV-2 in Linear. Code starts after you tick BV-00 | BV-00 checked 2026-12-14; Linear BV-1 → Done | closed |
| Q4 | Branch | `refactor/remove-hands` from `main`; you commit and merge | yes | approved |
| D1 | Fixtures with hand words (`voice-and-bandura.musicxml`, Audiveris `p1`/`p3`/`p7`) | Keep unchanged: they now prove that the words are ignored. Update the comment in `voice-and-bandura.musicxml` | | proposed |
| D2 | Who does it | One fresh **Sonnet** agent per chunk (story label `agent:sonnet`) | | proposed |

## Steps

Order: readers first, then the model. While a reader still exists, the model keeps `hand`; once none is left, the model drops it. Each chunk ends green (`npx ng test --watch=false`, `npm run build`, `npm run electron:compile`), so you can review it on its own. One fresh Sonnet agent per chunk (D2).

Plan check, 2026-12-14: the first draft had a "core" chunk then an "app" chunk. The core chunk could not be green: the app stops compiling as soon as `Hand` goes. Reordered.

### Chunk 1 — readers: timeline, editing, app ✅

`Note.hand` and `Hand` stay for now. After this chunk only import, export and JSON touch them.

- [x] 1.1 `core/timeline/`: remove `StringEvent.hand`, the copy (header step 6) and `prev.hand ??= e.hand` in `rules/same-string.ts` (+ `timeline.spec`)
- [x] 1.2 `core/score/edit/index.ts`: remove kind `'hand'`, `add.hand`, the case and the header line (+ `edit.spec`)
- [x] 1.3 `app/bandura/highlight/`: no `hand` in `StringHighlight`; `paint-strings` stops toggling `hand-l` / `hand-r`, cache key without hand (+ `string-highlights.spec`)
- [x] 1.4 `app/piano-roll/`: no `RollNote.hand`; `noteColor` = missing or note (+ `piano-roll.spec`). `roll-colors` fields stay (BV-02)
- [x] 1.5 `app/editing/`: remove `setHand`, actions `hand-left/right/none`, keys L / R / 0 (+ Cyrillic); update the key list in the `keyboard.ts` header (+ `editing.spec`). In `library-session.spec`, replace the hand edit with another edit that changes the doc

### Chunk 2 — model: score, import, export, storage ✅

- [x] 2.1 `score/model/score.ts`: remove `Hand` and `Note.hand`; `score/index.ts`: stop exporting `Hand`, update the header diagram
- [x] 2.2 `musicxml/read.ts`: remove `HAND_WORDS`, `handFromWords`, `RawHandMark`, `RawMeasure.hands` and the `<words>` loop (keep `readTempo` in `direction`)
- [x] 2.3 `linearize/assemble.ts`: remove `Placed.hand`, `marks`, `assignHands`; update the header line "hands from words"
- [x] 2.4 `musicxml/write.ts`: remove `handMarks` and `<words>` writing; update the header
- [x] 2.5 `json/score-json.ts`: remove `hand` from `ScoreJson`, write and read (Q2: old `hand` ignored)
- [x] 2.6 Specs: delete hand tests in `musicxml-import.spec` and `round-trip.spec`. Turn the hand checks in `score-json.spec` into one test: "an old record with `hand` loads, and the field is gone". Add an import test: `voice-and-bandura.musicxml` gives notes without `hand`
- [x] 2.7 D1: update the comment in `fixtures/musicxml/voice-and-bandura.musicxml`
- [x] 2.8 `grep -rn -E "\bHand\b|\.hand\b|kind: 'hand'" src` → nothing; "hand" remains only in the BV-02 look files and unrelated words ("handle", "by hand")

### Chunk 3 — docs and tracking (me) ✅

- [x] 3.1 `architecture.md` §3 / §4: mark hands as removed (D22), don't rewrite the history
- [x] 3.2a `stories.md`: BV-01 → ✅; `CLAUDE.md` hand rule updated
- [x] 3.2b Linear BV-2 → Done, with a comment
- [x] 3.3 Commit message for you (you commit)

## Verification

- `npx ng test --watch=false` · `npm run build` · `npm run electron:compile`
- `grep -rn -E "\bHand\b|\.hand\b|kind: 'hand'" src` → nothing
- Smoke (optional): `BANDURA_SMOKE=1 BANDURA_SMOKE_IDB=read` on your profile copy, to check that an old library loads
- UI check after BV-02 (yours)

## Log

| Date | Event |
|---|---|
| 2026-12-14 | Draft: inventory from code; Q1–Q4 open |
| 2026-12-14 | BV-00 done (UI baseline checked) → Q3 closed; BV-2 unblocked |
| 2026-12-14 | Q1, Q2, Q4 approved. Plan check: chunks reordered (readers → model) so each one is green. Stories BV-01 / BV-02 reworded per Q1 |
| 2026-12-14 | Chunk 1 done (Sonnet agent), re-verified: 319/319 tests (−1 deleted hand test), build, electron:compile green; 16 files, −94/+28. Spec edits: hand edits replaced by `delete` / no-op `move`. Waiting for review |
| 2026-12-14 | Chunk 1 committed `dd904a3`. Chunk 2 done (Sonnet agent), re-verified: 319/319, build, electron:compile green; 10 files, −106/+26; old-record test added. Chunk 3 docs done; waiting for review/commit |
| 2026-12-14 | Chunk 2 + docs committed `b65e9b3`; Linear BV-2 → Done with comment. Next: BV-02 (Linear BV-3) or merge |
| 2026-12-14 | BV-02 code done by me (small: legend, `.hand-l/r` SCSS, `roll-colors`, `--bv-hand-*`, plus the «L / R / 0 — рука» hint in `piano-roll.html` that the inventory missed). 319/319, build, electron:compile green. Waiting for your UI check |
| 2026-12-14 | UI check passed (you); BV-02 done, Linear BV-3 → Done. E1 complete |

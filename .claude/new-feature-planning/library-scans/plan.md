# Library: scans, type, groups — final plan (BV-20, Linear BV-9)

Status: **done** (waiting for PR) · 2026-12-15 · branch `feat/bv-9-library-scans` (from `feat/bv-5-routing`, PR #2)
Proposal: [architecture.md](architecture.md) (superseded where this plan differs) · Story: [stories.md → BV-20](../v2-redesign-and-replan/stories.md)

## Decisions

| # | Question | Answer | Status |
|---|---|---|---|
| L1 | "Same scan" | Same page images in the same order (`pagesHash`) | approved |
| L2 | Scan type editable later | Yes (`setScanType`; UI in BV-21) | approved |
| L3 | Trash | A scan's composition can be trashed alone; a scan goes with all its compositions; purging the last composition removes the scan + pages | approved |
| L4 | Branch | `feat/bv-9-library-scans` from `feat/bv-5-routing` | approved |
| L5 | Recognition gives content already in the library | No duplicate: the existing composition is returned; if it had no scan, it moves under this scan | approved |
| L6 | Last active composition of a scan → trash | The scan goes to the trash with it; restoring brings both back | approved |
| L7 | Opened pages match a scan in the trash | That scan is restored, the new composition goes under it; its old compositions stay in the trash | approved |
| T1 | «Розпізнати ще раз» from stored pages | Not here: needs a renderer → main channel; goes to BV-21 / BV-12 | default |
| T2 | Known limit of L1 | `pagesHash` is over the stored (prepared) PNGs; after an Electron upgrade re-encoding may differ → no match, a new scan | default |
| T3 | Sync | Pages go to Supabase Storage later (BV-50); cascading purges are hard deletes — tombstones are BV-51's job | default |

## Critic's objections → resolution

| # | Objection | Resolution |
|---|---|---|
| 1 | `create` dropped the global contentHash dedup | Kept, per L5 — decision table below; the spec at library.spec.ts:164 is rewritten to it |
| 2 | Migration splits one real scan into several | `on('ready')` backfill merges scans with equal `pagesHash` (oldest kept); tie-break = newest active |
| 3 | Backfill inside `create` breaks one-op-one-transaction, costly | Backfill + merge in `openDb` → `dexie.on('ready')`, once, idempotent; queries wait. `pageCount 0` → `pagesHash` stays null, never matches |
| 4 | Restore by equal `deletedAt` is fragile | Explicit `CompositionRow.trashedWith: 'scan' \| null` |
| 5 | Undefined trash states | (a) L6; (b) `trash()` read groups them: a trashed scan carries its `trashedWith` compositions, others are listed alone; (c) restoring one composition of a trashed scan restores the scan, its siblings become "trashed alone"; (d) scan `rev+1` / `updatedAt` on rename, type, trash, restore, composition added / removed |
| 6 | `create` vs a trashed matching scan | L7 |
| 7 | OMR without PNG inconsistent | Every `source: 'omr'` composition gets a scan; without pages → `pageCount 0`, `pagesHash` null |
| 8 | `pageCount` in two places | Scan only; `CompositionInfo.pageCount` derived from the scan in reads; the row field is dropped by the upgrade |
| 9 | Migration testing | Spec helper declares the old v1 / v2 stores on the same fake-indexeddb, seeds, closes, then `openLibrary`; cases listed in Tests. Plus a smoke run on a copy of the real userData |
| 10 | API wide, grouping in the UI | One read per view: `shelf()` and `trash()`; no `scanPages`, no `addToScan` (T1) |
| 11 | Hash framing | `pagesHash` = SHA-256 of the joined per-page SHA-256 hex; T2 recorded |
| 12 | Migrated scan id | Scan id = composition id; upgrade uses `tx.table(...)`, iterates pages per composition |
| 13 | Housekeeping | `openDb` stops exposing `scanPages`; `rw` covers `scans`, `pages`; header comment updated; `scanId: string \| null` |
| 14 | `CreateResult`, `scanType`, sibling titles | Result `{ id, title, existing, scanId, addedToScan }`; `scanType` ignored for an existing scan; a new sibling with a taken title gets « (2)», « (3)» |
| 15 | No IPC for re-recognition | T1 |
| 16 | Sync readiness | T3 |

## Final design

**Rows** (`model/records.ts`)
- `ScanRow { id, title, type: 'composition' | 'exercise', pageCount, pagesHash: string | null, createdAt, updatedAt, deletedAt, rev }`
- `CompositionRow` + `scanId: string | null`, `trashedWith: 'scan' | null`; − `pageCount`
- `PageRow { scanId, index, fileName, png, width, height, scale }`

**Schema** (`store/database.ts`)
```
version(3): scans 'id, pagesHash' · compositions 'id, contentHash, updatedAt, scanId' · pages '[scanId+index], scanId'
            upgrade: every composition with pageCount > 0 or source 'omr' → scan (id = composition id, title, type
            'composition', times / deletedAt copied, rev 1, pageCount, pagesHash null); composition.scanId = id,
            trashedWith = deletedAt ? 'scan' : null, pageCount removed; its scanPages rows → pages (per composition);
            all other compositions: scanId null, trashedWith null, pageCount removed
version(4): scanPages: null
on('ready'): scans with pageCount > 0 and pagesHash null → compute; then merge scans with equal pagesHash
             (keep oldest createdAt; move compositions; delete the others' pages + rows; kept scan active if any merged one was)
```

**`create(score, { pages?, scanType?, title?, recording? })`** — hashes before the transaction; then in one transaction:

| Case | Result |
|---|---|
| Same `contentHash`, active, anywhere | `existing: true`. If it has no scan and pages were given → it moves under the matched / new scan (`addedToScan`) |
| Pages given, a scan with that `pagesHash` (prefer active, newest) | trashed → restored (L7); new composition under it, title de-duplicated among siblings; `addedToScan: true` |
| Pages given, no scan | new scan (`type = scanType ?? 'composition'`) + pages + composition |
| `source: 'omr'`, no pages | new scan without pages |
| Otherwise | composition with `scanId: null` (file / recording) |

**Reads**
- `shelf(): { scans: ScanEntry[]; files: CompositionInfo[]; recordings: CompositionInfo[] }` — active; `ScanEntry = ScanInfo & { compositions: CompositionInfo[] }`; groups: `scanId` → scans; `musicxml` / `midi` → files; `recording` / `audio` → recordings. Newest change first.
- `trash(): { scans: ScanEntry[]; compositions: CompositionInfo[] }` — trashed scans with their `trashedWith` compositions; compositions trashed alone.
- `list(view)` stays until BV-21 (the current library panel uses it), then goes.
- `pages(compositionId)` → its scan's pages (scan viewer unchanged).
- `CompositionInfo` + `scanId`; `pageCount` from the scan.

**Writes** — `renameScan`, `setScanType`, `scanToTrash`, `restoreScan`, `purgeScan`; composition ops keep their names with L3 / L6 / L7 cascades and scan `rev` bumps.

**App** — `LibrarySession` compiles against the new types; `ScanImport` passes `scanType: 'composition'` until BV-12. No UI changes.

## Tests (fake-indexeddb)

- Migration 1 → 4 (calibrations created on the way) and 2 → 4: trashed composition with pages, OMR without pages, file, recording, two compositions with byte-identical pages (merged by the backfill), pages bytes equal after copy; reopening is a no-op.
- `create` decision table, row by row; sibling title « (2)».
- Trash: L3, L6, L7, `trashedWith`, restore one composition of a trashed scan, purge the last composition.
- `shelf()` / `trash()` grouping; `setScanType`; scan `rev` bumps.

## Steps

- [x] Proposal, diagrams ([architecture.md](architecture.md))
- [x] Critic (16 objections) → resolutions above; L5–L7 answered
- [ ] Chunk 1 — core: records, schema v3 / v4 + upgrade, `on('ready')` backfill / merge, API, header comment, specs; app compiles (code-writer, Opus) ✅
- [x] Review: tests 346 ✅, build ✅, electron tsc ✅
- [x] Smoke on a copy of the real userData: no console errors; 2 scans (3 and 7 pages, hashed), 2 OMR compositions under them, 7 versions, 10 pages. Note: the running `electron:dev` live-reloaded the branch, so the real dev library is already on schema 4
- [x] Story BV-20 ✅, Linear BV-9 Done

## Log

| Date | Event |
|---|---|
| 2026-12-15 | L1–L4; proposal; critic (16 objections); L5–L7; final plan |
| 2026-12-15 | Chunk 1 done (346 tests); smoke on a userData copy OK; smoke made crash-safe (prints SMOKE on a driver crash) |

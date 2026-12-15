# Library: scans, type, groups — architecture (BV-20, Linear BV-9)

Status: **proposal — superseded by [plan.md](plan.md) where they differ** · 2026-12-15 · branch `feat/bv-9-library-scans` (from `feat/bv-5-routing`)
Story: [stories.md → BV-20](../v2-redesign-and-replan/stories.md) · D27, D31, D38 (W6, W12–W14)

## Answers this builds on

| # | Question | Answer | Status |
|---|---|---|---|
| L1 | When is a re-recognition "the same scan"? | Same page images in the same order (hash of the page bytes); also «Розпізнати ще раз» (Recognize again) from the library | approved |
| L2 | Scan type editable later? | Yes, «Змінити тип» (Change type) in the scan's «⋯» | approved |
| L3 | Trash | A composition of a scan can go to the trash alone; a scan goes with all its compositions; when the last composition of a scan is purged, the scan and its pages go too | approved |
| L4 | Branch | `feat/bv-9-library-scans` from `feat/bv-5-routing` (PR #2) | approved |

## What exists (core/library today)

`compositions` (doc, contentHash, rev, deletedAt, pageCount, recording?) · `versions` (append-only) · `scanPages` keyed `[compositionId+index]` · `calibrations`. Dexie versions 1–2. Groups do not exist; a scan is a composition with `pageCount > 0`.

## Proposal

### Model

```mermaid
classDiagram
  class ScanRow {
    id: string
    title: string
    type: 'composition' | 'exercise'
    pageCount: number
    pagesHash: string | null
    createdAt, updatedAt: number
    deletedAt: number | null
    rev: number
  }
  class CompositionRow {
    id: string
    scanId?: string
    source: ScoreSource
    title, doc, contentHash ...
    deletedAt: number | null
    rev: number
  }
  class PageRow {
    scanId: string
    index: number
    fileName, png, width, height, scale
  }
  class VersionRow
  ScanRow "1" --> "*" CompositionRow : scanId
  ScanRow "1" --> "*" PageRow : [scanId+index]
  CompositionRow "1" --> "*" VersionRow : compositionId
```

- **Scan** owns the pages and the type. Compositions point at it with `scanId`.
- **Groups** are derived, not stored: `scanId` set → «Скани»; `source` musicxml / midi → «Файли»; recording / audio → «Записи».
- **Type**: only on the scan. Files and recordings are always compositions (W6). In the player an exercise is a composition (D31).
- `pagesHash` = SHA-256 over the page PNG bytes in order (computed before the transaction, like `contentHash`). `null` only for migrated scans until it is backfilled.

### Schema

```
version(3): scans: 'id, pagesHash'                       new
            compositions: 'id, contentHash, updatedAt, scanId'
            pages: '[scanId+index], scanId'               new (primary key cannot change in place)
            upgrade: see Migration
version(4): scanPages: null                               drop the old table after the copy
```

### Migration (version 3 upgrade, one Dexie transaction)

For every composition with `pageCount > 0` **or** `source = 'omr'`:
1. a scan row: `title` = composition title, `type` = 'composition', `createdAt` / `updatedAt` / `deletedAt` = the composition's, `rev` 1, `pageCount` = composition's, `pagesHash` = null;
2. `composition.scanId` = scan id (no rev bump: same content);
3. its `scanPages` rows copied to `pages` with `scanId`.

`pagesHash` cannot be computed inside the upgrade (WebCrypto is async; the IDB transaction would commit). It is backfilled on the first `create` with pages: scans with `pagesHash = null` get it computed (outside the write transaction) before matching.

### API (public surface of `openLibrary`)

| Change | Behaviour |
|---|---|
| `create(score, { pages, scanType?, title?, recording? })` | With pages: `pagesHash` → an **active** scan with that hash gets a new composition under it (or `existing` if the same content is already there); else a new scan (`type` = `scanType ?? 'composition'`) + pages + composition. Result gains `scanId?` |
| `addToScan(scanId, score)` | «Розпізнати ще раз»: new composition under that scan, pages untouched |
| `scans(view)` → `ScanInfo[]` | id, title, type, pageCount, createdAt, updatedAt, deletedAt, rev |
| `renameScan`, `setScanType` | rev+1 |
| `scanToTrash(scanId)` | scan + all its active compositions, one timestamp |
| `restoreScan(scanId)` | scan + the compositions trashed with it (same `deletedAt`) |
| `purgeScan(scanId)` | scan, pages, compositions, their versions |
| `moveToTrash` / `restoreFromTrash` (composition) | as today; restoring a composition whose scan is in the trash restores the scan too |
| `purge` (composition) | as today; if it was the scan's last composition (active or trashed) → scan + pages too |
| `pages(compositionId)` | pages of its scan (signature unchanged for the scan viewer); `scanPages(scanId)` added |
| `CompositionInfo` | gains `scanId?` |

### Sequences

```mermaid
sequenceDiagram
  participant UI as ScanImport (app)
  participant L as Library
  participant DB as Dexie
  UI->>L: create(score, {pages, scanType})
  L->>L: contentHash(score), pagesHash(pages)
  L->>DB: scans with pagesHash = null? → compute + update (backfill)
  L->>DB: rw transaction
  DB-->>L: active scan with pagesHash?
  alt scan found
    L->>DB: same contentHash among its active compositions? → existing
    L->>DB: else composition(scanId) + version 'create'
  else no scan
    L->>DB: scan row + pages + composition(scanId) + version 'create'
  end
  L-->>UI: {id, title, existing, scanId}
```

```mermaid
sequenceDiagram
  participant UI as Library page
  participant L as Library
  UI->>L: scanToTrash(scanId)
  L->>L: t = now(); scan.deletedAt = t; each active composition.deletedAt = t (rev+1)
  UI->>L: restoreScan(scanId)
  L->>L: scan.deletedAt = null; compositions with deletedAt = t → null (rev+1)
```

### App layer (minimal, to keep it compiling)

`LibrarySession` passes `pages` as now; `scanType` defaults to 'composition' until the «Відкрити» dialog (BV-12) asks. No UI changes here — the library page is BV-21.

## Done when (story)

- [ ] Existing records with scan pages migrate into a "Scan" + composition, nothing is lost
- [ ] Re-recognizing the same scan — a new composition under the same "Scan"
- [ ] Type "exercise" — only a filter; in the player an exercise behaves as a composition
- [ ] Migration tests on fake-indexeddb

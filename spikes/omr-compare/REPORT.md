# Spike S1 — M0.1 + M0.2: three engines natively on "Pro Supruna"

Date: 2026-11-11 · Plan: [final-plan.md](../../.claude/new-feature-planning/bandura-visual-prd/final-plan.md) M0, gate Q-C (≤ 3 min/page, ≥ 70% of notes with correct pitch and onset order within the system). Previous spike: [omr-browser/REPORT.md](../omr-browser/REPORT.md). How to run — [README.md](README.md).

**Environment.** Ryzen 5 7600 (6/12), 32 GB, RX 7800 XT (no CUDA), Windows 11. All engines — **on CPU**. One run per page.

## Input

- Scans: 7 pages, 1-bit, ≈7400×11100, interline ≈ 65 px (PNG metadata: 1200 dpi).
- [scripts/prep_pages.py](scripts/prep_pages.py):
  - finds staff lines by horizontal projection in a narrow vertical strip (page skew doesn't interfere);
  - layout: on p. 1 the first system is bandura only, everywhere else voice + 2 bandura staves. If the staff count doesn't match, the script fails;
  - the voice staff together with the lyrics is whited out: from the middle of the gap above it to "bandura top − 3 interline";
  - downscales to interline **21 px** (≈ 385 dpi, ≈2400×3580, greyscale PNG).
- Result: [inputs/regions.json](inputs/regions.json) (staves, systems, masks), `inputs/masked/pN.png`, previews in `inputs/preview/` (reviewed: voice removed, bandura intact). PNGs don't go into git; the script reproduces them.
- **All three engines got the same `inputs/masked/pN.png`.** Each then scales on its own:
  - homr — to width 1920 (interline ≈ 17);
  - oemer — to 3–4.35 Mpx (interline ≈ 14);
  - Audiveris works with 21 px as is.
- Variant **homr-sys**: each bandura system fed as a separate image ([crop_systems.py](scripts/crop_systems.py)), then the results merged back into a page ([merge_systems.py](scripts/merge_systems.py)).

## Summary

| Engine | Time/page (CPU) | Notes/page | Both staves? | Grace notes | Triplets | Text «пр.р./л.р.» (r.h./l.h.) |
|---|---|---|---|---|---|---|
| **homr 0.7.0** (full page) | **3.8–6.8 s** (models 0.6 s, 1st page only) | 44–169 | ❌ on pp. 1–6 sees only the top staff; p. 7 — ✅ | 1 in 7 pages | ✅ (4–14/page) | ✗ |
| homr-sys (per system) | 1.7–6.6 s | 41–170 | 4 of 25 systems; p. 2 sys. 1 — "No staffs found" | ✗ | ✅ | ✗ |
| **oemer 0.1.8** (patched ONNX) | **152–178 s** (NN 141–164 s, models 0.4 s) | 150–190 | ❌ reads each staff as a separate system (only p. 5 — 2 staves) | ✗ | ✗ | ✗ |
| **Audiveris 5.11.0** | **9.4–11.1 s** (incl. cold JVM start) | 39–220 | ✅ all 25 systems (pp. 1–6 — as 2 parts of 1 staff each) | ✗ (sees small noteheads but doesn't export them) | ✅ partly (0–7/page) | partly (OCR ukr: «пр.р.», «п.р.», «д-Р-») |
| Audiveris + switches | 8.0–13.7 s | 38–210 | ✅, but p. 6 sys. 2 is empty (exception in RHYTHMS) | 1–3/page | ✅ | slightly more |

Raw data:
- time — `out/*/timing.json`, `out/*/pN.timing.json`;
- output composition — `out/*/stats.json` (`compare.py stats`).

**Time:** all meet the ≤ 3 min threshold. oemer is at the edge (up to 178 s), and its time doesn't depend on page content: p. 7 with a single system also takes 154 s. homr and Audiveris — about 10 s.

## Comparison script (M0.1) — [compare.py](compare.py)

- stdlib only. Reads `.musicxml/.xml/.mxl`; supports multiple parts and staves, `chord`, `backup/forward`, voices, grace notes, triplets (from `<duration>` or from `type` + `time-modification`), `alter`, ties. Ignores rests.
- How note onsets are computed:
  - a measure starts where the longest voice of the previous one ended;
  - the count resets at the start of each system;
  - a grace note has its own onset before the main note;
  - tie continuations are dropped.
- How it compares:
  - a system becomes a sequence of chords (multisets of pitches);
  - LCS/DP aligns reference and engine; a chord pair scores as many points as pitches they share;
  - each chord can be matched to only one chord, so a split chord or a shifted staff loses notes.
- How systems are matched:
  - same number of systems on the page → system to system (`system`);
  - otherwise the page is aligned as one sequence (`page`);
  - the `--pair` flag merges pairs of single-staff systems into a grand staff (`system+paired`, for oemer). This is post-processing the app could do, so it's shown separately.
- Metrics:
  - **strict** — both staves in one sequence, this is gate Q-C;
  - `staff%` — each staff separately, ignoring staff synchronisation;
  - `pitch%` — pitches without order, upper bound;
  - `extra` — extra notes;
  - **`ref-staff cover%`** — coverage of each reference staff. Shows a staff the engine missed.
- Tests [tests/test_compare.py](tests/test_compare.py), 11 of them, green:
  - identical → 100%;
  - one wrong pitch;
  - swapped notes;
  - extra notes;
  - fallback to `page`;
  - bass shift (strict < 100%, staff = 100%);
  - ties, grace notes, triplets without `<duration>`;
  - two parts instead of a grand staff;
  - staff merging (`--pair`);
  - a missed staff.

## Engine agreement with each other (NOT accuracy)

Audiveris is taken as "A", since only it returns both staves everywhere. Pp. 1–7, `compare.py agree`, data in `out/agreement/`.

| B | strict % of A's notes | Dice | coverage of A's staves (top/bottom) |
|---|---|---|---|
| homr | 65.3 | 76.1 | 94 / 18 |
| homr-sys | 59.5 | 69.6 | 85 / 26 |
| oemer `--pair` | 47.8 | 49.1 | 63 / 69 |
| Audiveris + switches | 79.5 | 81.6 | 90 / 90 |

## Provisional accuracy — **provisional, on an uncleaned draft**

Reference — `inputs/reference/pro-supruna-bandura.draft.musicxml`: a manual transcription, not yet proofread. Pp. 1–3, 565 notes: 395 top staff + 170 bottom, no grace notes on these pages. Data in `out/provisional/`.

| Engine | strict % (gate) | staff % | pitch % | coverage top / bottom | extra |
|---|---|---|---|---|---|
| **Audiveris** | **79.6** | 96.8 | 97.9 | 97 / 96 | 120 |
| Audiveris + switches | 72.4 | 89.7 | 94.2 | 89 / 91 | 137 |
| homr | 72.4 | — | 73.5 | 95 / **24** | 23 |
| homr-sys | 60.4 | — | 68.3 | 77 / 29 | 62 |
| oemer `--pair` | 50.4 (p. 3 — `page`, 29%) | — | 84.8 | 68 / 75 | 235 |

How to read it:
- **Audiveris:** pitches almost all correct. Strict loses ≈17 pp on staff synchronisation: the engine itself writes "Time inconsistency", voice durations in a system don't add up (this is O7).
- **homr formally passes 70%, but misses ¾ of the bottom staff.** A gate on the share of notes doesn't catch this, because there are 2.3 times more treble-string (prystrunky) notes than bass notes.
- **oemer:** pitches mostly correct (85%), but the structure is broken: staves as separate systems, only 3 "systems" on p. 3. No triplets or grace notes.
- **Draft:** 14 bass "A3 ⌒ A3" were read as ties. If these are phrasing slurs, the reference will have 14 more notes.

### Audiveris without voice masking (2026-11-12, before M1.5)

Same pp. 1–3, same scale (interline ≈ 21), voice **not** whited out (`out/audiveris-unmasked/`):

| | strict % | pitch % | coverage top / bottom | time/page |
|---|---|---|---|---|
| with mask | 79.6 | 97.9 | 97 / 96 | 9–11 s |
| without mask (voice not dropped) | 78.9 | 95.2 | 94 / 91 | 14–16 s |

- Audiveris gives 3 parts top to bottom (voice, bandura top, bandura bottom). In a system without voice (p. 1, sys. 1) the top part is simply empty. So **bandura = the two bottom staves**, and masking isn't needed for the M1.5 slice.
- Audiveris rejects the 1200 dpi original (82 Mpx): the limit is 20 Mpx. The page must be downscaled.

## M3b: aligning staves by noteheads (2026-11-12)

Audiveris's strict losses are staff synchronisation. In the app (M3b) every note has a notehead box from `.omr`, and the staves of each system are aligned by notehead x: what is printed one above the other sounds together ([align-staves.ts](../../src/core/score/edit/repair/align-staves.ts), D20). Score → `exportMusicXml` (bandura only, per page) → `compare.py score` against the reference draft, pp. 1–3:

| Audiveris output | strict before | strict after | staff % (bound) | extra before → after |
|---|---|---|---|---|
| app (downscaled to ≈ 8.5 Mpx, M1.5) | 80.7 | **92.7** | 94.7 | 105 → 37 |
| fixtures (`out/audiveris-unmasked`) | 77.3 | **91.2** | 92.9 | 114 → 36 |

- Reference staff: "auto" 91.2 · always top 91.0 · always bottom 90.8 (fixtures). Tolerance 0.35–1.0 notehead width — 91.2–91.3; 1.5 — 90.3.
- Through Score, "before" differs slightly from raw Audiveris (78.9): ties merged, systems by the longest staff, voice separate.
- Almost the whole strict ↔ staff % gap is closed; the rest is pitches and missed notes.

## What didn't work / caveats

- **homr loses the bottom staff** on every page except the 7th. Cause: few "staff anchors" (the bass has few notes on lines). Attempts to fix:
  - feeding per system — helped in only 4 systems;
  - changing scale — didn't help.
  - Not yet tried: `--read-staff-positions` with our staff coordinates (`regions.json`). Then each staff goes separately, and the grand staff has to be assembled by us.
- **Audiveris:**
  - doesn't see the brace, so pp. 1–6 come out as 2 parts. This doesn't bother the script;
  - doesn't export grace notes;
  - OCR needs `ukr.traineddata`; without it there is no text at all;
  - the switches `smallHeads/smallBeams/implicitTuplets/fingerings/lyrics=false` gave a few grace notes, but a worse strict and one empty system. The variant without switches stays the main one.
- **DirectML for homr/oemer** wasn't tried. homr hard-codes its providers (CUDA/CoreML); oemer would need `onnxruntime-directml`. Not needed for the time gate.

## Installation without system changes

- Audiveris: `msiexec /a … /qn TARGETDIR=tools\audiveris-5.11.0` (administrative unpack).
  - Checked: no Audiveris in the Uninstall keys, no `C:\Program Files\Audiveris`.
  - The MSI has its own JRE: **Zulu 25.0.3**. A separate JDK wasn't needed.
  - The MSI SHA-256 matches the digest in the GitHub release `Audiveris/audiveris` 5.11.0.
- `APPDATA`/`LOCALAPPDATA` for Audiveris redirected to `tools/`.
- tessdata `eng` + `ukr` — from `github.com/tesseract-ocr/tessdata`.
- Disk:
  - `tools/` 319 MB: Audiveris 163, MSI 82 (can be deleted), tessdata 35 + a copy 35;
  - the venvs from M0.0 (579 + 370 MB) were reused;
  - ≈2.7 MB of text in git (MusicXML, JSON, logs).

## What's left

- **Final accuracy**, once the proofread reference exists (M−1.3):
  ```
  cd spikes/omr-compare; PY=../omr-browser/.venv/Scripts/python.exe
  REF=../../.claude/new-feature-planning/bandura-visual-prd/inputs/reference/pro-supruna-bandura.musicxml
  for e in audiveris audiveris-sw homr homr-sys; do $PY -I compare.py score --ref $REF --engine out/$e --pages 1-3 --json out/final-$e.json; done
  $PY -I compare.py score --ref $REF --engine out/oemer --pair --pages 1-3 --json out/final-oemer.json
  ```
- M0.3: decision on the gate and the engine.

# Plan for responding to the objections

Status: **approved** · 2026-11-09 · Answers Q-A…Q-F — in [final-plan.md](final-plan.md) · Objections: [critic-objections.md](critic-objections.md) · Architecture: [architecture.md](architecture.md)

Checked manually: the scans in [inputs/scans/](inputs/scans/) are 904×1280 and 842×1280 px (O13 confirmed); there are no barlines in the systems (O1); the "[" brackets with "л.р." (left hand) cover part of a chord (O5).

| # | Position | What changes | User decision |
|---|---|---|---|
| O1 | ✅ accepted | `Score.systems[]` (page, line, bbox) instead of mandatory measures; loop — selection on the piano-roll or a system; metronome — only ♩ beats; import tolerates a missing `<time>` | Q-A |
| O2 | ✅ accepted | S1 compares oemer, homr, Audiveris on the reference; the OMR tempo is entered by the user at import | — |
| O3 | ✅ accepted | We record the go/no-go threshold before S1; not met — straight to Tauri | Q-C |
| O4 | ✅ accepted | New stage M−1: reference MusicXML of the bandura part of "Pro Supruna" (hands as text). S1 reference, M1 fixture, octave check | Q-B |
| O5 | ✅ accepted | `Note.hand` at note level; import rule "notes under a bracket [ — the hand from the mark"; `HandMark` only as an editor gesture. Fix PRD §3a: "applies until the next one" does not cover brackets | — |
| O6 | ✅ accepted | Staff roles by layout (pair under the curly brace = bandura), confirmation on the system thumbnail; the voice staff is masked before OMR; page merging at the `Score` level by systems | — |
| O7 | ✅ accepted | System boundaries are staff sync points; alignment by notehead x-coordinates if OMR provides them; editor operations "shift further", "align with the other staff" | — |
| O8 | ✅ accepted | The recognizer also returns `{noteId → page, bbox}`: a click on a note ↔ highlight on the scan; operations for typical OMR errors; fallback — round trip through MuseScore | Q-E |
| O9 | ✅ accepted | Ties are merged on import; `buildTimeline` deduplicates (string, tOn) and truncates the previous event on the same string; unit tests | — |
| O10 | ✅ accepted | `graceGroup` + `graceIndex`; the k-th of n — (n−k)·Δ before the main note, Δ = min(60 ms, gap / n). Replaces D2 | Q-F |
| O11 | ✅ accepted | `score_versions` table (append-only) = history + restore; `pg_dump` via the session pooler — second layer; restore test — an M2 acceptance criterion | Q-D |
| O12 | ✅ accepted | Server `rev`, `updated_at = now()`, `deleted_at`; RPC `save_score(id, base_rev, doc)` with conflict detection | — |
| O13 | ✅ accepted | S1 only on original photos at full resolution; the UI measures line spacing (warning < ~15 px); advice to photograph the page flat | original photos needed |
| O14 | ✅ accepted | Plucks are scheduled in an AudioWorklet from the event list; highlighting is drawn outside React; latency calibration slider; slow-mo capture check — an M1 criterion | — |
| O15 | ✅ accepted | N strings in the preset; `mapPitch` by MIDI number; `Note.stringOverride?`; repeats unrolled on import; hands exported as `<words>` | — |
| O16 | ✅ accepted | After M1 — a thin end-to-end slice "OMR → import → play" without the editor | — |

Stage order — in [final-plan.md](final-plan.md).

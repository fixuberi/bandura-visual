# Architecture — Bandura Visual (v0.8)

Status: **approved** (v0.3 — desktop on Electron, Q1) · v0.4 — recording of my playing → notes (F15): decision Q13 approved, implementation details **proposed** until S3 · 2026-11-09 · v0.5 — voice track (F16, Q14): **proposed** · 2026-11-12 · v0.6 — piano-roll editing (M3a, D16/D18): **proposed** · 2026-11-12 · v0.7 — link to the scan and rhythm repair (M3b, D19/D20): **proposed** · 2026-11-12 · v0.8 — recording → notes (MR.3, D11/D21): **proposed** · 2026-11-22 · Basis: [prd.md](prd.md) (approved) · Accounted for: [critic-objections.md](critic-objections.md) via [objections-plan.md](objections-plan.md)

## 1. PRD feasibility check

| MVP part | Built with | Feasibility |
|---|---|---|
| Bandura, piano-roll, player, synthesis | SVG + Web Audio (AudioWorklet, Karplus-Strong) | ✅ |
| MusicXML / MIDI | own MusicXML parser (DOMParser), `@tonejs/midi` | ✅ |
| Saving | IndexedDB (Dexie) + Supabase Free + versions + nightly dump | ✅ |
| **OMR** | natively in a separate process: homr (Python, ≈9 s/page), Audiveris (Java 25, own JRE), oemer (Python) | ✅ all three run ([spike M0.0](../../../spikes/omr-browser/REPORT.md)); only the accuracy on our scores is unknown → **S1 on the reference** |
| Recording my playing (MVP, F15) | microphone in renderer (getUserMedia + AudioWorklet → WAV); recognition — 21-string templates from calibration + NNLS (S3, D11), TS in a Web Worker | ✅ MR.3: «Акорди» (Chords) 81.5% strict, ≈ 1.4 s/min |
| Audio (v1) | Demucs + Basic Pitch natively (Python) | ✅ components exist, quality — S2 |
| Packaging | Electron + electron-builder; Python environment and JRE next to the app, models downloaded later | ✅, size — see PRD §8 |

**Gate S1:** ≤ 3 min per page and ≥ 70% of notes with correct pitch and start order within a system (compared with the reference). We pick the most accurate engine that passes the threshold. The AGPL license (homr, Audiveris) is acceptable — the app is personal (D6).

## 2. Modules

Electron processes:

- **renderer** — Angular (`src/app/`) + core in plain TypeScript (`src/core/`). Web Audio and highlighting run here.
- **main** (`electron/`) — window, files, launching the recognition engines as child processes. The renderer talks to main only through a narrow API in preload (`contextIsolation`, no Node in the renderer).
- **engines** (`engines/`) — Python (homr / oemer, later Demucs + Basic Pitch) and Java (Audiveris). Input — page files, output — MusicXML + Audiveris project `.omr` (head bounds, D19).

Every module is deep: small surface, lots of behaviour inside.

| Module | Question | Public surface |
|---|---|---|
| `core/instrument/` | Which strings exist and which string plays this note / frequency? | `Instrument`, `mapPitch(midi)`, `mapFrequency(hz)` |
| `core/score/` | What is a composition and where does it come from? | `Score`, `importMusicXml`, `importMidi`, `exportMusicXml`, `exportMidi`; edits — `core/score/edit`: `applyEdit(score, edit, instrument) → Score` (and OMR rhythm repair: `shift-rest`, `align`, M3b) |
| `core/timeline/` | When and which string to pluck? | `buildTimeline(score, instrument) → Timeline` (bandura strings + `melody` — voice notes without strings); back for the editor — `snapSeconds` (second → system grid point) |
| `core/playback/` | How does it sound and how does time flow? | `Transport` (play/pause/seek/tempo/loop, `now()`); synthesis and scheduling — in AudioWorklet; F16: voice as flute, `setVoiceEnabled(on)`; F15: recording track alongside the synthesis (`setReference(audio)`, mix recording / synthesis / both) |
| `core/recognition/` | How to get notes from a scan / audio? | `scoreFromScan(pages: {musicXml, omrSheet, image}[]) → Score` with `Note.scanBox` (note-boxes/; Audiveris itself — in main, preload `recognizeScan`); `core/recognition/recording`: `calibrateStrings(pcm, rate, instrument)` → calibration (Hz + spectrum of each string), `transcribeRecording(pcm, rate, calibration) → Score` (F15, method B S3, D11/D21); `transcribeAudio` — v1 |
| `core/recording/` | How to record playing? | `startRecording(device) → {level, stop(): Recording}`; Recording = PCM + sampleRate → WAV into a local folder (via preload) |
| `electron/` | How does the app live on the computer? | main process: window, preload API (`recognizeScan`, file dialogs), launching engines, progress |
| `engines/` | Which engine recognizes and how to launch it? | Audiveris CLI: page → MusicXML + `.omr` (main extracts `sheet#1.xml`); engine choice — per S1 / M0.3 |
| `core/library/` | Where do compositions live and how are they kept from getting lost? | `openLibrary() → Library`: list / get / create / save / snapshot / history / restoreVersion / rename / trash / purge / pages; string calibration (`saveCalibration` / `latestCalibration`, MR.3); locally on Dexie (M2b-L), sync (M2b) — inside, on top of the same fields |
| `app/` (Angular) | What does the user see? | `BanduraView`, `PianoRoll` (viewing and editing), `ScanViewer`, import screens |

Dependencies go one way: `recognition → score → timeline → playback → app`. `instrument` is used by `timeline` and `app`. The core knows nothing about Electron — `recognition` gets the API via an interface, so the core can still be tested without the shell.

## 3. Data model

```mermaid
classDiagram
  class Instrument {
    id
    name
    strings: StringDef[]  // N, from preset
    mapPitch(midi) StringDef?
    mapFrequency(hz) StringDef?
  }
  class StringDef {
    id
    order
    group: bunty|pidbasky|prystrunky
    name: "D"
    writtenMidi: 62  // D4
    hz: 244
    geometry: Line
  }
  class Score {
    id
    title
    tempoBpm  // for OMR the user enters it
    timeSigs?: TimeSig[]  // optional
    systems: System[]
    parts: Part[]
    source: musicxml|midi|omr|recording|audio
    rev  // server version
  }
  class System {
    index
    page
    start: Fraction
    end: Fraction
  }
  class Part {
    id
    role: voice|bandura
  }
  class Note {
    id
    partId
    staff: treble|bass
    voice
    pitchMidi
    spelling  // D, B♭ — for export
    start: Fraction  // in quarters
    duration: Fraction
    grace?: group, index
    tuplet?: ratio
    stringOverride?
    scanBox?: page, bbox
  }
  class Timeline {
    events: StringEvent[]
    melody: MelodyEvent[]  // F16, voice
    missing: Note[]
    systemTimes: sec[]
    duration
  }
  class StringEvent {
    stringId
    noteId
    tOn: sec  // at 100% tempo
    tOff: sec
    grace: bool
  }
  class MelodyEvent {
    noteId
    pitchMidi
    tOn: sec
    tOff: sec
  }
  Instrument "1" *-- "N" StringDef
  Score "1" *-- "*" System
  Score "1" *-- "*" Part
  Score "1" *-- "*" Note
  Timeline "1" *-- "*" StringEvent
  Timeline "1" *-- "*" MelodyEvent
  Timeline ..> Score : built from
  Timeline ..> Instrument : built from
```

Rules:

- **Time in Score is musical** (fractions of a quarter). Seconds — only in Timeline. Changing the tempo 25–150% does not rebuild the Timeline.
- **Measures are optional** (O1). The structural unit is the **system** (a line of notes). A loop is a selected range on the piano-roll or a system. The metronome — ♩ beats.
- **Systems are sync points** (O7): staves within a system are aligned to the same length, the error does not carry further.
- **Note → string** by the MIDI number of the written note (O15); `stringOverride` overrides. No string → `missing`.
- ~~**Hand is a note property** (O5).~~ **Removed 2026-12-14 (D22, story BV-01):** Score, Timeline and edits have no hand; MusicXML hand words are ignored on import and not written. Original rule: Import: notes under a bracket «[» with a mark get its hand; text marks from MusicXML (`<words>пр.р.</words>`; «пр.р.» = right hand) — until the next mark on the staff. No data → no hand colour. Export — as `<words>`.
- **Ties** are merged on import into a single note (O9). **Repeats and volta endings** are expanded on import — Score is linear (O15).
- **Grace notes** (O10): the k-th of n in a group sounds (n−k)·Δ before the main note, Δ = min(60 ms, gap to the previous / n); the main note — on the beat.
- **Edits (M3a, D16/D18):** pure functions Score → Score; time — fractions on the system grid (from its start); shift — within its own system; extending a note past the system edge extends the system and shifts the following ones (system = longest staff); new string → its written pitch, `stringOverride` is cleared; undo — a stack of whole Scores in app. *(proposed)*
- **Note boxes (M3b, D19):** `scanBox` = page + head bounds in pixels of the saved PNG. Source: heads and bounds — from Audiveris `.omr`; which head belongs to which note — staff (system → part → staff), position on the staff (pitch + clef) and x from MusicXML (default-x). A tie — the box of the first head. *(proposed)*
- **OMR rhythm repair (M3b, D20):** «Зсунути далі» (Shift later) — the staff from the note on moves by a grid step, the previous note takes the difference; «Вирівняти з іншим станом» (Align with another staff) — heads one above the other → same start, durations between them are kept. Both are `applyEdit` edits within a system (it grows per D18). After a scan import all systems are aligned (an edit with undo). *(proposed)*
- **Duplicates:** `buildTimeline` merges identical (string, tOn) and trims the tOff of the previous event on the same string (O9).
- **Voice** (`role: voice`, F16) goes into `Timeline.melody`: no strings, no `missing`, same seconds and systems. Sounds as a flute (synthesis in the same AudioWorklet) in the bandura tuning (D14: written note → nearest string + remaining semitones); can be turned off without rebuilding the Timeline. Scan: the top staff of a system of three — voice, the two lower — bandura. *(proposed)*
- **Recording my playing (F15) — in free time** (Q13b): `source: recording`, tempo 60 (1 quarter = 1 s), starts — seconds to ms precision, no measures, one system for the whole recording; a note lasts until the next pluck of the string, ≤ 2 s. Tempo 25–150% and loop work; the metronome is turned off on load. Calibration (Hz + spectra, versioned) — separate from the preset, in the library; the link to the audio file — in the composition row (D21). *(proposed)*
- **The recording track** sounds only at 100% tempo; at any other tempo — synthesis only (no pitch shift). *(proposed)*

## 4. Sequences

### 4.1 Playback and synchronization

```mermaid
sequenceDiagram
  actor U as User
  participant T as Transport
  participant W as AudioWorklet (scheduler + synthesis)
  participant V as Highlighting (rAF, outside Angular)
  U->>T: play(tempo 70%, loop = selection)
  T->>W: Timeline events + tempo + start point (postMessage)
  W->>W: plucks with sample accuracy
  loop every frame
    V->>T: now() = currentTime − outputLatency − calibration
    V->>V: SVG: «now» / «next» (direct attribute changes)
  end
  U->>T: seek / pause / tempo change → new message to W
```

A single clock — `AudioContext.currentTime`. A latency calibration slider (Bluetooth headphones 150–250 ms). M1 criterion: check by slow-motion capture of screen and sound, discrepancy < 30 ms on a wired output.

### 4.2 Score scan → composition

```mermaid
sequenceDiagram
  actor U as User
  participant UI as Scan import
  participant R as OMR engine (child process via main)
  participant P as core/score
  participant E as PianoRoll editor + ScanViewer
  participant L as Library
  U->>UI: photos of pages at full resolution
  UI->>U: crop by 4 corners, page order
  UI->>U: warning if staff-line spacing < ~15 px
  UI->>U: system thumbnails — confirm staff roles (a pair under a bracket = bandura)
  UI->>R: pages (downscaled to ≈ 8.5 Mpixel; voice is not masked, D13)
  R-->>UI: MusicXML + .omr sheet (head bounds) + PNG per page
  UI->>P: merge by systems → Score, tempo from the user
  P->>P: note boxes (scanBox) → staff alignment within a system by head x (D20, edit with undo)
  UI->>E: Score + scans
  U->>E: edit (click on a note ↔ highlight on the scan), grace notes
  opt complex rhythm
    E->>U: export MusicXML → MuseScore → import back
  end
  E->>L: save(score)
```

The OMR engine (homr / Audiveris / oemer) is determined by S1; the `recognizeScan` interface is the same.

### 4.4 Recording my playing → notes (F15)

```mermaid
sequenceDiagram
  actor U as User
  participant RC as core/recording (renderer)
  participant M as main (Electron)
  participant TR as Web Worker: core/recognition/recording
  participant L as Library
  participant T as Transport
  U->>RC: «Записати» (microphone choice, level)
  RC->>RC: getUserMedia → AudioWorklet → PCM
  U->>RC: «Стоп»
  RC->>M: WAV → local folder (preload)
  opt once: «Калібрування» (strings 1 → 21)
    RC->>TR: PCM → calibrateStrings
    TR-->>RC: Hz + spectra (checks) → L: saveCalibration
  end
  U->>RC: «Розпізнати» / «Відкрити запис…» (main: dialog → bytes + path)
  RC->>TR: PCM + active calibration
  TR-->>RC: Score (free time, source: recording)
  RC->>L: create(score, {recording: file})
  RC->>T: load(Timeline) (MR.4: + setReference(recording))
  U->>T: play: synthesis / recording / both, string highlighting
```

UI labels in the diagram: «Записати» (Record), «Стоп» (Stop), «Калібрування» (Calibration), «Розпізнати» (Recognize), «Відкрити запис…» (Open recording…).

The recording stays local (Q11d); only the notes go to the cloud, when M2 arrives.

### 4.3 Saving, sync, backups

Locally first (D15, M2b-L): IndexedDB in the renderer — `compositions` (doc = `scoreToJson`, schemaVersion 1; `rev` — local change counter; `deletedAt` — trash; `contentHash`), `versions` (append-only: on creation, `save` — no more than once per 5 min, «Зберегти версію» (Save version), before edits, before restore), `scanPages` (PNGs that Audiveris saw). The cloud below — M2a/M2b on top of these fields.

```mermaid
sequenceDiagram
  participant A as App
  participant I as IndexedDB
  participant Q as Outbox
  participant SB as Supabase
  participant GH as GitHub Actions
  A->>I: save(score)
  A->>Q: change (base_rev)
  Q->>SB: rpc save_score(id, base_rev, doc)
  alt base_rev = rev
    SB->>SB: update compositions, rev = nextval, insert score_versions
    SB-->>Q: new rev
  else conflict
    SB-->>Q: conflict + server version
    Q->>I: keep both (a "conflict" copy)
  end
  A->>SB: pull: rev > lastRev (together with deleted_at)
  GH->>SB: nightly pg_dump via session pooler → private artifact
```

- `compositions(id, title, doc jsonb, rev, updated_at = now(), deleted_at)`, `score_versions(id, composition_id, rev, doc, created_at)` — rows are append-only; RLS "owner only".
- Restore: any version from `score_versions` in the UI; full — from the dump. A restore test is an M2 acceptance criterion.

## 5. Technologies

TypeScript · Angular (standalone, signals, zoneless) · Electron + electron-builder · Web Audio + AudioWorklet · Dexie (IndexedDB in the renderer) · Supabase (Postgres, Auth, RLS, RPC) · GitHub Actions · OMR engines as child processes (Python / Java, per S1) · core unit tests — the Angular CLI default test runner.

## 6. Milestones

See [final-plan.md](final-plan.md).

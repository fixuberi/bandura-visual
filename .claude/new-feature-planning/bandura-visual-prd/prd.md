# PRD — Bandura Visual (v1.3)

Status: **approved** · 2026-11-08 · v1.1 (2026-11-09): platform is desktop only (Electron), Q1 · v1.2 (2026-11-09): recording my playing → notes in the MVP, F15 / Q13 · v1.3 (2026-11-12): voice track, F16 / Q14
Changes of 2026-12-12 (hands removed, new priorities F2/F11/F12/F13/F14): [plan v2](../v2-redesign-and-replan/plan.md)
Inputs: [inputs/bandura-narodna-drawing.jpg](inputs/bandura-narodna-drawing.jpg), scans of "Pro Supruna" — [inputs/scans/](inputs/scans/)

## 1. Vision

A desktop app (Electron) for learning pieces on the old-style bandura. The piece is played out on an image of the bandura: at the right moment the strings to be plucked light up. The bandura has no fretboard — each string gives one pitch, so the task reduces to "note → string → point in time".

Three ways to get a piece:

1. **Scan of paper sheet music** → recognition (OMR) → editing → visualization.
2. **Notation file** (MusicXML / MIDI) → visualization.
3. **"Bandura + voice" audio** → voice separation → bandura note recognition → editing → visualization.

All paths converge into one internal piece model — the player and the visualization know nothing about the source.

## 2. Users

- Beginner / self-taught bandurist: wants to learn a song without reading notes.
- Bandurist with paper sheet music: wants to turn it into an interactive visualization.
- Bandurist with a recording: wants to work out the bandura part from a kobzar's recording.

## 3. Instrument model

Preset "my bandura" — 21 strings, measured frequencies (Q2a). The "sounds as" column is computed relative to A4 = 440 Hz.

Layout (Q2b): **bunty** (bass strings, 1–5) run along the neck; **pidbasky** (sub-bass strings, 6–7) are on the body in front of the prystrunky; **prystrunky** (treble strings, 8–21) are on the body.

| # | Group | Name | Written note | Hz | Sounds as | Deviation, cents |
|---|---|---|---|---|---|---|
| 1 | bunty | D | D2 | 59–60 | B1 | −64 |
| 2 | bunty | G | G2 | 82 | E2 | −9 |
| 3 | bunty | A | A2 | 91 | F#2 | −28 |
| 4 | bunty | d | D3 | 121 | B2 | −35 |
| 5 | bunty | g | G3 | 162 | E3 | −30 |
| 6 | pidbasky | a | A3 | 182 | F#3 | −28 |
| 7 | pidbasky | d | D4 | 244 | B3 | −21 |
| 8 | prystrunky | e | E4 | 273 | C#4 | −26 |
| 9 | prystrunky | f | F4 | 292 | D4 | −10 |
| 10 | prystrunky | g | G4 | 326 | E4 | −19 |
| 11 | prystrunky | a | A4 | 368 | F#4 | −9 |
| 12 | prystrunky | B♭ | B♭4 | 390 | G4 | −9 |
| 13 | prystrunky | c | C5 | 435 | A4 | −20 |
| 14 | prystrunky | d | D5 | 489–492 | B4 | −12 |
| 15 | prystrunky | e | E5 | 550 | C#5 | −14 |
| 16 | prystrunky | f | F5 | 582 | D5 | −16 |
| 17 | prystrunky | g | G5 | 657 | E5 | −6 |
| 18 | prystrunky | a | A5 | 733 | F#5 | −16 |
| 19 | prystrunky | B♭ | B♭5 | 780 | G5 | −9 |
| 20 | prystrunky | c | C6 | 870 | A5 | −20 |
| 21 | prystrunky | d | D6 | 980 | B5 | −14 |

What follows from this:

- The scale from D: D E F G A B♭ C — natural D minor. Intervals between neighbouring strings match this tuning (accuracy ±15 cents).
- Relative to concert pitch the instrument sounds **a minor third below the names** ("D" sounds as B) and another 10–35 cents lower. So string names are nominal, and the real pitch is separate.
- Therefore each string in the config has two pitches: the **written note** (for notation) and the **frequency** (for audio, tuner, synthesis).
  - Notes (scan / file) → the string whose written note matches the written one (Q2g: we play what is written, no recalculation). Octaves of the written notes are a proposal, "a minor third above the real sound"; we check it on the first recognized piece.
  - In this preset each written note corresponds to exactly one string — no duplicates.
  - Audio → string by nearest frequency (tolerance ±50 cents).
- The drawing is the shape from the blueprint, but with the 21 strings of your bandura (Q2d). The instrument is **data** (id, group, name, Hz, geometry on the image); another bandura = another preset.
- Synthesis in the player sounds at the real string frequencies (Q2e) — you can play along with the app.

## 3a. What the scans showed ("Pro Supruna", 3 pages)

| What is in the notes | Consequence for the app |
|---|---|
| A system of 3 staves: voice (with text), prystrunky (treble clef), basses (bass clef) | The voice is a separate track (F16): it lights no strings, sounds as a sopilka (flute), can be switched off; the two lower staves are the bandura part. The staff hints at the string group, but the string is determined by the note's pitch |
| Key signature — one flat (B♭), ♩ = 80 | Matches the bandura tuning (D minor with B♭) → a strong argument for "note = string name" (Q2g); tempo is taken from the notes |
| Grace notes (small notes), triplets, quintuplets, chords of 3–4 notes | Score and Timeline must support grace notes (a short strike before the main note) and triplets/quintuplets; so must the editor |
| Marks "пр.р." / "л.р." (right hand / left hand; hands cross: "л.р." occurs on the prystrunky staff, "пр.р." on the basses) | We show the hand when the mark is present (Q6a). Hand is a note property: a bracket "[" with a mark covers part of a chord, a text mark applies until the next one; OMR probably won't recognize the text → the editor can mark the hand for a fragment |
| Grouping brackets, fingering (digits), "simile", fermatas, curved lines | No effect on pitch and time — ignored |
| Several pages | The piece is assembled from several scans in the right order |
| Phone photos: perspective, page curvature of the book, a finger in the frame | Before OMR — cropping, perspective correction; the model must be robust to photos (oemer was trained on photos — verify in S1) |

## 4. Key scenarios

1. I photograph/scan a page of notes → the app recognizes the notes → I fix errors in the editor → Play → strings light up in time, synthesis sounds.
2. I open MusicXML/MIDI → Play.
3. I slow the tempo to 50%, loop a fragment (selection on the piano-roll or a line of notes), repeat.
4. I see a warning: "3 notes do not exist on your bandura" — these notes are marked on the timeline, the piece is not changed.
5. I load a "bandura + voice" recording → the voice is discarded → I see the spectrogram and the recognized bandura notes → I fix → I play.
6. I record my playing on the bandura right in the app → I get notes → I play them with string highlighting, like a demo → I compare the synthesis with the recording.
7. I open the app on another device — my pieces are there (server + backups).

## 5. Features

Priority: **MVP** — first release · **v1** — next · **later** — ideas.

| # | Feature | Description | Priority |
|---|---|---|---|
| F1 | Bandura visualization | Linear vector stylization after the blueprint; each string is an object with states (inactive / now / next) | MVP |
| F2 | Instrument config | Tuning, number of strings, pitches; "per blueprint" preset | MVP (preset), v1 (editor) |
| F3 | Notation file import | MusicXML, MIDI | MVP |
| F4 | Sheet scan → notes (OMR) | Several photos/scans of pages → cropping and alignment → recognition on the client → MusicXML; bandura part + voice as a separate track (F16); hand marks if OMR recognizes them; scan next to the result | MVP |
| F5 | Note→string mapping | Find the string for each note; missing notes — only a warning and a mark, no changes to the piece; choice between duplicates (bass vs prystrunka of the same pitch) | MVP |
| F6 | Player | Play/pause, seek, tempo 25–150%, fragment loop (selection / line of notes — the notes may have no measures), beat metronome, "plucked" string synthesis | MVP |
| F7 | Highlighting | Current strings + upcoming (anticipation), sounding duration; hand colour if the notes have "пр.р." / "л.р." | MVP |
| F8 | Timeline | Piano-roll under the bandura, a row = a bandura string; synchronized with the player | MVP |
| F9 | Note editor | Fixing recognized notes (OMR / audio) and manual entry: add, delete, shift a note, change duration, grace notes, triplets; mark the hand for a fragment | MVP |
| F10 | Library and saving | Pieces locally + sync with the cloud; automatic DB backups; single user; MusicXML/MIDI export | MVP |
| F15 | Recording my playing → notes | Microphone recording in the app (bandura only) or a WAV file → string recognition → a piece in free time, as played; playback with highlighting and synthesis; comparison: recording next to synthesis + spectrogram | MVP |
| F16 | Voice track | The voice melody from the notes (scan, MusicXML) is stored with the piece; on screen — a separate strip above the piano-roll; sounds as a sopilka (synthesis); the «Голос» (Voice) checkbox switches it on / off together with the bandura. Lights no strings | MVP |
| F11 | Audio → notes (kobzar recording, bandura + voice) | Voice separation (discarded), spectrogram, polyphonic pitch recognition, quantization to a grid | v1 |
| F12 | Tuner | Tuning each string via the microphone | v1 |
| F13 | Practice mode | The microphone listens to the playing: wait-mode, accuracy score | later |
| F14 | Sharing | Link to a piece, exercise sets | later |

## 6. Architecture (high level)

Desktop app: UI and core — Angular in Electron; recognizers (OMR, later audio) — native processes on the same computer. The cloud only stores finished notes. Details — [architecture.md](architecture.md).

```
──────────────────────── Desktop (Electron) ────────────────────────
Sheet scan ─► OMR (native process) ─► MusicXML ─┐
MusicXML/MIDI ──────────────────────────────────┼─► Score ─► Editor ─► Timeline ─► Player ─► Bandura + piano-roll + sound
My playing recording ─► String recognition ─────┤   (MVP, F15)
Audio ─► Voice separation ─► Transcription ─────┘   (v1, native)
                         ▲ local copy
───────────────────────────┼────────────────────────────────────────
Cloud (Supabase): DB of finished notes · versions · nightly backup · single-user login
```

## 7. Non-functional requirements

- Desktop only (Electron). UI in Ukrainian only.
- Recognition and playback work offline; the cloud is needed only for sync.
- Highlight and sound synchronization — latency < 30 ms.
- No data loss: local copy + cloud + automatic backups with verified restore.
- Form factor — computer / laptop; tablet is not supported.

## 8. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| OMR does not recognize the text marks "пр.р." / "л.р." | Hands have to be set manually | "Hand for fragment" tool in the editor |
| Octaves of the written notes in the preset are determined incorrectly | Many false "notes that don't exist" | Check on "Pro Supruna"; octaves are preset data, changeable without code |
| OMR reads old/unclear scans badly | Many manual fixes | Spike S1 on your scans; editor with the scan next to it |
| Installer size (Python, Java, models) | Heavy installation | Models are downloaded at first recognition; only the chosen engine |
| Polyphonic transcription of "bandura + voice" is inaccurate | F11 gives "noise" | Voice separation; bandura tuning as a pitch filter; editor |
| String overtones confuse recognition | False notes | Manual correction; tuning-based filter |
| Chromatic notes on a diatonic instrument | The piece can't be played as is | Warning + mark (Q5) |
| Data loss | Loss of work | Backups from the first release, restore test |
| Copyright on recordings and notes | Legal | Single user, data private; sharing — only later |

## 9. Out of MVP scope

Transcription of "bandura + voice" recordings (v1; bandura-only recording — in the MVP, F15), tuner (v1), practice mode (later), fingering (not needed), multilingual support (not needed), multiple users (not needed).

## 10. Success metrics

- From loading a notation file to first playback — < 1 min.
- Sheet scan → a piece ready to play — < 10 min including fixes.
- Recording my playing (MVP): ≥ 80% of notes — correct string and start ±50 ms — on the "Chords" exercise, before manual correction.
- Audio (v1): ≥ 80% of the bandura part's notes recognized correctly before manual correction.

## 11. Decisions

| # | Question | Answer |
|---|---|---|
| Q1 | Platform | ~~Web~~ → **desktop only, Electron** (2026-11-09: more development capabilities; no tablet needed) |
| Q2 | Tuning | Config + preset |
| Q2a | Preset | Your bandura: 5 bunty + 2 pidbasky + 14 prystrunky, frequencies — section 3 |
| Q2b | Layout | Bunty (5) — along the neck; pidbasky — on the body in front of the prystrunky |
| Q2c | Paper notation | Ordinary note symbols on a five-line staff (clarified in Q2g) |
| Q2d | Drawing | Shape from the blueprint, 21 strings of your bandura |
| Q2e | Synthesis | Real frequencies of your bandura |
| Q3 | Source of notes | Printed paper notes → scans (OMR) |
| Q3a | OMR in the first release | Yes, MVP |
| Q3b | Notation on the scans | Ordinary five-line staff |
| Q4 | What is in the audio | Bandura + voice |
| Q5 | Notes that are not on the bandura | Warning only |
| Q6 | Showing hands | Only when the notes have "пр.р." / "л.р." (clarified in Q6a) |
| Q7 | Visual style | Blueprint stylization |
| Q8 | Under the bandura | Piano-roll by strings |
| Q9 | Practice mode | Later |
| Q10 | Language | Ukrainian only |
| Q11 | Saving | Local + server and DB backups from the start |
| Q11a | Users | Only you |
| Q11b | Hosting | Cloud |
| P1 | Where processing happens | On the client; cloud — storage and backups only |
| Q11c | Cloud provider | Supabase |
| Q11d | What to store in the cloud | Only finished notes; scans and audio stay local |
| Q12 | Audio: what to visualize | Only the bandura part |
| Q2g | Note → string | We play the note as written; no more complex system for now. Octaves of the written notes — a proposal in section 3 |
| Q6a | Hands from the notes | We show them when "пр.р." / "л.р." are present |
| Q13 | Recording my playing → notes | MVP, ahead of OMR (2026-11-09) |
| Q13a | What sounds during recording | Bandura only |
| Q13b | Recording rhythm | Free, as played: no metronome and no grid |
| Q13c | Result | Comparison with the recording: recording next to synthesis, spectrogram |
| Q14 | Voice from the notes | Not discarded: a separate track, switched by a checkbox (2026-11-12) |
| Q14a | Where on screen | A strip above the piano-roll with its own pitch axis, same time and cursor |
| Q14b | Voice note colour | Green #2f8a57 |
| Q14c | Timbre | Sopilka (synthesis, no samples) |
| Q14d | When | Right after M1.5 |
| Q2f | Scans for S1 | "Pro Supruna": the whole piece, 7 pages, ≈900 dpi — [inputs/scans/pro-supruna/](inputs/scans/pro-supruna/); reference — pp. 1–3 |

## 12. Open questions

None. Next — [architecture.md](architecture.md).

## 13. Spikes

| # | What to check | Why |
|---|---|---|
| S1 | **First.** OMR on [inputs/scans/pro-supruna/](inputs/scans/pro-supruna/) (bandura part; time — 7 pages, accuracy — pp. 1–3): natively: homr, Audiveris, oemer — compared against the quality reference. Share of correct notes, time per page | Whether the MVP stays a pure web app or a desktop shell is needed |
| S3 | Recognition of a bandura-only recording: Basic Pitch vs string templates (calibration: pluck of each string) on the "Chords" exercise | The method and where it works for F15 (MVP) |
| S2 | Voice separation (Demucs) + Basic Pitch natively on a "bandura + voice" recording | Quality and speed of F11 (v1) |

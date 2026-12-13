# "Pro Supruna" — draft of the bandura part (pp. 1–3): notes for proofreading

File: [pro-supruna-bandura.draft.musicxml](pro-supruna-bandura.draft.musicxml). Manual transcription from the scans `inputs/scans/pro-supruna/супрун 1–3.png`, 2 passes (the second — a check against fresh crops). Voice and text were not transferred.

## Conventions

| What | How it is done |
|---|---|
| Measures | 1 measure = 1 system (12 measures). Hidden time signature `N/16` = system length; `<print new-system/new-page>` at the start of systems/pages. In MuseScore: one long measure per line, a barline only at the end of the system. |
| Divisions | 480 per quarter (covers 3:2, 5:4, 3:4, 32nds). Tempo ♩=80 (`<sound tempo="80"/>`). Key −1. |
| Voices | Treble: voice 1 = stems up, 2 = down. Bass: 5 = up, 6 = down, 7 (only m.8). Gaps — `<forward>`, visible rests — as printed. I did not write `<beam>` (MuseScore groups by itself). |
| Accidentals | There are no accidentals on pp. 1–3: all notes are diatonic, B = B♭ from the key signature. |
| Grace notes | None on pp. 1–3: the "small notes" turned out on inspection to be 1/16 or 1/8 rests before A3. |
| Hands | `<words>пр.р./л.р.</words>` (right hand / left hand) where there is a text mark without a bracket. Marks with a bracket "[" — here, in the table. When on one staff "пр.р." (below) and "л.р." (above) stand at the same time for different voices, one mark is written, the other is in the table. |
| Tie A3 | The figure in the basses "rest 1/16 – A3 1/16 ⌒ A3" (14 places): I read the arc as a tie (A3 sounds once). If it is a phrasing slur — A3 must be struck twice. |
| "3" with a line | An italic "3" above/below a group + a straight line = fingering, not a triplet (m.3 t=2 and t=6 — ordinary 1/8s). Triplets: bold "3" or "⌊3⌋". Exception — m.12 t=3 (see the table). |
| Duplicates | m.1 t=5: A3 both in the treble chord and in the basses — printed that way (Timeline merges into one event). |

## Notes outside the bandura strings

| Where | Note | Comment |
|---|---|---|
| m.2 (p.1, sys.2), bass, t=9 | B♭2 | Clearly on the 2nd line. Strings: A2, D3. |
| m.5 (p.2, sys.1), bass, t=2 | E3 | "л.р. [E3", under it A2 "пр.р.". Possibly D3 or F3. |
| m.11 (p.3, sys.3), bass, t=8 | F2 | No ledger line → F2. All similar cadences have D2 (with a line) → probably D2. |

Importer: 565 notes, 12 systems, 3 without a string (exactly these), hands L=69 / R=496.

## Systems

t — time from the start of the system in quarters. Count — note onsets (tied continuations are not counted).

| Measure | Page/sys. | Length ♩ | Treble/bass | Doubtful places |
|---|---|---|---|---|
| 1 | 1/1 (introduction) | 18 | 49/15 | t=8–10: F4 E4 (1/8, with a beam) F4 D4 — I read the last two as 1/4 (stems to F5 without a beam). t=12: G4 F4 E4 D4 as 1/16. t=14: G4 F4 E4 — triplet (bold "3"). The lower notes of the chords are in a "л.р." bracket + "simile" → the whole lower voice = left hand. Bass t=15: "л.р. [A3 D3]", D2 — right. |
| 2 | 1/2 | 12 | 38/13 | t=2: the "л.р." bracket covers A4 and E4 (not only the lower note). t=10–11: printed A4 1/4 + E4 F4 E4 1/32 — does not fit in the beat; I wrote A4 1/8 + the 32nds as a 3:4 triplet (note order unchanged). Bass t=9: B♭2 + 1/8 rest and A3 1/8 above it. |
| 3 | 1/3 | 12 | 32/18 | Groups "1/8 + four notes" (t=0, 1, 8): the beams merge with the lines, I read 3 beams = 1/32. "л.р." under the staff at the start without a bracket — for the lower D4, E4 (only "пр.р." written). t=4: 1/8 rest, dotted D4 1/4 ("пр.р."). Bass t=4.5 and t=11: "л.р. [A3 D3]", D2 "пр.р."; t=6: "[G3 D3]" + G2. |
| 4 | 1/4 | 12 | 38/11 | t=8.5: 1/16 triplet G4 F4 E4 (bracket "3"). t=9: D4 1/4 (the stem is not joined to the beam). t=10.5: six 1/16 D4/G4 with "л.р." (mark written). Bass t=9: "пр.р. [A3 D3]" + D2. |
| 5 | 2/1 | 11 | 33/15 | Start: "пр.р." under E4 and "л.р." under A4 → written R, then L — the whole rest of the treble staff of the system becomes L. Doubtful, to be checked. t=4, 5: lower D4 / E4 1/8 in a bracket + 1/8 rests. t=10: "л.р." between the staves — assigned to A3 D4 of the treble staff (may refer to the bass). Bass t=2: E3 (see above). Bass t=0.5: A3 printed 1/4 → a 1/8 gap before t=2. |
| 6 | 2/2 | 11 | 35/11 | t=2: C5 1/8 + lower A4 E4 halves (bracket). t=10: "[" near F4 D4 without text. Bass: "л.р." at the start; t=10 D2 "пр.р.", t=10.5 D3 "л.р.". |
| 7 | 2/3 | 12 | 29/19 | No hand marks (the previous one applies). Bass t=0–2: triplets G2 G3 G2 / G3 G2 G3. Above the last D4 D4 there are "Λ V" signs — ignored. Bass t=8 and t=9: A2 1/4 and A2 1/2 under the same A3 figure. |
| 8 | 2/4 | 12 | 26/13 | t=4: dotted D5 1/4 + lower half A4; t=5.5 C5 1/8. Bass t=8: A2 1/8 + rest; above it rest + A3 1/8. Bass t=11: "[A3 D3]" 1/4 + D2 1/8, also D3 1/8 at t=11.5 (a separate voice 7; D3 is struck twice). |
| 9 | 3/1 | 11.5 | 31/22 | t=5.5: D4 D4 — 1/16. t=8: C5+A4 1/4. t=9: 1/16 triplet of thirds B♭4/G4 A4/F4 G4/E4. t=9.5: C5 1/4 above, A4 G4 F4 E4 1/16 stems down (A4 — a shared notehead, written once, in the lower voice). Bass t=8 and t=9: two empty A2 one quarter apart — the first cannot be a half, written 1/4. Bass: "л.р." above the staff (figures G3/A3/D3) and "пр.р." below it (G2/A2) at t=0 and t=6 — only "пр.р." written. |
| 10 | 3/2 | 11 | 29/11 | t=2–4: C5 B♭4 A4 **F4** (not G4 — to be checked). t=4: chord D5 A4 F4 D4 with dots. t=5.5: the bracket covers A4 and E4; t=6: "[A4 D4]" under D5. |
| 11 | 3/3 | 9 | 14/11 | t=6: dotted A4 1/8 + G4 1/16. Bass: a half rest in the upper voice t=6–8; "л.р." above / "пр.р." below the staff at the start (written "пр.р."). Bass t=8: F2 (see above). |
| 12 | 3/4 | 14 | 41/11 | No hand mark at the start. t=1.5: 1/16 triplet B♭4 A4 G4 (bold "3"). t=3: thirds B♭4/G4 A4/F4 G4/E4 — "3" with a line (looks like fingering), but by timing it is a 1/8 triplet → written as a triplet. t=4–6: A4 1/16 + dotted G4 1/8, F4 1/16 + dotted E4 1/8. t=9: chord **D5+B♭4** / F4 D4 (not D5+A4 as in the neighbours). Bass: G3 1/8 ⌒ G3 1/4 and D3 1/8 ⌒ D3 1/4 — arcs read as ties. |

## Brackets "[" (left hand for part of a chord; not expressed in the file)

- m.1, 2, 4, 6, 8, 10, 12: in the repeated chords C5 A4 / E4 A3 and D5 A4 / F4 D4 (and D5 B♭4 / F4 D4 in m.12) the lower pair is in a "л.р." bracket → L, the upper pair → R. Exceptions: m.2 t=2 and m.10 t=5.5 — the bracket covers A4+E4.
- m.5 t=4, 5: lower D4 / E4 (1/8).
- Bass: m.1 t=15, m.3 t=4.5/6/11, m.4 t=9 (here "пр.р. ["), m.5 t=2/3/9, m.8 t=11, m.9 t=10.5, m.11 t=8 — the upper A3 D3 (G3 D3, E3) in a bracket, the lower low note separate (mostly "пр.р.").

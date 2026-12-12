import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { BanduraView } from './bandura/bandura-view';
import { ChordSheet } from './chord-sheet/chord-sheet';
import { MissingNotes } from './missing-notes/missing-notes';
import { PianoRoll } from './piano-roll/piano-roll';
import { PlayerControls } from './player-controls/player-controls';
import { ScanLink } from './scan-viewer/scan-link';
import { ScanViewer } from './scan-viewer/scan-viewer';

/**
 * The player screen. How the app is put together:
 *
 *   transport/        Transport behind the TRANSPORT token (real Web Audio transport; SilentTransport is the silent alternative, see app.config.ts)
 *                     + FrameClock: the one requestAnimationFrame loop reading transport.now() (O14).
 *   session/          PlayerSession: open file / demo → Score → Timeline → Transport; playback state as signals.
 *   library/          LibrarySession + «Бібліотека» dialog: opened files and scans are saved locally (core/library, IndexedDB);
 *                     the last opened one is reopened on start (main.ts), else the demo; edits autosave (autosave.ts).
 *   editing/          EditSession: fixes to the loaded Score (core/score/edit) — undo/redo, selection, grid, keys;
 *                     reloads the player and autosaves. Used by the piano-roll, the missing-notes panel (M3a), the scan
 *                     panel and scan import (states aligned by notehead x right after recognition, D19).
 *   scan/             ScanImport: «Відкрити скан…» → Audiveris in main (+ .omr sheet) → Score with note boxes → player →
 *                     library (pages kept) → states aligned by notehead x (an undoable edit).
 *   player-controls/  toolbar: files, play, seek, tempo, loop, metronome, voice (+ volume), latency, labels.
 *   recording/        «Запис»: record own playing from a microphone to WAV (core/recording), saved via the Electron preload.
 *                     The take stays in memory for «Розпізнати» / «Калібрувати за цим записом».
 *   transcription/    F15 recording → notes: RecordingRecognizer (entry) — «Калібрування» panel (strings 1 → 21 → Hz + spectra,
 *                     saved in the library, newest active), «Відкрити запис…» / «Розпізнати» → Score (source 'recording') →
 *                     player → library with the audio file reference; the DSP (core/recognition/recording) runs in a Web
 *                     Worker (dsp/), audio files are decoded in audio-file.ts.
 *   bandura/          SVG of the bandura; strings from the preset geometry, highlighted per frame.
 *   piano-roll/       canvas roll per string; click = seek, drag = loop; «Редагувати» → edit notes (piano-roll/edit/)
 *                     and repair Audiveris rhythm («Зсунути далі», «Вирівняти з іншим станом»).
 *   scan-viewer/      «Скан» panel (M3b): stored scan pages with a box per recognized note; ScanLink links it both ways
 *                     with the roll (click ↔ reveal / select + seek), sounding notes light up during playback.
 *   chord-sheet/      reminder of known chords; hover lights their strings (bandura/string-preview.ts).
 *   missing-notes/    «N нот немає на вашій бандурі» + manual string per note (stringOverride).
 *   text/             Ukrainian wording: time, pitch names, plurals.
 *
 * Colours: src/styles/colors.scss only.
 */
@Component({
  selector: 'app-root',
  imports: [PlayerControls, BanduraView, ChordSheet, PianoRoll, MissingNotes, ScanViewer],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly showLabels = signal(true);
  protected readonly scan = inject(ScanLink);
}

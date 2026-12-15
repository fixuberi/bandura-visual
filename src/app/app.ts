import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ConfirmDialog } from './ui/confirm/confirm-dialog';

/**
 * The shell: a left rail (nav icons) + <router-outlet> + the one confirm dialog (ui/confirm). Routes (app.routes.ts, path URLs, start on library):
 *   library → «Бібліотека», composition → «Композиція» (the player screen), instruments → «Інструменти».
 *   PlayerSession & co. are root services, so leaving «Композиція» unloads nothing.
 * How the app is put together:
 *
 *   pages/            one folder per route: library/ (header, «Зараз відкрито», library/shelf or library/trash), composition/ (the player
 *                     screen), instruments/ («Калібрування» + recognizer progress/errors).
 *   transport/        Transport behind the TRANSPORT token (real Web Audio transport; SilentTransport is the silent alternative, see app.config.ts)
 *                     + FrameClock: the one requestAnimationFrame loop reading transport.now() (O14).
 *   session/          PlayerSession: open file / demo → Score → Timeline → Transport; playback state as signals.
 *   library/          LibrarySession: opened files and scans are saved locally (core/library, IndexedDB); the last opened
 *                     one is reopened on start (main.ts), else the demo; edits autosave (autosave.ts). What «Бібліотека»
 *                     shows: shelf/ (scans, files, recordings in columns), trash/, wording.ts.
 *   ui/               shared controls: confirm/ (Confirm.ask → modal <dialog>), menu/ («⋯» on the popover attribute).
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
  imports: [RouterOutlet, RouterLink, RouterLinkActive, ConfirmDialog],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly links = [
    { path: '/library', title: 'Бібліотека', icon: 'M4 4h4v16H4zM10 4h4v16h-4zM16 5.5l3.4-1 3.3 15-3.4 1z' },
    { path: '/composition', title: 'Композиція', icon: 'M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM9 18V5l11-2v12M20 15a3 3 0 1 1-3-3 3 3 0 0 1 3 3z' },
    {
      path: '/instruments',
      title: 'Інструменти',
      icon: 'M12 2.5v8.5M10 3.5h4M6.5 15.5c0-3.5 2.5-5 5.5-5s5.5 1.5 5.5 5-2.5 6-5.5 6-5.5-2.5-5.5-6zM10 14.5l4-.5',
    },
  ] as const;
}

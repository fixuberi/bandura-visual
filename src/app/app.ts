import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { WizardLauncher } from './bandura-wizard/wizard-launcher';
import { OpenDialog } from './open/open-dialog/open-dialog';
import { ConfirmDialog } from './ui/confirm/confirm-dialog';
import { Icon, type IconName } from './ui/icons';
import { RailSlot } from './ui/rail-slot';

/**
 * The shell: a left rail (nav icons, then the current page's own tools from ui/rail-slot) + <router-outlet> + the app-wide dialogs:
 * confirm (ui/confirm) and «Відкрити» (open/). Routes (app.routes.ts, path URLs, start on library):
 *   library → «Бібліотека», composition → «Композиція» (the player screen), instruments → «Інструменти».
 *   PlayerSession & co. are root services, so leaving «Композиція» unloads nothing.
 * How the app is put together:
 *
 *   pages/            one folder per route: library/ (header, «Зараз відкрито», library/shelf or library/trash), instruments/
 *                     (bandura tabs + meta line, strings table, calibration history, the calibration dialog), composition/ (the player screen): rail/ (its rail tools: open,
 *                     play, time + vertical seek per frame, loop, view, ✎, «Запис»), piece-header/ (title, source + «грає на «…»», progress,
 *                     errors), sound-bar/ («Звук»), edit-bar/ (the roll's edit controls while editing), composition-view.ts;
 *                     Space = play / pause there.
 *   transport/        Transport behind the TRANSPORT token (real Web Audio transport; SilentTransport is the silent alternative, see app.config.ts)
 *                     + FrameClock: the one requestAnimationFrame loop reading transport.now() (O14).
 *   session/          PlayerSession: open file / demo → Score → Timeline → Transport; playback state as signals; plays on
 *                     the active bandura (`instrument`, set by InstrumentSession; a switch keeps position, loop, undo).
 *   instrument/       InstrumentSession: which bandura plays — the active bandura, its calibration and calibration history
 *                     (core/library), read on start before the last piece is reopened (main.ts); hands the Instrument to
 *                     PlayerSession. same-instrument.ts: when two Instruments count as the same (no reload).
 *   library/          LibrarySession: opened files and scans are saved locally (core/library, IndexedDB); the last opened
 *                     one is reopened on start (main.ts), else the demo; edits autosave (autosave.ts). What «Бібліотека»
 *                     shows: shelf/ (scans, files, recordings in columns), trash/, wording.ts.
 *   ui/               shared controls: confirm/ (Confirm.ask → modal <dialog>), menu/ («⋯» on the popover attribute), flyout/ (a rail
 *                     tool with a panel to its right), rail-slot.ts (a page hands its rail tools to the shell), icons.ts (path data + <app-icon>),
 *                     keys.ts (when a key may act as a shortcut).
 *   editing/          EditSession: fixes to the loaded Score (core/score/edit) — undo/redo, selection, grid, keys, rhythm repairs
 *                     («Зсунути далі», «Вирівняти з іншим станом»); reloads the player and autosaves. Used by the piano-roll, the
 *                     edit bar, the missing-notes panel (M3a), the scan panel and scan import (states aligned by notehead x right
 *                     after recognition, D19).
 *   open/             «Відкрити» (BV-12): OpenFlow (open-flow.ts, the entry: steps, jobs, guards) behind one modal dialog in
 *                     this shell (open-dialog/: Скан / Файл / Запис / З бібліотеки / Демо, library-list.ts), the button +
 *                     job chip on «Бібліотека» and in the «Композиція» rail (open-button/, job-chip/ also in the piece header).
 *   scan/             ScanImport: Audiveris in main (+ .omr sheet) → Score with note boxes, as a result for OpenFlow (which loads /
 *                     keeps it); states aligned by notehead x after loading (an undoable edit).
 *   recording/        <app-recorder> (in the «Запис» flyout of the «Композиція» rail): record own playing from a microphone to WAV
 *                     (core/recording), saved via the Electron preload. The take stays in memory for «Розпізнати» / «Калібрувати за цим записом».
 *   transcription/    F15 recording → notes: RecordingRecognizer (entry) — «Калібрування» panel (strings 1 → 21 → Hz + spectra,
 *                     saved through InstrumentSession for the bandura measured, newest active), «Запис…» of «Відкрити» (a result for OpenFlow) /
 *                     «Розпізнати» → Score (source 'recording') → player → library with the audio file reference; the DSP (core/recognition/recording) runs in a Web
 *                     Worker (dsp/), audio files are decoded in audio-file.ts.
 *   bandura/          SVG of the bandura; strings from the layout geometry with the active bandura's names, highlighted per frame.
 *   piano-roll/       canvas roll per string + hint line, no bar of its own; click = seek, drag = loop; while editing (rail ✎)
 *                     the pointer edits notes (piano-roll/edit/); editor keys (editing/keyboard.ts) handled here.
 *   scan-viewer/      «Скан» panel (M3b): stored scan pages with a box per recognized note; ScanLink links it both ways
 *                     with the roll (click ↔ reveal / select + seek), sounding notes light up during playback.
 *   chord-sheet/      reminder of known chords with fixed names («Моя бандура», N6); hover lights their strings (bandura/string-preview.ts).
 *   missing-notes/    «N нот немає на вашій бандурі» + manual string per note (stringOverride); lists every manual string that
 *                     differs from the active bandura's own choice (N11).
 *   text/             Ukrainian wording: time, pitch names, plurals.
 *
 * Colours: src/styles/colors.scss only.
 */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, ConfirmDialog, OpenDialog, Icon, NgTemplateOutlet],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly railSlot = inject(RailSlot);
  protected readonly links: readonly { readonly path: string; readonly title: string; readonly icon: IconName }[] = [
    { path: '/library', title: 'Бібліотека', icon: 'library' },
    { path: '/composition', title: 'Композиція', icon: 'composition' },
    { path: '/instruments', title: 'Інструменти', icon: 'instruments' },
  ];

  constructor() {
    inject(WizardLauncher); // created with the shell: opens the bandura wizard by itself when there is no bandura (W5)
  }
}

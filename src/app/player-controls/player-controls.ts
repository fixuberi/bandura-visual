import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  model,
  viewChild,
} from '@angular/core';
import { LibrarySession } from '../library/library-session';
import { LibraryPanel } from '../library/panel/library-panel';
import { Recorder } from '../recording/recorder';
import { ScanImport } from '../scan/scan-import';
import { CalibrationPanel } from '../transcription/calibration-panel/calibration-panel';
import { RecordingRecognizer } from '../transcription/recording-recognizer';
import { PlayerSession } from '../session/player-session';
import { formatTime } from '../text/format-time';
import { FrameClock } from '../transport/frame-clock';

/**
 * Toolbar (F6): «Бібліотека», open file (saved to the library) / demo / scan (Electron only) / recording → notes
 * («Відкрити запис…», «Калібрування», F15), play-pause, seek bar, tempo, loop, metronome, voice + its volume (when the score has a melody), latency calibration, label toggle.
 * Everything calls PlayerSession; only the seek bar and the time readout follow the clock, written per frame (O14).
 */
@Component({
  selector: 'app-player-controls',
  imports: [Recorder, LibraryPanel, CalibrationPanel],
  templateUrl: './player-controls.html',
  styleUrl: './player-controls.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlayerControls {
  readonly showLabels = model(true);

  protected readonly session = inject(PlayerSession);
  protected readonly scan = inject(ScanImport);
  protected readonly recognizer = inject(RecordingRecognizer);
  private readonly library = inject(LibrarySession);
  protected readonly hasMelody = computed(() => (this.session.piece()?.timeline.melody.length ?? 0) > 0);
  protected readonly duration = computed(() => this.session.piece()?.timeline.duration ?? 0);
  protected readonly tempoPercent = computed(() => Math.round(this.session.playback().tempoFactor * 100));
  protected readonly voicePercent = computed(() => Math.round(this.session.playback().voiceVolume * 100));
  protected readonly loopText = computed(() => {
    const r = this.session.loopRange();
    return r ? `${formatTime(r.from)}–${formatTime(r.to)}` : 'виділіть на нотній стрічці';
  });
  /** While the user drags the seek bar, the clock must not move it. */
  protected seeking = false;

  private readonly seekRef = viewChild.required<ElementRef<HTMLInputElement>>('seek');
  private readonly timeRef = viewChild.required<ElementRef<HTMLElement>>('time');

  constructor() {
    const clock = inject(FrameClock);
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const seek = this.seekRef().nativeElement;
      const time = this.timeRef().nativeElement;
      let lastNow = NaN;
      let lastText = '';
      const stop = clock.onFrame((now) => {
        if (!this.seeking && now !== lastNow) seek.value = String((lastNow = now));
        const text = `${formatTime(now)} / ${formatTime(this.duration())}`;
        if (text !== lastText) time.textContent = lastText = text;
      });
      destroyRef.onDestroy(stop);
    });
  }

  protected openFile(input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    if (file) void this.library.openFile(file);
  }
}

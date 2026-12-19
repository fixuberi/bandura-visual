import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  type InputDevice,
  type RecordingSession,
  RecordingError,
  encodeWav,
  listInputs,
  meterFraction,
  startRecording,
} from '../../core/recording';
import { WizardLauncher } from '../bandura-wizard/wizard-launcher';
import type { BanduraDesktopApi } from '../desktop/desktop-api';
import { InstrumentSession } from '../instrument/instrument-session';
import { PlayerSession } from '../session/player-session';
import { formatTime } from '../text/format-time';
import { RecordingRecognizer } from '../transcription/recording-recognizer';
import { FrameClock } from '../transport/frame-clock';
import { defaultRecordingName, startErrorText } from './names';

type State = 'idle' | 'starting' | 'recording' | 'saving';

/**
 * «Запис» (F15): record the user's own playing from a microphone / interface into a WAV file.
 * The signal is raw (core/recording). Start pauses playback; stop encodes the take and saves it —
 * through the Electron preload into Documents/Bandura Visual/Записи, or as a browser download.
 * The meter, the clip lamp and the elapsed time are written per frame, outside change detection (O14).
 * The saved take stays in memory (RecordingRecognizer.lastTake) for «Розпізнати» / «Калібрувати за цим записом» (F15).
 * Lives in the «Запис» flyout of the «Композиція» rail (pages/composition/rail), laid out as one column; the rail reads
 * `recording` (pressed mic) and `elapsed()` (the time under the mic, per frame) — the rest stays inside.
 */
@Component({
  selector: 'app-recorder',
  templateUrl: './recorder.html',
  styleUrl: './recorder.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Recorder {
  protected readonly state = signal<State>('idle');
  /** A take is being recorded right now. */
  readonly recording = computed(() => this.state() === 'recording');
  protected readonly devices = signal<InputDevice[]>([]);
  protected readonly deviceId = signal('');
  protected readonly name = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly saved = signal<{ fileName: string; inFolder: boolean } | null>(null);
  protected readonly inputInfo = signal('');
  protected readonly desktop: BanduraDesktopApi | undefined = window.banduraDesktop;

  protected readonly recognizer = inject(RecordingRecognizer);
  private readonly player = inject(PlayerSession);
  private readonly clock = inject(FrameClock);
  private readonly launcher = inject(WizardLauncher);
  private readonly instruments = inject(InstrumentSession);
  private readonly barRef = viewChild<ElementRef<HTMLElement>>('bar');
  private readonly clipRef = viewChild<ElementRef<HTMLElement>>('clip');
  private readonly timeRef = viewChild<ElementRef<HTMLElement>>('time');

  private session: RecordingSession | null = null;
  private stopFrames: (() => void) | null = null;
  private startedName = '';

  constructor() {
    afterNextRender(() => void this.refreshDevices());
    inject(DestroyRef).onDestroy(() => {
      this.stopFrames?.();
      this.session?.cancel();
    });
  }

  /** Seconds recorded so far (0 when not recording). Not a signal: read it per frame. */
  elapsed(): number {
    return this.session?.elapsed() ?? 0;
  }

  protected async start(): Promise<void> {
    if (this.state() !== 'idle') return;
    this.state.set('starting');
    this.error.set(null);
    this.saved.set(null);
    this.player.pause();
    try {
      this.session = await startRecording({
        deviceId: this.deviceId() || undefined,
        onLost: () => {
          this.error.set('Мікрофон відключено. Запис до цього моменту буде збережено.');
          void this.stop();
        },
      });
    } catch (e) {
      this.error.set(startErrorText(e instanceof RecordingError ? e.kind : 'other'));
      this.state.set('idle');
      return;
    }
    const info = this.session.info;
    const processing = info.echoCancellation || info.noiseSuppression || info.autoGainControl;
    this.inputInfo.set(
      `${info.deviceLabel || 'Мікрофон'}, ${Math.round(info.sampleRate)} Гц` +
        (processing ? ' — браузер обробляє звук' : ''),
    );
    this.startedName = defaultRecordingName(new Date());
    this.state.set('recording');
    this.runFrames(this.session);
    void this.refreshDevices(); // labels are available now
  }

  protected async stop(): Promise<void> {
    const session = this.session;
    if (!session || this.state() !== 'recording') return;
    this.session = null;
    this.state.set('saving');
    this.stopFrames?.();
    this.stopFrames = null;
    try {
      const recording = await session.stop();
      if (!recording.samples.length) throw new Error('empty');
      const fileName = `${this.name().trim() || this.startedName}.wav`;
      const wav = encodeWav(recording);
      let path: string | undefined;
      let savedName = fileName;
      if (this.desktop) {
        path = (await this.desktop.saveRecording(fileName, wav)).path;
        savedName = path.split(/[\\/]/).pop() ?? fileName;
        this.saved.set({ fileName: savedName, inFolder: true });
      } else {
        download(fileName, wav);
        this.saved.set({ fileName, inFolder: false });
      }
      this.recognizer.lastTake.set({ ...recording, fileName: savedName, ...(path ? { path } : {}) });
    } catch (e) {
      this.error.set(
        (e as Error).message === 'empty' ? 'Запис порожній — нічого зберігати.' : 'Не вдалося зберегти запис.',
      );
    }
    this.state.set('idle');
  }

  protected recognize(): void {
    const take = this.recognizer.lastTake();
    if (take) void this.recognizer.transcribe(take);
  }

  protected calibrateFromTake(): void {
    const take = this.recognizer.lastTake();
    if (!take) return;
    this.launcher.open({ kind: 'recalibrate', id: this.instruments.activeId(), take });
  }

  protected showFolder(): void {
    this.desktop?.showRecordingsFolder().catch(() => this.error.set('Не вдалося відкрити теку.'));
  }

  protected deviceLabel(d: InputDevice, index: number): string {
    return d.label || `Мікрофон ${index + 1}`;
  }

  private async refreshDevices(): Promise<void> {
    try {
      this.devices.set(await listInputs());
    } catch {
      this.devices.set([]);
    }
  }

  private runFrames(session: RecordingSession): void {
    const bar = this.barRef()!.nativeElement;
    const clip = this.clipRef()!.nativeElement;
    const time = this.timeRef()!.nativeElement;
    let shown = 0;
    let lastText = '';
    let wasClipped = false;
    this.stopFrames = this.clock.onFrame(() => {
      const { peak, clipped } = session.level();
      shown = Math.max(meterFraction(peak), shown * 0.9); // fast attack, slow release
      bar.style.transform = `scaleX(${shown.toFixed(3)})`;
      if (clipped !== wasClipped) clip.hidden = !(wasClipped = clipped);
      const text = formatTime(session.elapsed());
      if (text !== lastText) time.textContent = lastText = text;
    });
  }
}

function download(fileName: string, wav: ArrayBuffer): void {
  const url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

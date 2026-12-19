import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import type { InstrumentDef } from '../../../../core/instrument';
import { STRING_COUNT } from '../../../../core/instrument';
import { centsDecimalLabel, hzLabel, midiLabel } from '../wording';
import { TunerListener } from './tuner-listener';

/** The gauge spans ±GAUGE_CENTS over a half circle; the needle turns DEGREES_PER_CENT per cent. */
const GAUGE_CENTS = 50;
const DEGREES_PER_CENT = 1.8;
/** Shaded band and bold cents: in tune (T14). */
export const IN_TUNE_CENTS = 3;

/** Ticks every 10 cents (the middle one longer), as lines from the gauge centre (200, 190). */
const TICKS = Array.from({ length: 11 }, (_, k) => {
  const a = ((k - 5) * 18 - 90) * (Math.PI / 180);
  const [r1, r2] = k === 5 ? [140, 168] : [148, 166];
  return { x1: 200 + r1 * Math.cos(a), y1: 190 + r1 * Math.sin(a), x2: 200 + r2 * Math.cos(a), y2: 190 + r2 * Math.sin(a) };
});

/**
 * The «Тюнер» card of «Інструменти» (BV-16, plan T1–T18, wireframe instruments.html). All state is the TunerListener
 * (provided here, so the microphone dies with the card); this component only shows it:
 *   inputs     `bandura` = the viewed tab's def (T3) → listener.setBandura; `suspended` = the wizard is open → suspend.
 *   header     «Мікрофон» select (system default first) + «Слухати» / «Зупинити»; «Авто | Вручну».
 *   reading    «струна N» / big name / «звучить …»; gauge ±50 c, ink needle pinned beyond; «−4,7 цент» + Hz line.
 *              Nothing read → «—» and no needle; «Чую…» / «Тихо» tells whether the mic hears anything (T13).
 *   grid       21 buttons; pressed = the manual string, or the auto-locked one; a click → «Вручну» on it (T26).
 */
@Component({
  selector: 'app-tuner',
  templateUrl: './tuner.html',
  styleUrl: './tuner.scss',
  providers: [TunerListener],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Tuner {
  readonly bandura = input.required<InstrumentDef>();
  readonly suspended = input(false);

  protected readonly listener = inject(TunerListener);
  protected readonly ticks = TICKS;
  protected readonly midiLabel = midiLabel;
  protected readonly numbers = Array.from({ length: STRING_COUNT }, (_, i) => i + 1);

  /** The string «Вручну» starts on when nothing is locked: the last one chosen by hand, else the first. */
  private readonly lastManual = signal(1);

  protected readonly running = computed(() => this.listener.phase() !== 'idle');
  protected readonly manual = computed(() => this.listener.mode().kind === 'manual');
  protected readonly target = computed(() => {
    const r = this.listener.reading();
    return r ? (this.listener.targets().find((t) => t.order === r.order) ?? null) : null;
  });
  /** Pressed in the grid: the manual string; in «Авто» the locked one. */
  protected readonly pressed = computed(() => {
    const m = this.listener.mode();
    return m.kind === 'manual' ? m.order : (this.listener.reading()?.order ?? null);
  });
  protected readonly centsText = computed(() => {
    const r = this.listener.reading();
    return r ? `${centsDecimalLabel(r.cents)} цент` : '—';
  });
  protected readonly hzText = computed(() => {
    const r = this.listener.reading();
    const t = this.target();
    return r && t ? `${hzLabel(r.hz)} Гц · ціль ${midiLabel(t.soundingMidi)} = ${hzLabel(r.targetHz)} Гц` : '—';
  });
  protected readonly inTune = computed(() => {
    const r = this.listener.reading();
    return !!r && Math.abs(r.cents) <= IN_TUNE_CENTS;
  });
  /** Needle angle, degrees from straight up; pinned at ±50 c. */
  protected readonly angle = computed(() => {
    const c = this.listener.reading()?.cents ?? 0;
    return Math.max(-GAUGE_CENTS, Math.min(GAUGE_CENTS, c)) * DEGREES_PER_CENT;
  });
  protected readonly hint = computed(() => (this.listener.hearing() ? 'Чую…' : 'Тихо'));

  constructor() {
    effect(() => this.listener.setBandura(this.bandura()));
    effect(() => this.listener.suspend(this.suspended()));
  }

  protected toggle(): void {
    if (this.running()) this.listener.stop();
    else void this.listener.start();
  }

  protected setAuto(): void {
    this.listener.setMode({ kind: 'auto' });
  }

  protected setManual(): void {
    const locked = this.listener.reading()?.order;
    this.pick(locked ?? this.lastManual());
  }

  protected pick(order: number): void {
    this.lastManual.set(order);
    this.listener.setMode({ kind: 'manual', order });
  }

  protected deviceName(label: string, index: number): string {
    return label || `Мікрофон ${index + 1}`;
  }

  protected onDevice(event: Event): void {
    this.listener.setDevice((event.target as HTMLSelectElement).value);
  }
}

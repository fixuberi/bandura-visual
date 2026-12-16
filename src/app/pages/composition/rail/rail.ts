import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { EditSession } from '../../../editing/edit-session';
import { OpenActions } from '../../../library/open-actions';
import { Recorder } from '../../../recording/recorder';
import { ScanLink } from '../../../scan-viewer/scan-link';
import { PlayerSession } from '../../../session/player-session';
import { formatTime } from '../../../text/format-time';
import { FrameClock } from '../../../transport/frame-clock';
import { Flyout } from '../../../ui/flyout/flyout';
import { Icon } from '../../../ui/icons';
import { CompositionView } from '../composition-view';

/**
 * «Композиція»'s tools in the shell rail (the page hands `<app-composition-rail>` to RailSlot), top to bottom:
 *   «Відкрити» flyout (library/open-actions.ts; «З бібліотеки…» goes to «Бібліотека», K4) · play / pause ·
 *   time over duration · vertical seek, start at the top, taking the rest of the height (K10) · «Цикл» flyout ·
 *   «Вигляд» flyout (string names, «Скан» panel, K12) · ✎ «Редагувати» (K13) · «Запис» flyout hosting <app-recorder> (K2).
 * The seek, the time and the elapsed recording time under the mic follow the clock: written per frame from
 * FrameClock, outside change detection (O14). Everything else reads signals of PlayerSession / EditSession / ScanLink.
 */
@Component({
  selector: 'app-composition-rail',
  imports: [Flyout, Icon, Recorder],
  templateUrl: './rail.html',
  styleUrl: './rail.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CompositionRail {
  protected readonly session = inject(PlayerSession);
  protected readonly open = inject(OpenActions);
  protected readonly edit = inject(EditSession);
  protected readonly view = inject(CompositionView);
  protected readonly scanLink = inject(ScanLink);
  private readonly router = inject(Router);

  protected readonly duration = computed(() => this.session.piece()?.timeline.duration ?? 0);
  protected readonly durationText = computed(() => formatTime(this.duration()));
  protected readonly playLabel = computed(() => (this.session.playing() ? 'Пауза (пробіл)' : 'Грати (пробіл)'));
  protected readonly loopText = computed(() => {
    const r = this.session.loopRange();
    return r ? `${formatTime(r.from)}–${formatTime(r.to)}` : 'виділіть на нотній стрічці';
  });
  /** While the user drags the seek bar, the clock must not move it. */
  protected seeking = false;

  private readonly seekRef = viewChild.required<ElementRef<HTMLInputElement>>('seek');
  private readonly nowRef = viewChild.required<ElementRef<HTMLElement>>('now');
  private readonly recTimeRef = viewChild.required<ElementRef<HTMLElement>>('recTime');
  private readonly recorder = viewChild.required(Recorder);

  constructor() {
    const clock = inject(FrameClock);
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const seek = this.seekRef().nativeElement;
      const time = this.nowRef().nativeElement;
      const recTime = this.recTimeRef().nativeElement;
      const recorder = this.recorder();
      let lastNow = NaN;
      let lastText = '';
      let lastRec = '';
      const stop = clock.onFrame((now) => {
        if (!this.seeking && now !== lastNow) seek.value = String((lastNow = now));
        const text = formatTime(now);
        if (text !== lastText) time.textContent = lastText = text;
        if (recorder.recording()) {
          const rec = formatTime(recorder.elapsed());
          if (rec !== lastRec) recTime.textContent = lastRec = rec;
        }
      });
      destroyRef.onDestroy(stop);
    });
  }

  protected openFile(input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    if (file) void this.open.file(file);
  }

  protected toLibrary(): void {
    void this.router.navigate(['/library']);
  }
}

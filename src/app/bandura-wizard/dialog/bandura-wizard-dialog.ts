import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
  type OnInit,
} from '@angular/core';
import { STRING_COUNT } from '../../../core/instrument';
import { InstrumentSession } from '../../instrument/instrument-session';
import { typing } from '../../ui/keys';
import { BanduraWizard, type WizardStart } from '../bandura-wizard';
import { WizardLauncher } from '../wizard-launcher';
import { NameStep } from './name-step/name-step';
import { NotesStep } from './notes-step/notes-step';
import { StringsStep } from './strings-step/strings-step';

/**
 * The bandura wizard dialog (BV-14, story BV-33; approved wireframe `bandura-wizard/wireframe.html`): a modal <dialog>
 * that «Інструменти» creates while WizardLauncher has a start, lazily (@defer). It provides its own BanduraWizard (X6:
 * the microphone and the takes die with it) and opens it with `start` on init. This file is the frame:
 *
 *   header     title («Нова бандура» / «Калібрування «…»»), the step bar (progress only, not clickable), × (not in the
 *              empty mode, W5).
 *   steps      name-step/ (1: name, transposition, microphone), strings-step/ (2: the 21 rows, the take panel, «Почати
 *              спочатку», «Заповнити з запису 1 → 21…»), notes-step/ (3: a note select per row, checkNotes, W11).
 *   footer     «Скасувати» / «← Назад», «Виміряно N з 21», «Далі →» (`canNext`), «Зберегти» (`canSave`).
 *   closing    ×, «Скасувати», Escape and leaving the page go through `BanduraWizard.confirmClose` (W15: asks only with
 *              measured strings; never closes in the empty mode). Saved → `closed` with the bandura's id (W7: the page
 *              shows its tab), cancelled → `closed` with null.
 *   Space      on step 2: «Записати» / «Зупинити», unless focus is in a field, a select or an open menu.
 */
@Component({
  selector: 'app-bandura-wizard-dialog',
  imports: [NameStep, StringsStep, NotesStep],
  providers: [BanduraWizard],
  templateUrl: './bandura-wizard-dialog.html',
  styleUrl: './bandura-wizard-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BanduraWizardDialog implements OnInit {
  readonly start = input.required<WizardStart>();
  /** The dialog closed: the saved bandura's id, or null when cancelled. */
  readonly closed = output<string | null>();

  protected readonly wizard = inject(BanduraWizard);
  private readonly instruments = inject(InstrumentSession);
  private readonly launcher = inject(WizardLauncher);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  /** `open()` is done: no flash of the defaults (× in the empty mode, an empty name). */
  protected readonly opened = signal(false);
  protected readonly strings = STRING_COUNT;
  protected readonly steps = [
    { n: 1, label: '1 Бандура' },
    { n: 2, label: '2 Запис струн' },
    { n: 3, label: '3 Ноти' },
  ] as const;
  protected readonly recalibration = computed(() => this.wizard.mode().kind === 'recalibrate');
  protected readonly title = computed(() => {
    const mode = this.wizard.mode();
    return mode.kind === 'recalibrate' ? `Калібрування «${this.instruments.bandura(mode.id).def.name}»` : 'Нова бандура';
  });
  private done = false;

  constructor() {
    afterNextRender(() => {
      const d = this.dialog().nativeElement;
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', ''); // jsdom
    });
    this.launcher.guardLeave(() => this.wizard.confirmClose());
    inject(DestroyRef).onDestroy(() => this.launcher.close());
  }

  ngOnInit(): void {
    void this.wizard.open(this.start()).then(() => this.opened.set(true));
  }

  /** ×, «Скасувати», Escape (W15). */
  protected async cancel(): Promise<void> {
    if (await this.wizard.confirmClose()) this.finish(null);
  }

  protected async save(): Promise<void> {
    const id = await this.wizard.save();
    if (id) this.finish(id);
  }

  /** Escape: never the native close; the wizard decides. */
  protected escape(e: Event): void {
    e.preventDefault();
    void this.cancel();
  }

  /** The browser may close a modal dialog anyway (a second Escape without a click): show it again and ask. */
  protected closedNatively(): void {
    if (this.done) return;
    const d = this.dialog().nativeElement;
    if (typeof d.showModal === 'function') d.showModal();
    void this.cancel();
  }

  protected keydown(e: KeyboardEvent): void {
    if (!this.spaceShortcut(e)) return;
    e.preventDefault(); // no click of the focused button on top
    if (e.repeat) return;
    if (this.wizard.phase().kind === 'idle') void this.wizard.record();
    else this.wizard.stop();
  }

  protected keyup(e: KeyboardEvent): void {
    if (this.spaceShortcut(e)) e.preventDefault();
  }

  private spaceShortcut(e: KeyboardEvent): boolean {
    const inMenu = e.target instanceof Element && !!e.target.closest('[popover]');
    return e.key === ' ' && this.wizard.step() === 2 && !e.defaultPrevented && !typing(e.target) && !inMenu;
  }

  private finish(id: string | null): void {
    this.done = true;
    this.wizard.release();
    const d = this.dialog().nativeElement;
    if (typeof d.close === 'function') d.close();
    else d.removeAttribute('open');
    this.closed.emit(id);
  }
}

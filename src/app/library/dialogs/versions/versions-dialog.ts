import { ChangeDetectionStrategy, Component, OnInit, ElementRef, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import type { CompositionInfo, VersionInfo } from '../../../../core/library';
import { PlayerSession } from '../../../session/player-session';
import { LibrarySession } from '../../library-session';
import { REASON_LABEL, formatDate } from '../../wording';

/**
 * «Версії — <назва>» (W13): a modal <dialog> the page creates for one composition and drops on `closed`.
 * «Зберегти версію» works only for the playing composition (it snapshots the player's state); «Відновити» works for
 * any. After either, the list is read again and the shelf's «Версії (N)» follows (LibrarySession refreshes).
 */
@Component({
  selector: 'app-versions-dialog',
  templateUrl: './versions-dialog.html',
  styleUrl: './versions-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VersionsDialog implements OnInit {
  readonly composition = input.required<CompositionInfo>();
  readonly closed = output<void>();

  protected readonly lib = inject(LibrarySession);
  protected readonly session = inject(PlayerSession);
  protected readonly versions = signal<readonly VersionInfo[]>([]);
  protected readonly status = signal('');
  protected readonly canSave = computed(() => this.lib.currentId() === this.composition().id);
  protected readonly reasonLabel = REASON_LABEL;
  protected readonly formatDate = formatDate;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterNextRender(() => {
      const d = this.dialog().nativeElement;
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', ''); // jsdom
    });
  }

  ngOnInit(): void {
    void this.load(); // inputs are set by now
  }

  protected close(): void {
    const d = this.dialog().nativeElement;
    if (typeof d.close === 'function') d.close();
    else this.closed.emit();
  }

  protected async save(): Promise<void> {
    this.session.error.set(null);
    const result = await this.lib.saveVersion();
    await this.lib.refresh();
    await this.load();
    if (result) this.status.set(result.created ? 'Версію збережено.' : 'Змін немає — остання версія така сама.');
  }

  protected async restore(v: VersionInfo): Promise<void> {
    this.session.error.set(null);
    await this.lib.restoreVersion(this.composition().id, v.id);
    await this.load();
    if (!this.session.error()) this.status.set('Версію відновлено; попередній стан збережено як версію.');
  }

  private async load(): Promise<void> {
    this.versions.set(await this.lib.history(this.composition().id));
  }
}

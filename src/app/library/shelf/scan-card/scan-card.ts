import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import type { CompositionInfo, ScanEntry } from '../../../../core/library';
import { Confirm } from '../../../ui/confirm/confirm';
import { Menu } from '../../../ui/menu/menu';
import { LibrarySession } from '../../library-session';
import { CONFIRM, SCAN_TYPE_LABEL, SWITCH_TYPE_LABEL, scanMeta } from '../../wording';
import { CompositionRow } from '../composition-row/composition-row';
import { RenameField } from '../../../ui/rename-field/rename-field';

/**
 * A scan on the shelf: title, tag «композиція» / «вправа», «Переглянути скан» (only with stored pages), «⋯»
 * (Перейменувати, Зробити вправою / композицією, У кошик — the whole scan, after a confirm); its compositions as rows.
 */
@Component({
  selector: 'app-scan-card',
  imports: [CompositionRow, Menu, RenameField],
  templateUrl: './scan-card.html',
  styleUrl: './scan-card.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScanCard {
  readonly scan = input.required<ScanEntry>();
  /** «Переглянути скан»: the scan pages dialog. */
  readonly viewScan = output<ScanEntry>();
  /** «Версії (N)» of one of its compositions. */
  readonly versions = output<CompositionInfo>();

  private readonly lib = inject(LibrarySession);
  private readonly confirm = inject(Confirm);

  protected readonly renaming = signal(false);
  protected readonly meta = computed(() => scanMeta(this.scan()));
  protected readonly typeLabel = SCAN_TYPE_LABEL;
  protected readonly switchLabel = SWITCH_TYPE_LABEL;

  protected async rename(title: string): Promise<void> {
    await this.lib.renameScan(this.scan().id, title);
    this.renaming.set(false);
  }

  protected switchType(): Promise<void> {
    const s = this.scan();
    return this.lib.setScanType(s.id, s.type === 'composition' ? 'exercise' : 'composition');
  }

  protected async toTrash(): Promise<void> {
    if (await this.confirm.ask(CONFIRM.scanToTrash)) await this.lib.scanToTrash(this.scan().id);
  }
}

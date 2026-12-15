import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Confirm } from '../../ui/confirm/confirm';
import { LibrarySession } from '../library-session';
import { CONFIRM, trashMeta } from '../wording';

/**
 * «Кошик» (B8): a trashed scan is one card with the compositions that went with it (titles only) — «Відновити» and
 * «Видалити назавжди» act on the whole scan; compositions trashed alone are rows of their own. Newest deletion first
 * (core/library `trash()`); deleting forever asks first (W10).
 */
@Component({
  selector: 'app-trash',
  templateUrl: './trash.html',
  styleUrl: './trash.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Trash {
  protected readonly lib = inject(LibrarySession);
  private readonly confirm = inject(Confirm);

  protected readonly trash = this.lib.trashed;
  protected readonly meta = trashMeta;

  protected async purgeScan(scanId: string): Promise<void> {
    if (await this.confirm.ask(CONFIRM.purge)) await this.lib.purgeScan(scanId);
  }

  protected async purge(id: string): Promise<void> {
    if (await this.confirm.ask(CONFIRM.purge)) await this.lib.purge(id);
  }
}

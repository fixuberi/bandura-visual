import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { CompositionInfo } from '../../../../core/library';
import { Confirm } from '../../../ui/confirm/confirm';
import { Menu } from '../../../ui/menu/menu';
import { LibrarySession } from '../../library-session';
import { CONFIRM, rowMeta, rowTag, type RowKind } from '../../wording';
import { RenameField } from '../../../ui/rename-field/rename-field';

/**
 * One composition on the shelf: under its scan (a line in the card) or in «Файли» / «Записи» (a card of its own).
 * Visible: «Відкрити» (→ «Композиція»; primary on the playing row, marked ▶) and «Версії (N)»; the rest in «⋯» (W12).
 */
@Component({
  selector: 'app-composition-row',
  imports: [Menu, RenameField],
  templateUrl: './composition-row.html',
  styleUrl: './composition-row.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.card]': "kind() !== 'scan'", '[class.current]': 'current()' },
})
export class CompositionRow {
  readonly composition = input.required<CompositionInfo>();
  readonly kind = input.required<RowKind>();
  /** «Версії (N)»: the versions dialog of this composition. */
  readonly versions = output<CompositionInfo>();

  protected readonly lib = inject(LibrarySession);
  private readonly confirm = inject(Confirm);
  private readonly router = inject(Router);

  protected readonly renaming = signal(false);
  protected readonly current = computed(() => this.composition().id === this.lib.currentId());
  protected readonly tag = computed(() => rowTag(this.composition(), this.kind()));
  protected readonly meta = computed(() => rowMeta(this.composition(), this.kind()));

  protected async open(): Promise<void> {
    if (await this.lib.open(this.composition().id)) await this.router.navigate(['/composition']);
  }

  protected async rename(title: string): Promise<void> {
    await this.lib.rename(this.composition().id, title);
    this.renaming.set(false);
  }

  protected async toTrash(): Promise<void> {
    if (await this.confirm.ask(CONFIRM.compositionToTrash)) await this.lib.moveToTrash(this.composition().id);
  }
}

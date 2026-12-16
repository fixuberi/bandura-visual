import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import type { AlignReference } from '../../../../core/score/edit';
import { EditSession } from '../../../editing/edit-session';
import { GRIDS } from '../../../editing/grid';

const REFERENCES: readonly { id: AlignReference; label: string }[] = [
  { id: 'auto', label: 'авто' },
  { id: 'treble', label: 'верхній стан' },
  { id: 'bass', label: 'нижній стан' },
];

/**
 * «Редагування» (K13): the piano-roll's edit controls, shown by the page only while editing (the rail ✎ turns it on,
 * «Готово» off). Grid, selection count, rhythm repairs («Зсунути далі», «Вирівняти з іншим станом» + reference staff)
 * and «Скасувати» / «Повторити» (K3: only here; Ctrl+Z / Ctrl+Y work everywhere through the roll's keys).
 * Everything calls EditSession.
 */
@Component({
  selector: 'app-edit-bar',
  templateUrl: './edit-bar.html',
  styleUrl: './edit-bar.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'toolbar', 'aria-label': 'Редагування' },
})
export class EditBar {
  protected readonly edit = inject(EditSession);
  protected readonly grids = GRIDS;
  protected readonly references = REFERENCES;

  protected setGrid(id: string): void {
    const grid = GRIDS.find((g) => g.id === id);
    if (grid) this.edit.grid.set(grid);
  }

  protected setReference(id: string): void {
    const r = REFERENCES.find((x) => x.id === id);
    if (r) this.edit.alignReference.set(r.id);
  }
}

import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { EditSession } from '../editing/edit-session';
import { PlayerSession } from '../session/player-session';
import { describeMissing } from './describe-missing';

/**
 * Warning about notes this bandura cannot play (PRD scenario 4). Click an item to jump there; the select gives the
 * note a string by hand (M3a: stringOverride through EditSession, undoable); «—» drops the choice (back to «поза строєм»,
 * or to the bandura's own string). «Струну вибрано вручну» lists every choice that differs from the active bandura's
 * own string (N11, describe-missing.ts); the select names the active bandura's strings (N10).
 */
@Component({
  selector: 'app-missing-notes',
  template: `
    @if (report(); as r) {
      <section role="status">
        @if (r.title) {
          <h2>{{ r.title }}</h2>
          <p class="dim">Вони в рядку «поза строєм» на нотній стрічці. Можна вибрати струну вручну або виправити ноту в режимі «Редагувати».</p>
        }
        <ul>
          @for (item of r.items; track item.id) {
            <ng-container *ngTemplateOutlet="row; context: { $implicit: item }" />
          }
        </ul>
        @if (r.chosen.length) {
          <h3>Струну вибрано вручну</h3>
          <ul>
            @for (item of r.chosen; track item.id) {
              <ng-container *ngTemplateOutlet="row; context: { $implicit: item }" />
            }
          </ul>
        }
      </section>
    }
    <ng-template #row let-item>
      <li>
        <button type="button" (click)="session.seek(item.t)">
          <span class="time">{{ item.time }}</span> {{ item.pitch }}
        </button>
        <select #pick aria-label="Струна для цієї ноти" (change)="edit.setString(item.id, pick.value || null)">
          <option value="" [selected]="!item.stringId">—</option>
          @for (s of strings(); track s.id) {
            <option [value]="s.id" [selected]="s.id === item.stringId">{{ s.order }} {{ s.name }}</option>
          }
        </select>
      </li>
    </ng-template>
  `,
  imports: [NgTemplateOutlet],
  styles: `
    section {
      border-left: 4px solid var(--bv-missing);
      padding: 4px 0 4px 10px;
    }
    h2 {
      margin: 0 0 4px;
      font-size: 15px;
      color: var(--bv-missing);
    }
    h3 {
      margin: 8px 0 4px;
      font-size: 13px;
    }
    .dim {
      margin: 0 0 6px;
      font-size: 12px;
      opacity: 0.7;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
      max-height: 40vh;
      overflow: auto;
    }
    li {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    button {
      border: 0;
      background: none;
      padding: 2px 0;
      text-align: left;
    }
    button:hover {
      text-decoration: underline;
      background: none;
    }
    select {
      margin-left: auto;
      font-size: 12px;
    }
    .time {
      font-variant-numeric: tabular-nums;
      opacity: 0.7;
      margin-right: 6px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MissingNotes {
  protected readonly session = inject(PlayerSession);
  protected readonly edit = inject(EditSession);
  /** The active bandura's strings, treble first (N10). */
  protected readonly strings = computed(() => [...this.session.instrument().strings].sort((a, b) => b.order - a.order));
  protected readonly report = computed(() => describeMissing(this.session.piece(), this.session.instrument()));
}

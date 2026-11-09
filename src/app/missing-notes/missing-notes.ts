import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { PlayerSession } from '../session/player-session';
import { describeMissing } from './describe-missing';

/** Warning about notes this bandura cannot play (PRD scenario 4). Click an item to jump there. */
@Component({
  selector: 'app-missing-notes',
  template: `
    @if (report(); as r) {
      <section role="status">
        <h2>{{ r.title }}</h2>
        <p class="dim">Композиція не змінюється; ці ноти — в рядку «поза строєм» на нотній стрічці.</p>
        <ul>
          @for (item of r.items; track item.id) {
            <li>
              <button type="button" (click)="session.seek(item.t)">
                <span class="time">{{ item.time }}</span> {{ item.pitch }}
              </button>
            </li>
          }
        </ul>
      </section>
    }
  `,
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
  protected readonly report = computed(() => describeMissing(this.session.piece()));
}

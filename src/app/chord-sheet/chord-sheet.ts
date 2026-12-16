import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MY_BANDURA, stringId } from '../../core/instrument';
import { StringPreview } from '../bandura/string-preview';
import { CHORDS } from './chords';

/**
 * Reminder next to the bandura: the known chords with string names and numbers. Hover / focus a chord → its strings light up.
 * Names are fixed (N6): «Моя бандура»'s (`MY_BANDURA`) by string number, whichever bandura is active — never the active one.
 */
@Component({
  selector: 'app-chord-sheet',
  template: `
    <section aria-labelledby="chords-title">
      <h2 id="chords-title">Акорди</h2>
      <ol>
        @for (chord of chords; track $index) {
          <li
            tabindex="0"
            (mouseenter)="preview.show(chord.ids)"
            (mouseleave)="preview.clear()"
            (focus)="preview.show(chord.ids)"
            (blur)="preview.clear()"
          >
            <div class="head"><b>{{ $index + 1 }}</b> {{ chord.name }}</div>
            <div class="strings">
              @for (s of chord.strings; track s.order) {
                <span>{{ s.name }}<sub>{{ s.order }}</sub></span>
              }
            </div>
          </li>
        }
      </ol>
    </section>
  `,
  styles: `
    h2 {
      margin: 0 0 4px;
      font-size: 15px;
    }
    ol {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      padding: 4px 6px;
      border-radius: 4px;
      cursor: default;
      outline: none;
    }
    li:hover,
    li:focus-visible {
      background: color-mix(in srgb, var(--bv-next) 18%, transparent);
    }
    .head {
      font-size: 12px;
      opacity: 0.75;
    }
    .strings {
      display: flex;
      flex-wrap: wrap;
      gap: 2px 8px;
      font-size: 15px;
    }
    sub {
      font-size: 10px;
      opacity: 0.6;
      margin-left: 1px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChordSheet {
  protected readonly preview = inject(StringPreview);
  private readonly byOrder = new Map(MY_BANDURA.strings.map((s) => [s.order, { order: s.order, name: s.name, id: stringId(s.order) }]));
  protected readonly chords = CHORDS.map((chord) => {
    const strings = chord.strings.map((order) => {
      const s = this.byOrder.get(order);
      if (!s) throw new Error(`Акорд «${chord.name}»: немає струни ${order}`);
      return s;
    });
    return { name: chord.name, strings, ids: strings.map((s) => s.id) };
  });
}

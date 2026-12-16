import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { fixture } from '../../../../core/fixtures/load';
import { importMusicXml } from '../../../../core/score';
import { EditSession } from '../../../editing/edit-session';
import { GRIDS } from '../../../editing/grid';
import { PlayerSession } from '../../../session/player-session';
import { SilentTransport } from '../../../transport/silent-transport';
import { TRANSPORT } from '../../../transport/transport.token';
import { EditBar } from './edit-bar';

describe('EditBar', () => {
  let f: ComponentFixture<EditBar>;
  let el: HTMLElement;
  let edit: EditSession;

  const button = (text: string) => {
    const b = [...el.querySelectorAll('button')].find((x) => x.textContent?.trim() === text);
    if (!b) throw new Error(`no button «${text}»`);
    return b;
  };
  const choose = (select: HTMLSelectElement, value: string) => {
    select.value = value;
    select.dispatchEvent(new Event('change'));
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [{ provide: TRANSPORT, useValue: new SilentTransport(() => 0) }] });
    TestBed.inject(PlayerSession).load('Пісня', importMusicXml(fixture('musicxml/voice-and-bandura.musicxml')));
    edit = TestBed.inject(EditSession);
    edit.setEditing(true);
    f = TestBed.createComponent(EditBar);
    el = f.nativeElement;
    await f.whenStable();
  });

  it('grid and reference go to EditSession; selection-bound buttons wait for a selection', async () => {
    const [grid, reference] = [...el.querySelectorAll('select')];
    choose(grid, GRIDS[0].id);
    choose(reference, 'bass');
    expect(edit.grid()).toBe(GRIDS[0]);
    expect(edit.alignReference()).toBe('bass');
    expect(button('Вирівняти з іншим станом').disabled).toBe(true);
    expect(el.textContent).toContain('виділено: 0');
    edit.select([edit.score()!.notes[0].id]);
    await f.whenStable();
    expect(button('Вирівняти з іншим станом').disabled).toBe(false);
    expect(el.textContent).toContain('виділено: 1');
  });

  it('«Скасувати» / «Повторити» follow the history; «Готово» leaves editing', async () => {
    expect(button('Скасувати').disabled).toBe(true);
    const note = edit.score()!.notes[0];
    edit.select([note.id]);
    expect(edit.deleteSelection()).toBe(true);
    await f.whenStable();
    button('Скасувати').click();
    await f.whenStable();
    expect(edit.score()!.notes.some((n) => n.id === note.id)).toBe(true);
    expect(button('Повторити').disabled).toBe(false);
    button('Готово').click();
    expect(edit.editing()).toBe(false);
  });
});

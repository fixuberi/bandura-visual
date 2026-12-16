import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLibrary, type Library } from '../../../core/library';
import { fixture } from '../../../core/fixtures/load';
import { importMusicXml, type Score } from '../../../core/score';
import { LIBRARY, LibrarySession } from '../../library/library-session';
import { SilentTransport } from '../../transport/silent-transport';
import { TRANSPORT } from '../../transport/transport.token';
import { ConfirmDialog } from '../../ui/confirm/confirm-dialog';
import { LibraryPage } from './library';

const score = (file: string, source: Score['source'] = 'musicxml'): Score => ({ ...importMusicXml(fixture(`musicxml/${file}.musicxml`)), source });
const page = (fileName: string, bytes: number[]) => ({ fileName, png: new Uint8Array(bytes), width: 100, height: 200, scale: 1 });

describe('LibraryPage', () => {
  let library: Library;
  let f: ComponentFixture<LibraryPage>;
  let el: HTMLElement;
  let dialog: HTMLDialogElement;

  /** IndexedDB round trips, then a render. */
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 20));
      await f.whenStable();
    }
  };
  const buttons = (root: ParentNode = el) => [...root.querySelectorAll('button')];
  const button = (text: string, root: ParentNode = el) => {
    const b = buttons(root).find((x) => x.textContent?.trim() === text);
    if (!b) throw new Error(`no button «${text}»`);
    return b;
  };
  const click = async (b: HTMLElement) => {
    b.click();
    await settle();
  };
  const headings = () => [...el.querySelectorAll('h2')].map((h) => h.textContent?.trim());
  const titles = (selector: string) => [...el.querySelectorAll(selector)].map((x) => x.textContent?.trim());

  beforeEach(async () => {
    library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    TestBed.configureTestingModule({
      imports: [LibraryPage],
      providers: [provideRouter([]), { provide: TRANSPORT, useValue: new SilentTransport(() => 0) }, { provide: LIBRARY, useValue: library }],
    });
    await TestBed.compileComponents(); // the page's @defer-ed dialogs load asynchronously (needs LibraryPage in imports)
    await library.create(score('voice-and-bandura', 'omr'), { title: 'Про Супруна', pages: [page('p1.png', [1])] });
    await library.create(score('grace-and-tuplets', 'omr'), { title: 'Арпеджіо', pages: [page('a.png', [2])], scanType: 'exercise' });
    await library.create(score('tie-and-repeat'), { title: 'Щедрик' });
    await library.create(score('no-time-signature', 'recording'), {
      title: 'запис',
      recording: { fileName: 'запис.wav', sampleRate: 48000, duration: 48 },
    });
    const host = TestBed.createComponent(ConfirmDialog); // the shell's dialog
    await host.whenStable();
    dialog = (host.nativeElement as HTMLElement).querySelector('dialog')!;
    f = TestBed.createComponent(LibraryPage);
    el = f.nativeElement;
    await settle();
  });

  afterEach(() => library.close());

  it('shows the three columns with counts, scan cards with their compositions and the trash count', () => {
    expect(headings()).toEqual(['Скани (2)', 'Файли (1)', 'Записи (1)']);
    expect(titles('app-scan-card h3').sort()).toEqual(['Арпеджіо', 'Про Супруна']);
    expect(titles('app-scan-card .tag').sort()).toEqual(['вправа', 'композиція']);
    expect(titles('app-composition-row.card .tag').sort()).toEqual(['MusicXML', 'WAV']);
    expect(el.querySelector('app-composition-row.card .meta')?.textContent).toMatch(/^(відкрито .* · 1 версія|0:48 · розпізнано .*)$/);
    expect(button('Кошик (0)')).toBeTruthy();
  });

  it('filter (W6): «вправи» = exercise scans only, no files or recordings; «композиції» = composition scans + both', async () => {
    await click(button('вправи'));
    expect(headings()).toEqual(['Скани (1)']);
    expect(titles('app-scan-card h3')).toEqual(['Арпеджіо']);
    expect(button('вправи').getAttribute('aria-pressed')).toBe('true');

    await click(button('композиції'));
    expect(headings()).toEqual(['Скани (1)', 'Файли (1)', 'Записи (1)']);
    expect(titles('app-scan-card h3')).toEqual(['Про Супруна']);

    await click(button('усі'));
    expect(headings()).toEqual(['Скани (2)', 'Файли (1)', 'Записи (1)']);
  });

  it('«У кошик» asks first: «Скасувати» keeps the entry, OK moves it to the trash', async () => {
    const file = el.querySelector<HTMLElement>('app-composition-row.card')!;
    const toTrash = () => click(button('У кошик', file));

    await toTrash();
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.querySelector('h2')?.textContent).toBe('Перенести композицію в кошик?');
    await click(button('Скасувати', dialog));
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(TestBed.inject(LibrarySession).shelf().files).toHaveLength(1);

    await toTrash();
    await click(button('У кошик', dialog));
    expect(headings()).toEqual(['Скани (2)', 'Файли (0)', 'Записи (1)']);
    expect(button('Кошик (1)')).toBeTruthy();
  });

  it('a scan goes to the trash with its compositions after the confirm; its «⋯» switches the type', async () => {
    const card = () => [...el.querySelectorAll<HTMLElement>('app-scan-card')].find((c) => c.querySelector('h3')?.textContent === 'Про Супруна')!;
    await click(button('Зробити вправою', card()));
    expect(card().querySelector('.tag')?.textContent).toBe('вправа');
    expect(button('Зробити композицією', card())).toBeTruthy();

    await click(button('У кошик', [...card().querySelectorAll('app-menu')][0]));
    expect(dialog.querySelector('h2')?.textContent).toBe('Перенести скан у кошик?');
    await click(button('У кошик', dialog));
    expect(titles('app-scan-card h3')).toEqual(['Арпеджіо']);

    await click(button('Кошик (1)'));
    expect(el.querySelector('app-shelf')).toBeNull();
    expect(titles('app-trash .scan .title')).toEqual(['Про Супруна']);
    expect(titles('app-trash .scan li')).toEqual(['Про Супруна']);
  });

  it('inline rename of a scan: Enter saves, Esc cancels', async () => {
    const card = el.querySelector<HTMLElement>('app-scan-card')!;
    const old = card.querySelector('h3')!.textContent!;
    await click(button('Перейменувати', card.querySelector('.title-row')!));
    let input = card.querySelector<HTMLInputElement>('app-rename-field input')!;
    input.value = 'Інше';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle();
    expect(card.querySelector('h3')?.textContent).toBe(old);

    await click(button('Перейменувати', card.querySelector('.title-row')!));
    input = card.querySelector<HTMLInputElement>('app-rename-field input')!;
    input.value = ' Нова назва ';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle();
    expect(titles('app-scan-card h3')).toContain('Нова назва');
  });

  it('«Відкрити» loads the composition, marks it playing and goes to «Композиція»; «Зараз відкрито» shows it', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const file = el.querySelector<HTMLElement>('app-composition-row.card')!;
    await click(button('Відкрити', file));
    expect(navigate).toHaveBeenCalledWith(['/composition']);
    expect(file.classList.contains('current')).toBe(true);
    expect(button('Відкрити', file).classList.contains('primary')).toBe(true);
    expect(el.querySelector('.now strong')?.textContent).toBe('Щедрик');
    expect(el.querySelector('.now')?.textContent).not.toContain('демо');
  });
});

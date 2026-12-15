import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLibrary, type Library } from '../../../core/library';
import { fixture } from '../../../core/fixtures/load';
import { importMusicXml, type Score } from '../../../core/score';
import { SilentTransport } from '../../transport/silent-transport';
import { TRANSPORT } from '../../transport/transport.token';
import { ConfirmDialog } from '../../ui/confirm/confirm-dialog';
import { LIBRARY, LibrarySession } from '../library-session';
import { Trash } from './trash';

const score = (file: string, source: Score['source'] = 'musicxml'): Score => ({ ...importMusicXml(fixture(`musicxml/${file}.musicxml`)), source });

describe('Trash (B8)', () => {
  let library: Library;
  let f: ComponentFixture<Trash>;
  let el: HTMLElement;
  let dialog: HTMLDialogElement;
  let scanId: string;

  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 20));
      await f.whenStable();
    }
  };
  const button = (text: string, root: ParentNode) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
  const click = async (b: HTMLElement) => {
    b.click();
    await settle();
  };
  const texts = (selector: string) => [...el.querySelectorAll(selector)].map((x) => x.textContent?.trim());

  beforeEach(async () => {
    library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: TRANSPORT, useValue: new SilentTransport(() => 0) }, { provide: LIBRARY, useValue: library }],
    });
    const pages = [{ fileName: 'p.png', png: new Uint8Array([1]), width: 10, height: 10, scale: 1 }];
    const a = await library.create(score('voice-and-bandura', 'omr'), { title: 'Скан', pages });
    await library.create(score('grace-and-tuplets', 'omr'), { title: 'Скан (2)', pages });
    const file = await library.create(score('tie-and-repeat'), { title: 'Щедрик' });
    scanId = a.scanId!;
    await library.moveToTrash(file.id);
    await library.scanToTrash(scanId);
    const host = TestBed.createComponent(ConfirmDialog);
    await host.whenStable();
    dialog = (host.nativeElement as HTMLElement).querySelector('dialog')!;
    await TestBed.inject(LibrarySession).refresh();
    f = TestBed.createComponent(Trash);
    el = f.nativeElement;
    await settle();
  });

  afterEach(() => library.close());

  it('a trashed scan is one card with its compositions; a composition trashed alone is a row', () => {
    expect(el.querySelector('h2')?.textContent).toBe('Кошик (2)');
    expect(texts('.scan .title')).toEqual(['Скан']);
    expect(texts('.scan li').sort()).toEqual(['Скан', 'Скан (2)']);
    expect(texts('.scan .meta')[0]).toMatch(/^скан · видалено \d\d\.\d\d\.\d{4} \d\d:\d\d$/);
    expect(texts('.composition .title')).toEqual(['Щедрик']);
    expect(texts('.composition .meta')[0]).toMatch(/^MusicXML · видалено /);
  });

  it('«Видалити назавжди» asks first: cancel keeps it, OK deletes the whole scan', async () => {
    const card = el.querySelector<HTMLElement>('.scan')!;
    await click(button('Видалити назавжди', card));
    expect(dialog.querySelector('h2')?.textContent).toBe('Видалити назавжди?');
    await click(button('Скасувати', dialog));
    expect(texts('.scan .title')).toEqual(['Скан']);

    await click(button('Видалити назавжди', card));
    await click(button('Видалити назавжди', dialog));
    expect(el.querySelector('.scan')).toBeNull();
    expect((await library.trash()).scans).toEqual([]);
    expect(el.querySelector('h2')?.textContent).toBe('Кошик (1)');
  });

  it('«Відновити» brings the scan back with its compositions; an empty trash says so', async () => {
    await click(button('Відновити', el.querySelector('.scan')!));
    expect((await library.shelf()).scans.map((s) => s.compositions.length)).toEqual([2]);
    await click(button('Відновити', el.querySelector('.composition')!));
    expect(el.querySelector('h2')?.textContent).toBe('Кошик (0)');
    expect(el.querySelector('.dim')?.textContent).toBe('Кошик порожній.');
  });
});

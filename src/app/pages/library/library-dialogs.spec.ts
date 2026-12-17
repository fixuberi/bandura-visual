import { computed, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLibrary, type Library } from '../../../core/library';
import { fixture } from '../../../core/fixtures/load';
import { importMusicXml, type Score } from '../../../core/score';
import { LIBRARY, LibrarySession } from '../../library/library-session';
import { OpenActions } from '../../library/open-actions';
import { ScanImport } from '../../scan/scan-import';
import { PlayerSession } from '../../session/player-session';
import { SilentTransport } from '../../transport/silent-transport';
import { TRANSPORT } from '../../transport/transport.token';
import { RecordingRecognizer } from '../../transcription/recording-recognizer';
import { LibraryPage } from './library';

const score = (file: string, source: Score['source'] = 'musicxml'): Score => ({ ...importMusicXml(fixture(`musicxml/${file}.musicxml`)), source });
const page = (fileName: string, bytes: number[]) => ({ fileName, png: new Uint8Array(bytes), width: 100, height: 200, scale: 1 });

describe('Library page: dialogs, «Відкрити ▾», «Показати файл»', () => {
  let library: Library;
  let f: ComponentFixture<LibraryPage>;
  let el: HTMLElement;
  let ids: { scan: string; file: string; recording: string };
  type Phase = 'idle' | 'picking' | 'running';
  const scanPhase = signal<Phase>('idle');
  const recordingPhase = signal<Phase>('idle');
  /** Pages / a file were picked: 'running' for a while, then the job ends as cancelled. */
  const picked = (phase: typeof scanPhase) => async (): Promise<{ kind: 'cancelled' | 'picked-none' }> => {
    phase.set('running');
    await new Promise((r) => setTimeout(r, 30));
    phase.set('idle');
    return { kind: 'cancelled' };
  };
  const scanOpen = vi.fn(picked(scanPhase));
  const recordingOpen = vi.fn(picked(recordingPhase));

  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 20));
      await f.whenStable();
    }
  };
  const button = (text: string, root: ParentNode = el) => {
    const b = [...root.querySelectorAll('button')].find((x) => x.textContent?.trim() === text);
    if (!b) throw new Error(`no button «${text}»`);
    return b;
  };
  const click = async (b: HTMLElement) => {
    b.click();
    await settle();
  };
  const row = (title: string) => [...el.querySelectorAll<HTMLElement>('app-composition-row')].find((r) => r.querySelector('.title')?.textContent === title)!;

  async function setup(desktop: unknown): Promise<void> {
    library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    window.banduraDesktop = desktop as typeof window.banduraDesktop;
    TestBed.configureTestingModule({
      imports: [LibraryPage],
      providers: [
        provideRouter([]),
        { provide: TRANSPORT, useValue: new SilentTransport(() => 0) },
        { provide: LIBRARY, useValue: library },
        {
          provide: ScanImport,
          useValue: { available: !!desktop, phase: scanPhase, busy: computed(() => scanPhase() !== 'idle'), progressText: signal(''), cancel: vi.fn(), open: scanOpen },
        },
        {
          provide: RecordingRecognizer,
          useValue: { busy: signal(null), phase: recordingPhase, progressText: signal(''), cancel: vi.fn(), openRecording: recordingOpen },
        },
      ],
    });
    await TestBed.compileComponents(); // the page's @defer-ed dialogs load asynchronously (needs LibraryPage in imports)
    ids = {
      scan: (await library.create(score('voice-and-bandura', 'omr'), { title: 'Про Супруна', pages: [page('p1.png', [1]), page('p2.png', [2])] })).id,
      file: (await library.create(score('tie-and-repeat'), { title: 'Щедрик' })).id,
      recording: (
        await library.create(score('no-time-signature', 'recording'), {
          title: 'запис',
          recording: { fileName: 'запис.wav', path: 'C:\\rec\\запис.wav', sampleRate: 48000, duration: 48 },
        })
      ).id,
    };
    f = TestBed.createComponent(LibraryPage);
    el = f.nativeElement;
    await settle();
  }

  afterEach(() => {
    delete window.banduraDesktop;
    scanOpen.mockClear();
    recordingOpen.mockClear();
    library.close();
  });

  describe('versions dialog', () => {
    beforeEach(() => setup(undefined));

    it('lists versions; «Зберегти версію» is enabled only for the playing composition and reports the result', async () => {
      await click(button('Версії (1)', row('запис')));
      const dialog = el.querySelector('app-versions-dialog')!;
      expect(dialog.querySelector('h2')?.textContent).toBe('Версії — запис');
      expect(dialog.querySelectorAll('tbody tr')).toHaveLength(1);
      expect(button('Зберегти версію', dialog).hasAttribute('disabled')).toBe(true);

      await TestBed.inject(LibrarySession).open(ids.recording);
      await settle();
      expect(button('Зберегти версію', dialog).hasAttribute('disabled')).toBe(false);
      await click(button('Зберегти версію', dialog));
      expect(dialog.querySelector('.status')?.textContent).toBe('Змін немає — остання версія така сама.');
      expect(dialog.querySelectorAll('tbody tr')).toHaveLength(1);
    });

    it('«Відновити» reloads the list, says so, and the shelf count follows', async () => {
      const lib = TestBed.inject(LibrarySession);
      const edited = score('tie-and-repeat');
      await library.save(ids.file, { ...edited, notes: edited.notes.slice(1) });
      await lib.refresh();
      await settle();
      await click(button('Версії (1)', row('Щедрик')));
      const dialog = el.querySelector('app-versions-dialog')!;
      expect(dialog.querySelectorAll('tbody tr')).toHaveLength(1);

      await click([...dialog.querySelectorAll('button')].filter((b) => b.textContent === 'Відновити').at(-1)!);
      expect(dialog.querySelector('.status')?.textContent).toBe('Версію відновлено; попередній стан збережено як версію.');
      expect(dialog.querySelectorAll('tbody tr')).toHaveLength(2);
      expect(button('Версії (2)', row('Щедрик'))).toBeTruthy();
    });

    it('closing drops the dialog', async () => {
      await click(button('Версії (1)', row('запис')));
      await click(el.querySelector<HTMLElement>('app-versions-dialog button.close')!);
      expect(el.querySelector('app-versions-dialog')).toBeNull();
    });
  });

  describe('scan pages dialog', () => {
    let created: string[];
    let revoked: string[];
    beforeEach(async () => {
      created = [];
      revoked = [];
      URL.createObjectURL = vi.fn(() => {
        const u = `blob:page-${created.length}`;
        created.push(u);
        return u;
      });
      URL.revokeObjectURL = vi.fn((u: string) => void revoked.push(u));
      await setup(undefined);
    });

    it('shows the pages as object URLs with alt «Сторінка N», zooms by width, revokes the URLs on close', async () => {
      await click(button('Переглянути скан'));
      const dialog = el.querySelector('app-scan-pages-dialog')!;
      expect(dialog.querySelector('h2')?.textContent).toBe('Скан — Про Супруна');
      const imgs = [...dialog.querySelectorAll('img')];
      expect(imgs.map((i) => i.alt)).toEqual(['Сторінка 1', 'Сторінка 2']);
      expect(imgs.map((i) => i.getAttribute('src'))).toEqual(created);
      expect(created).toHaveLength(2);
      expect(imgs[0].style.width).toBe('100%');

      await click(button('+', dialog));
      expect(dialog.querySelector('img')!.style.width).toBe('125%');
      await click(button('По ширині', dialog));
      expect(dialog.querySelector('img')!.style.width).toBe('100%');
      await click(button('−', dialog));
      expect(dialog.querySelector('img')!.style.width).toBe('80%');

      expect(revoked).toEqual([]);
      await click(dialog.querySelector<HTMLElement>('button.close')!);
      expect(el.querySelector('app-scan-pages-dialog')).toBeNull();
      expect(revoked.sort()).toEqual([...created].sort());
    });
  });

  describe('«Відкрити ▾»', () => {
    let navigate: ReturnType<typeof vi.spyOn>;
    const menu = () => el.querySelector<HTMLElement>('.toolbar app-menu')!;
    const item = (prefix: string) => [...menu().querySelectorAll('.bv-menu-list > button')].find((b) => b.textContent?.trim().startsWith(prefix)) as HTMLElement;

    describe('in Electron', () => {
      beforeEach(async () => {
        await setup({});
        navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      });

      it('has the four actions: Скан…, Файл…, Запис…, Демо', () => {
        expect(menu().querySelector('.bv-menu-button')?.textContent?.trim()).toBe('Відкрити ▾');
        expect(menu().querySelector('.bv-menu-button')?.classList.contains('primary')).toBe(true);
        expect([...menu().querySelectorAll('.bv-menu-list > button')].map((b) => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
          'Скан…',
          'Файл… MusicXML, MIDI',
          'Запис… WAV',
          'Демо',
        ]);
      });

      it('«Скан…» and «Запис…» go to «Композиція» once a file is picked, not when the dialog is cancelled', async () => {
        await click(item('Скан…'));
        expect(scanOpen).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledWith(['/composition']);

        navigate.mockClear();
        recordingOpen.mockImplementationOnce(async () => ({ kind: 'picked-none' as const })); // OS dialog cancelled
        await click(item('Запис…'));
        expect(navigate).not.toHaveBeenCalled();
        await click(item('Запис…'));
        expect(recordingOpen).toHaveBeenCalledTimes(2);
        expect(navigate).toHaveBeenCalledWith(['/composition']);
      });

      it('«Демо» loads the demo, then goes to «Композиція»; a failed demo stays', async () => {
        const session = TestBed.inject(PlayerSession);
        const openDemo = vi.spyOn(session, 'openDemo').mockResolvedValue();
        await click(item('Демо'));
        expect(openDemo).toHaveBeenCalled();
        expect(navigate).toHaveBeenCalledWith(['/composition']);

        navigate.mockClear();
        openDemo.mockImplementation(async () => session.error.set('демо недоступне'));
        await click(item('Демо'));
        expect(navigate).not.toHaveBeenCalled();
      });

      it('«Файл…» opens the file input; a picked file is opened through the library and then «Композиція» shows', async () => {
        const input = el.querySelector<HTMLInputElement>('input[type=file]')!;
        const pick = vi.spyOn(input, 'click').mockImplementation(() => undefined);
        await click(item('Файл…'));
        expect(pick).toHaveBeenCalled();

        const openFile = vi.spyOn(TestBed.inject(LibrarySession), 'openFile').mockResolvedValue();
        const file = new File(['x'], 'a.musicxml');
        Object.defineProperty(input, 'files', { value: [file], configurable: true });
        input.dispatchEvent(new Event('change'));
        await settle();
        expect(openFile).toHaveBeenCalledWith(file);
        expect(navigate).toHaveBeenCalledWith(['/composition']);
      });

      it('OpenActions.file does not navigate after an error', async () => {
        const session = TestBed.inject(PlayerSession);
        vi.spyOn(TestBed.inject(LibrarySession), 'openFile').mockImplementation(async () => session.error.set('погано'));
        await TestBed.inject(OpenActions).file(new File(['x'], 'a.mid'));
        expect(navigate).not.toHaveBeenCalled();
      });
    });

    it('without the desktop bridge «Скан…» and «Запис…» are hidden', async () => {
      await setup(undefined);
      expect([...menu().querySelectorAll('.bv-menu-list > button')].map((b) => b.textContent?.trim().split(' ')[0])).toEqual(['Файл…', 'Демо']);
    });
  });

  describe('«Показати файл»', () => {
    it('is in the «⋯» of a recording with a path (Electron only) and shows the file', async () => {
      const showRecordingFile = vi.fn().mockResolvedValue(true);
      await setup({ showRecordingFile });
      await click(button('Показати файл', row('запис')));
      expect(showRecordingFile).toHaveBeenCalledWith('C:\\rec\\запис.wav');
      expect(TestBed.inject(PlayerSession).error()).toBeNull();
      expect(() => button('Показати файл', row('Щедрик'))).toThrow();
    });

    it('a missing file is reported on the page', async () => {
      await setup({ showRecordingFile: vi.fn().mockResolvedValue(false) });
      await click(button('Показати файл', row('запис')));
      expect(el.querySelector('.error')?.textContent).toBe('Файл запису не знайдено.');
    });

    it('is hidden without the bridge', async () => {
      await setup(undefined);
      expect(() => button('Показати файл', row('запис'))).toThrow();
    });
  });
});

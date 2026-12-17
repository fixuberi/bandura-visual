import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { MY_BANDURA } from '../../../core/instrument';
import { openLibrary, type Library } from '../../../core/library';
import { fixture } from '../../../core/fixtures/load';
import type { ScanReport } from '../../../core/recognition';
import { importMusicXml, type Score } from '../../../core/score';
import { InstrumentSession } from '../../instrument/instrument-session';
import { LIBRARY, LibrarySession } from '../../library/library-session';
import { ScanImport } from '../../scan/scan-import';
import { PlayerSession } from '../../session/player-session';
import { fakeCalibration } from '../../testing/banduras';
import { fakeRecognition } from '../../testing/recognition-jobs';
import { RecordingRecognizer } from '../../transcription/recording-recognizer';
import { SilentTransport } from '../../transport/silent-transport';
import { TRANSPORT } from '../../transport/transport.token';
import { OpenFlow } from '../open-flow';
import { OpenDialog } from './open-dialog';

@Component({ template: '', changeDetection: ChangeDetectionStrategy.OnPush })
class Blank {}

const score = (file = 'voice-and-bandura', source: Score['source'] = 'omr'): Score => ({ ...importMusicXml(fixture(`musicxml/${file}.musicxml`)), source });
const pages = [{ fileName: 'p1.png', png: new Uint8Array([1, 2, 3]), width: 100, height: 200, scale: 1 }];
const report = { boxedNotes: 3 } as ScanReport;

describe('OpenDialog («Відкрити», BV-12)', () => {
  let library: Library;
  let rec: ReturnType<typeof fakeRecognition>;
  let flow: OpenFlow;
  let f: ComponentFixture<OpenDialog>;
  let dialog: HTMLDialogElement;
  let navigate: ReturnType<typeof vi.spyOn>;

  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 10));
      await f.whenStable();
    }
  };
  const buttons = () => [...dialog.querySelectorAll('button')];
  const text = (b: Element) => b.textContent?.replace(/\s+/g, ' ').trim();
  const button = (prefix: string) => {
    const b = buttons().find((x) => text(x)?.startsWith(prefix));
    if (!b) throw new Error(`no button «${prefix}»`);
    return b;
  };
  const has = (prefix: string) => buttons().some((x) => text(x)?.startsWith(prefix));
  const click = async (b: HTMLElement) => {
    b.click();
    await settle();
  };
  const choices = () => [...dialog.querySelectorAll('.choices > button')].map(text);

  async function setup(desktop = true): Promise<void> {
    library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    rec = fakeRecognition(desktop);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'library', component: Blank },
          { path: 'composition', component: Blank },
        ]),
        { provide: TRANSPORT, useValue: new SilentTransport(() => 0) },
        { provide: LIBRARY, useValue: library },
        ...rec.providers,
      ],
    });
    flow = TestBed.inject(OpenFlow);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    f = TestBed.createComponent(OpenDialog);
    dialog = (f.nativeElement as HTMLElement).querySelector('dialog')!;
    await TestBed.inject(InstrumentSession).ready;
    await settle();
  }

  afterEach(() => library.close());

  it('follows flow.visible; «choose» in Electron: five choices, «Запис…» off without a calibration, «Калібрувати» → «Інструменти»', async () => {
    await setup();
    expect(dialog.hasAttribute('open')).toBe(false);
    flow.show();
    await settle();
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.querySelector('h2')?.textContent).toBe('Відкрити');
    expect(choices()).toEqual(['Скан… сторінки нот', 'Файл… MusicXML, MIDI', 'Запис… WAV', 'З бібліотеки…', 'Демо']);
    expect(button('Запис…').disabled).toBe(true);
    expect(button('Скан…').disabled).toBe(false);
    expect(dialog.querySelector('.hint')?.textContent).toContain('Активна бандура ще не відкалібрована.');

    await click(button('Калібрувати'));
    expect(flow.visible()).toBe(false);
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/instruments']);
  });

  it('in a browser: no «Скан…» / «Запис…»; on «Бібліотека» no «З бібліотеки…»', async () => {
    await setup(false);
    flow.show();
    await settle();
    expect(choices()).toEqual(['Файл… MusicXML, MIDI', 'З бібліотеки…', 'Демо']);
    expect(dialog.querySelector('.hint')).toBeNull();

    await TestBed.inject(Router).navigateByUrl('/library');
    await settle();
    expect(choices()).toEqual(['Файл… MusicXML, MIDI', 'Демо']);
  });

  it('«Запис…» with a calibration: picking → «Вибір файлу…»', async () => {
    await setup();
    await TestBed.inject(InstrumentSession).saveCalibration(fakeCalibration(MY_BANDURA), 'fake.wav');
    flow.show();
    await settle();
    await click(button('Запис…'));
    expect(rec.recording.calls).toHaveLength(1);
    expect(dialog.querySelector('.lead')?.textContent?.trim()).toBe('Вибір файлу…');
    rec.recording.end({ kind: 'picked-none' });
    await settle();
    expect(choices()).toContain('Запис… WAV');
  });

  it('«Скан…» → type (Композиція / Вправа) → startScan with it → picking → working; «Скасувати» cancels; «Назад» returns', async () => {
    await setup();
    const cancel = vi.spyOn(TestBed.inject(ScanImport), 'cancel');
    flow.show();
    await settle();
    await click(button('Скан…'));
    const seg = () => [...dialog.querySelectorAll('.seg button')].map((b) => [text(b), b.getAttribute('aria-pressed')]);
    expect(seg()).toEqual([
      ['Композиція', 'true'],
      ['Вправа', 'false'],
    ]);
    await click(button('Назад'));
    expect(choices()).toHaveLength(5);

    await click(button('Скан…'));
    await click(button('Вправа'));
    expect(seg()[1][1]).toBe('true');
    await click(button('Вибрати сторінки…'));
    expect(rec.scan.calls).toEqual([{ scanType: 'exercise' }]);
    expect(dialog.querySelector('.lead')?.textContent?.trim()).toBe('Вибір сторінок…');
    expect(buttons().map(text)).toEqual(['×']);

    rec.scan.run();
    await settle();
    expect(dialog.querySelector('.progress')?.textContent?.trim()).toBe('Розпізнаю сторінку 1 з 2…');
    await click(button('Скасувати'));
    expect(cancel).toHaveBeenCalledOnce();
    rec.scan.end({ kind: 'cancelled' });
    await settle();
    expect(choices()).toHaveLength(5);
    expect(flow.visible()).toBe(true);
  });

  it('Esc (O15): in «working» it hides the dialog and the job goes on; elsewhere it closes', async () => {
    await setup();
    const cancel = vi.spyOn(TestBed.inject(ScanImport), 'cancel');
    const esc = async () => {
      const e = new Event('cancel', { cancelable: true });
      dialog.dispatchEvent(e);
      await settle();
      return e;
    };
    flow.show();
    await settle();
    expect((await esc()).defaultPrevented).toBe(true);
    expect([flow.visible(), dialog.hasAttribute('open')]).toEqual([false, false]);

    flow.show();
    flow.chooseScan();
    const job = flow.startScan();
    rec.scan.run();
    await settle();
    expect(has('Сховати')).toBe(true);
    await esc();
    expect(flow.visible()).toBe(false);
    expect(cancel).not.toHaveBeenCalled();
    expect(flow.job()?.state).toBe('running');

    flow.show(); // back on the running job (O11); «Сховати» hides as well
    await settle();
    expect(dialog.querySelector('.progress')).not.toBeNull();
    await click(button('Сховати'));
    expect(flow.visible()).toBe(false);
    rec.scan.end({ kind: 'cancelled' });
    await job;
  });

  it('a native close (the «close» event) hides', async () => {
    await setup();
    flow.show();
    await settle();
    dialog.dispatchEvent(new Event('close'));
    expect(flow.visible()).toBe(false);
  });

  it('«Файл…» clicks the hidden input; a picked file opens through the library', async () => {
    await setup();
    const openFile = vi.spyOn(TestBed.inject(LibrarySession), 'openFile').mockResolvedValue();
    flow.show();
    await settle();
    const input = dialog.querySelector<HTMLInputElement>('input[type=file]')!;
    expect(input.accept).toBe('.musicxml,.xml,.mid,.midi');
    const pick = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    await click(button('Файл…'));
    expect(pick).toHaveBeenCalled();
    const file = new File(['x'], 'a.musicxml');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await settle();
    expect(openFile).toHaveBeenCalledWith(file);
    expect(navigate).toHaveBeenCalledWith(['/composition']);
    expect(flow.visible()).toBe(false);
  });

  it('«З бібліотеки…»: the list, newest first; search filters; the playing one is marked and disabled; «Відкрити» opens', async () => {
    await setup();
    const a = await library.create(score('tie-and-repeat', 'musicxml'), { title: 'Щедрик' });
    await new Promise((r) => setTimeout(r, 5));
    const b = await library.create(score(), { title: 'Про Супруна', pages, scanType: 'exercise' });
    const lib = TestBed.inject(LibrarySession);
    await lib.open(a.id);
    flow.show();
    await settle();
    await click(button('З бібліотеки…'));
    const rows = () => [...dialog.querySelectorAll<HTMLElement>('.rows li')];
    const titles = () => rows().map((r) => r.querySelector('.title')?.textContent);
    expect(titles()).toEqual(['Про Супруна', 'Щедрик']);
    expect(rows()[0].querySelector('.tag')?.textContent).toBe('вправа');
    expect(rows()[0].querySelector('.meta')?.textContent?.trim()).toMatch(/^\d\d\.\d\d\.\d{4} \d\d:\d\d$/);
    const current = rows()[1];
    expect(current.classList.contains('current')).toBe(true);
    expect(current.querySelector('.now')?.textContent).toBe('зараз відкрито');
    expect(current.querySelector('button')!.disabled).toBe(true);
    const search = dialog.querySelector<HTMLInputElement>('input.search')!;
    expect(document.activeElement).toBe(search);

    search.value = 'щед';
    search.dispatchEvent(new Event('input'));
    await settle();
    expect(titles()).toEqual(['Щедрик']);
    search.value = 'нема такого';
    search.dispatchEvent(new Event('input'));
    await settle();
    expect(titles()).toEqual([undefined]);
    expect(dialog.querySelector('.rows .empty')?.textContent?.trim()).toBe('Нічого не знайдено.');

    search.value = '';
    search.dispatchEvent(new Event('input'));
    await settle();
    await click(rows()[0].querySelector('button')!);
    expect(lib.currentId()).toBe(b.id);
    expect(navigate).toHaveBeenCalledWith(['/composition']);
    expect(flow.visible()).toBe(false);
  });

  it('shows the error, the known-pages notice (O12) and «Йде калібрування» (start buttons off)', async () => {
    await setup();
    await TestBed.inject(LibrarySession).keep(score(), 'Скан', { pages, scanType: 'exercise' });
    flow.show();
    flow.chooseScan();
    const job = flow.startScan();
    rec.scan.end({ kind: 'ok', score: score(), title: 'Скан', pages, report, scanType: 'composition' });
    await job;
    flow.show();
    TestBed.inject(PlayerSession).error.set('Не вдалося відкрити «x»');
    await settle();
    expect(dialog.querySelector('.notice')?.textContent).toBe('Ці сторінки вже в бібліотеці як вправа — тип не змінено');
    expect(dialog.querySelector('[role="alert"]')?.textContent).toBe('Не вдалося відкрити «x»');

    rec.recBusy.set('calibrate');
    await settle();
    expect(dialog.textContent).toContain('Йде калібрування');
    expect(['Скан…', 'Файл…', 'Запис…', 'Демо'].map((t) => button(t).disabled)).toEqual([true, true, true, true]);
    expect(TestBed.inject(RecordingRecognizer).busy()).toBe('calibrate');
  });
});

import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLibrary, type Library } from '../../../core/library';
import { fixture } from '../../../core/fixtures/load';
import type { ScanReport } from '../../../core/recognition';
import { importMusicXml, type Score } from '../../../core/score';
import { LibrarySession, LIBRARY } from '../../library/library-session';
import { fakeRecognition } from '../../testing/recognition-jobs';
import { SilentTransport } from '../../transport/silent-transport';
import { TRANSPORT } from '../../transport/transport.token';
import { OpenFlow } from '../open-flow';
import { OpenButton } from './open-button';

const score = (): Score => ({ ...importMusicXml(fixture('musicxml/voice-and-bandura.musicxml')), source: 'omr' });
const pages = [{ fileName: 'p1.png', png: new Uint8Array([1, 2, 3]), width: 100, height: 200, scale: 1 }];
const report = { boxedNotes: 3 } as ScanReport;

describe('OpenButton + job chip (O7)', () => {
  let library: Library;
  let rec: ReturnType<typeof fakeRecognition>;
  let flow: OpenFlow;
  let f: ComponentFixture<OpenButton>;
  let el: HTMLElement;
  let navigate: ReturnType<typeof vi.spyOn>;

  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 10));
      await f.whenStable();
    }
  };
  const text = (x: Element | null | undefined) => x?.textContent?.replace(/\s+/g, ' ').trim();
  const button = (label: string) => {
    const b = [...el.querySelectorAll('button')].find((x) => text(x) === label || x.getAttribute('aria-label') === label);
    if (!b) throw new Error(`no button «${label}»`);
    return b;
  };
  const chip = () => el.querySelector<HTMLElement>('app-open-job-chip')!;
  /** A scan started from the dialog and hidden at once. */
  const hiddenScan = async () => {
    flow.show();
    flow.chooseScan();
    const job = flow.startScan();
    rec.scan.run();
    flow.hide();
    await settle();
    return { job };
  };

  beforeEach(async () => {
    library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    rec = fakeRecognition();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: TRANSPORT, useValue: new SilentTransport(() => 0) }, { provide: LIBRARY, useValue: library }, ...rec.providers],
    });
    flow = TestBed.inject(OpenFlow);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    f = TestBed.createComponent(OpenButton);
    el = f.nativeElement;
    await settle();
  });

  afterEach(() => library.close());

  it('primary: «Відкрити» opens the dialog; the chip is hidden without a job', async () => {
    expect(button('Відкрити').classList.contains('primary')).toBe(true);
    expect(chip().hidden).toBe(true);
    button('Відкрити').click();
    expect(flow.visible()).toBe(true);
  });

  it('primary chip: running → progress, click reopens on «working»; done → «Відкрити» opens it; «×» clears', async () => {
    const { job } = await hiddenScan();
    expect(chip().hidden).toBe(false);
    expect(text(chip())).toBe('Розпізнаю сторінку 1 з 2…');
    button('Розпізнаю сторінку 1 з 2…').click();
    expect([flow.visible(), flow.step()]).toEqual([true, 'working']);
    flow.hide();

    rec.scan.end({ kind: 'ok', score: score(), title: 'Скан', pages, report, scanType: 'composition' });
    await job;
    await settle();
    expect([...chip().children].map(text)).toEqual(['Готово: «Скан» —', 'Відкрити', '×']);
    const id = TestBed.inject(LibrarySession).shelf().scans[0].compositions[0].id;
    [...chip().querySelectorAll('button')].find((b) => text(b) === 'Відкрити')!.click();
    await settle();
    expect(TestBed.inject(LibrarySession).currentId()).toBe(id);
    expect(navigate).toHaveBeenCalledWith(['/composition']);
    expect(chip().hidden).toBe(true);
  });

  it('primary chip: failed → «Не вдалося: …»; «×» dismisses', async () => {
    const { job } = await hiddenScan();
    rec.scan.end({ kind: 'failed', message: 'Рушій не знайдено' });
    await job;
    await settle();
    expect(text(chip().querySelector('[role="alert"]'))).toBe('Не вдалося: Рушій не знайдено');
    button('Прибрати').click();
    await settle();
    expect(flow.job()).toBeNull();
    expect(chip().hidden).toBe(true);
  });

  it('icon: the rail tool opens the dialog; a dot while a job runs, red when it failed; no chip text', async () => {
    f.componentRef.setInput('variant', 'icon');
    await settle();
    const tool = button('Відкрити');
    expect(tool.classList.contains('bv-rail-tool')).toBe(true);
    expect(chip()).toBeNull();
    expect(tool.querySelector('.badge')).toBeNull();

    const { job } = await hiddenScan();
    expect(tool.querySelector('.badge')).not.toBeNull();
    expect(tool.title).toBe('Відкрити — Розпізнаю сторінку 1 з 2…');
    rec.scan.end({ kind: 'failed', message: 'Сторінка 2' });
    await job;
    await settle();
    expect(tool.querySelector('.badge')?.classList.contains('failed')).toBe(true);
    tool.click();
    expect(flow.visible()).toBe(true);
  });
});

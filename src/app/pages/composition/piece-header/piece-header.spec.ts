import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { fixture } from '../../../../core/fixtures/load';
import { importMusicXml, type Score } from '../../../../core/score';
import { buildTimeline } from '../../../../core/timeline';
import { createInstrument, MY_BANDURA } from '../../../../core/instrument';
import { openLibrary } from '../../../../core/library';
import { InstrumentSession } from '../../../instrument/instrument-session';
import { LIBRARY } from '../../../library/library-session';
import { OpenFlow } from '../../../open/open-flow';
import type { ScanReport } from '../../../../core/recognition';
import { fakeRecognition } from '../../../testing/recognition-jobs';
import { otherBandura } from '../../../testing/banduras';
import { ScanImport } from '../../../scan/scan-import';
import { DEMO_NAME, PlayerSession, type LoadedPiece } from '../../../session/player-session';
import { RecordingRecognizer } from '../../../transcription/recording-recognizer';
import { SilentTransport } from '../../../transport/silent-transport';
import { TRANSPORT } from '../../../transport/transport.token';
import { PieceHeader, playsOnText, sourceText } from './piece-header';

const myBandura = createInstrument(MY_BANDURA);

const score = (): Score => importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'));
const piece = (s: Score, name = 'Пісня', compositionId: string | null = 'c1'): LoadedPiece => ({
  name,
  score: s,
  timeline: buildTimeline(s, myBandura),
  compositionId,
});

describe('sourceText', () => {
  it('names the source; a scan counts its pages; the demo is «демо»', () => {
    const s = score();
    expect(sourceText(piece(s))).toBe('MusicXML');
    expect(sourceText(piece({ ...s, source: 'midi' }))).toBe('MIDI');
    expect(sourceText(piece({ ...s, source: 'recording' }))).toBe('запис');
    const pages = [1, 3, 2].map((page, index) => ({ ...s.systems[0], index, page }));
    expect(sourceText(piece({ ...s, source: 'omr', systems: pages }))).toBe('скан · 3 сторінки');
    expect(sourceText(piece(s, DEMO_NAME, null))).toBe('демо');
    expect(sourceText(piece(s, DEMO_NAME, 'c1'))).toBe('MusicXML'); // a library entry that happens to be called so
  });
});

describe('playsOnText', () => {
  it('names the bandura in «»', () => {
    expect(playsOnText('Моя бандура')).toBe('грає на «Моя бандура»');
  });
});

describe('PieceHeader on another active bandura (N4)', () => {
  it('ends the meta line with the active bandura; it follows a switch', async () => {
    const library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    await library.saveInstrument(otherBandura());
    await library.setActiveInstrument('druha');
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: TRANSPORT, useValue: new SilentTransport(() => 0) }, { provide: LIBRARY, useValue: library }],
    });
    const instruments = TestBed.inject(InstrumentSession);
    await instruments.ready;
    const f = TestBed.createComponent(PieceHeader);
    const s = score();
    const pages = [1, 2, 7].map((page, index) => ({ ...s.systems[0], index, page }));
    TestBed.inject(PlayerSession).load('Пісня', { ...s, source: 'omr', systems: pages }, 'c1');
    await f.whenStable();
    const meta = () => (f.nativeElement as HTMLElement).querySelector('.meta')?.textContent?.trim();
    expect(meta()).toBe('скан · 7 сторінок · грає на «Друга»');
    await instruments.setActive('my-bandura');
    await f.whenStable();
    expect(meta()).toBe('скан · 7 сторінок · грає на «Моя бандура»');
    library.close();
  });
});

describe('PieceHeader', () => {
  let f: ComponentFixture<PieceHeader>;
  let el: HTMLElement;
  let session: PlayerSession;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: TRANSPORT, useValue: new SilentTransport(() => 0) }],
    });
    session = TestBed.inject(PlayerSession);
    f = TestBed.createComponent(PieceHeader);
    el = f.nativeElement;
    await f.whenStable();
  });

  it('title and meta of the loaded piece, «Нічого не відкрито» without one', async () => {
    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Нічого не відкрито');
    expect(el.querySelector('.meta')).toBeNull();
    session.load('Пісня', score());
    await f.whenStable();
    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Пісня');
    expect(el.querySelector('.meta')?.textContent?.trim()).toBe('MusicXML · грає на «Моя бандура»');
  });

  it('status: scan progress with «Скасувати», recording recognition progress with «Скасувати», the error as an alert', async () => {
    const scan = TestBed.inject(ScanImport);
    const cancel = vi.spyOn(scan, 'cancel');
    const cancelRecording = vi.spyOn(TestBed.inject(RecordingRecognizer), 'cancel');
    scan.phase.set('running');
    TestBed.inject(RecordingRecognizer).busy.set('transcribe');
    session.error.set('Не вдалося відкрити «x»');
    await f.whenStable();
    const status = [...el.querySelectorAll('.status')].map((p) => p.textContent?.trim());
    expect(status).toEqual(['Розпізнаю…Скасувати', 'Розпізнаю…Скасувати']);
    const [scanCancel, recordingCancel] = el.querySelectorAll<HTMLButtonElement>('.status button');
    scanCancel.click();
    expect(cancel).toHaveBeenCalled();
    recordingCancel.click();
    expect(cancelRecording).toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe('Не вдалося відкрити «x»');
  });
});

describe('PieceHeader: the «Відкрити» job chip (O7, O12)', () => {
  it('a hidden job that ended shows «Готово: … — Відкрити» / «Не вдалося: …» with «×»; a running one only the progress line', async () => {
    const library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    const rec = fakeRecognition();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: TRANSPORT, useValue: new SilentTransport(() => 0) }, { provide: LIBRARY, useValue: library }, ...rec.providers],
    });
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const flow = TestBed.inject(OpenFlow);
    const f = TestBed.createComponent(PieceHeader);
    const el = f.nativeElement as HTMLElement;
    const chip = () => el.querySelector<HTMLElement>('app-open-job-chip')!;
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        await new Promise((r) => setTimeout(r, 10));
        await f.whenStable();
      }
    };
    const hiddenScan = async () => {
      flow.show();
      const job = flow.startScan();
      rec.scan.run();
      flow.hide();
      await settle();
      return { job };
    };

    let { job } = await hiddenScan();
    expect(el.querySelector('.status')?.textContent).toContain('Розпізнаю сторінку 1 з 2…');
    expect(chip().hidden).toBe(true);
    rec.scan.end({ kind: 'ok', score: { ...score(), source: 'omr' }, title: 'Скан', report: { boxedNotes: 1 } as ScanReport, scanType: 'composition' });
    await job;
    await settle();
    expect([...chip().children].map((x) => x.textContent?.trim())).toEqual(['Готово: «Скан» —', 'Відкрити', '×']);
    chip().querySelector<HTMLButtonElement>('button')!.click();
    await settle();
    expect(TestBed.inject(PlayerSession).piece()?.name).toBe('Скан');
    expect(chip().hidden).toBe(true);

    ({ job } = await hiddenScan());
    rec.scan.end({ kind: 'failed', message: 'Рушій не знайдено' });
    await job;
    await settle();
    expect(chip().querySelector('[role="alert"]')?.textContent).toBe('Не вдалося: Рушій не знайдено');
    chip().querySelector<HTMLButtonElement>('button[aria-label="Прибрати"]')!.click();
    await settle();
    expect(chip().hidden).toBe(true);
    library.close();
  });
});

import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { MY_BANDURA } from '../../core/instrument';
import { openLibrary, type Library } from '../../core/library';
import { fixture } from '../../core/fixtures/load';
import type { ScanReport } from '../../core/recognition';
import { importMusicXml, type Score } from '../../core/score';
import { InstrumentSession } from '../instrument/instrument-session';
import { LIBRARY, LibrarySession } from '../library/library-session';
import { ScanImport, type ScanResult } from '../scan/scan-import';
import { PlayerSession } from '../session/player-session';
import { fakeCalibration } from '../testing/banduras';
import { RecordingRecognizer, type RecordingResult } from '../transcription/recording-recognizer';
import { SilentTransport } from '../transport/silent-transport';
import { TRANSPORT } from '../transport/transport.token';
import { OpenFlow, knownPagesNotice } from './open-flow';

type Phase = 'idle' | 'picking' | 'running';

/** A recognition job the test drives: 'picking' on start, `run()` = pages / a file were chosen, `end(result)`. */
function fakeJob<R>() {
  const phase = signal<Phase>('idle');
  let settle: (r: R) => void = () => undefined;
  const start = vi.fn(() => {
    phase.set('picking');
    return new Promise<R>((resolve) => (settle = resolve));
  });
  return {
    phase,
    start,
    run: () => phase.set('running'),
    end: (r: R) => {
      phase.set('idle');
      settle(r);
    },
  };
}

const score = (): Score => ({ ...importMusicXml(fixture('musicxml/voice-and-bandura.musicxml')), source: 'omr' });
const report = { boxedNotes: 3 } as ScanReport;
const pages = [{ fileName: 'p1.png', png: new Uint8Array([1, 2, 3]), width: 100, height: 200, scale: 1 }];

describe('OpenFlow («Відкрити», BV-12)', () => {
  let library: Library;
  let flow: OpenFlow;
  let lib: LibrarySession;
  let session: PlayerSession;
  let navigate: ReturnType<typeof vi.spyOn>;
  let scanJob: ReturnType<typeof fakeJob<ScanResult>>;
  let recJob: ReturnType<typeof fakeJob<RecordingResult>>;
  let scan: { cancel: ReturnType<typeof vi.fn>; alignAfterLoad: ReturnType<typeof vi.fn> };
  let recognizer: { busy: ReturnType<typeof signal<'calibrate' | 'transcribe' | null>>; cancel: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    localStorage.clear();
    library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    scanJob = fakeJob<ScanResult>();
    recJob = fakeJob<RecordingResult>();
    const recBusy = signal<'calibrate' | 'transcribe' | null>(null);
    scan = { cancel: vi.fn(), alignAfterLoad: vi.fn(() => true) };
    recognizer = { busy: recBusy, cancel: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: TRANSPORT, useValue: new SilentTransport(() => 0) },
        { provide: LIBRARY, useValue: library },
        {
          provide: ScanImport,
          useValue: {
            available: true,
            phase: scanJob.phase,
            busy: computed(() => scanJob.phase() !== 'idle'),
            progressText: computed(() => (scanJob.phase() === 'running' ? 'Розпізнаю сторінку 1 з 2…' : '')),
            open: scanJob.start,
            ...scan,
          },
        },
        {
          provide: RecordingRecognizer,
          useValue: {
            busy: recBusy,
            phase: recJob.phase,
            progressText: signal('Розпізнаю…'),
            openRecording: vi.fn(() => {
              recBusy.set('transcribe');
              return recJob.start().finally(() => recBusy.set(null));
            }),
            cancel: recognizer.cancel,
          },
        },
      ],
    });
    flow = TestBed.inject(OpenFlow);
    lib = TestBed.inject(LibrarySession);
    session = TestBed.inject(PlayerSession);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });
  afterEach(() => library.close());

  it('steps: show → choose, scan-type and library with «Назад»; show clears the error and the type', () => {
    session.error.set('старе');
    flow.scanType.set('exercise');
    flow.show();
    expect([flow.visible(), flow.step(), flow.error(), flow.scanType()]).toEqual([true, 'choose', null, 'composition']);
    flow.chooseScan();
    expect(flow.step()).toBe('scan-type');
    flow.back();
    flow.openLibrary();
    expect(flow.step()).toBe('library');
    flow.back();
    expect(flow.step()).toBe('choose');
    flow.hide();
    expect(flow.visible()).toBe(false);
  });

  it('scan: picking → working; a second start of anything is refused; OS dialog closed → back on scan-type', async () => {
    flow.show();
    flow.chooseScan();
    flow.scanType.set('exercise');
    const job = flow.startScan();
    expect(scanJob.start).toHaveBeenCalledWith({ scanType: 'exercise' });
    expect(flow.step()).toBe('picking');
    expect(flow.canStart()).toBe(false);
    scanJob.run();
    expect(flow.step()).toBe('working');
    expect(flow.job()).toEqual({ state: 'running', kind: 'scan', text: 'Розпізнаю сторінку 1 з 2…' });

    await flow.startScan();
    await flow.startRecording();
    await flow.openDemo();
    expect(scanJob.start).toHaveBeenCalledOnce();
    expect(recJob.start).not.toHaveBeenCalled();
    expect(session.piece()).toBeNull();

    scanJob.end({ kind: 'picked-none' });
    await job;
    expect([flow.step(), flow.job(), flow.error()]).toEqual(['scan-type', null, null]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shown job (O4): player → library with the type → align → «Композиція», dialog closed', async () => {
    flow.show();
    flow.chooseScan();
    flow.scanType.set('exercise');
    const job = flow.startScan();
    scanJob.run();
    const s = score();
    scanJob.end({ kind: 'ok', score: s, title: 'Етюд', pages, report, scanType: 'exercise' });
    await job;
    expect(session.piece()?.score).toBe(s);
    expect(lib.shelf().scans.map((x) => [x.title, x.type])).toEqual([['Етюд', 'exercise']]);
    expect(lib.currentId()).toBe(lib.shelf().scans[0].compositions[0].id);
    expect(scan.alignAfterLoad).toHaveBeenCalledWith(s, report);
    expect(navigate).toHaveBeenCalledWith(['/composition']);
    expect([flow.visible(), flow.step(), flow.job(), flow.notice()]).toEqual([false, 'choose', null, null]);
  });

  it('hidden job (O7): saved only, the player untouched; «Готово» opens it', async () => {
    const playing = importMusicXml(fixture('musicxml/no-time-signature.musicxml'));
    session.load('Грає', playing);
    flow.show();
    flow.chooseScan();
    const job = flow.startScan();
    scanJob.run();
    flow.hide();
    flow.show(); // O11: back on the running job
    expect([flow.step(), flow.scanType()]).toEqual(['working', 'composition']);
    flow.hide();

    scanJob.end({ kind: 'ok', score: score(), title: 'Скан', pages, report, scanType: 'composition' });
    await job;
    expect(session.piece()?.score).toBe(playing);
    expect(scan.alignAfterLoad).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    const [entry] = lib.shelf().scans;
    const id = entry.compositions[0].id;
    expect(flow.job()).toEqual({ state: 'done', title: 'Скан', compositionId: id });

    await flow.openDone();
    expect(lib.currentId()).toBe(id);
    expect(flow.job()).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/composition']);
  });

  it('failed: shown → the error in the dialog, stays on choose; hidden → the job chip says so', async () => {
    flow.show();
    let job = flow.startScan();
    scanJob.end({ kind: 'failed', message: 'Рушій не знайдено' });
    await job;
    expect([flow.visible(), flow.step(), flow.error(), flow.job()]).toEqual([true, 'choose', 'Рушій не знайдено', null]);

    job = flow.startScan();
    expect(flow.error()).toBeNull(); // a new start clears it
    flow.hide();
    scanJob.end({ kind: 'failed', message: 'Сторінка 2' });
    await job;
    expect(flow.job()).toEqual({ state: 'failed', message: 'Сторінка 2' });
    expect(flow.error()).toBeNull();
    flow.dismissJob();
    expect(flow.job()).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('cancel (O8): «Скасувати» reaches the running job; cancelled (also a late result) → choose, no error, nothing saved', async () => {
    flow.show();
    flow.chooseScan();
    const job = flow.startScan();
    scanJob.run();
    flow.cancelJob();
    expect(scan.cancel).toHaveBeenCalledOnce();
    expect(recognizer.cancel).not.toHaveBeenCalled();
    scanJob.end({ kind: 'cancelled' });
    await job;
    expect([flow.visible(), flow.step(), flow.error(), flow.job()]).toEqual([true, 'choose', null, null]);
    expect(lib.shelf().scans).toEqual([]);
    flow.cancelJob(); // no job: nothing
    expect(scan.cancel).toHaveBeenCalledOnce();
  });

  it('known pages, another type (O12): the stored type stays and a notice says so', async () => {
    await lib.keep(score(), 'Скан', { pages, scanType: 'exercise' });
    flow.show();
    flow.chooseScan();
    const job = flow.startScan();
    scanJob.end({ kind: 'ok', score: score(), title: 'Скан', pages, report, scanType: 'composition' });
    await job;
    expect(lib.shelf().scans.map((x) => x.type)).toEqual(['exercise']);
    expect(flow.notice()).toBe(knownPagesNotice('exercise'));
    expect(knownPagesNotice('exercise')).toBe('Ці сторінки вже в бібліотеці як вправа — тип не змінено');
  });

  it('a calibration running (O11) blocks every start', async () => {
    recognizer.busy.set('calibrate');
    flow.show();
    expect([flow.blockedBy(), flow.canStart()]).toEqual(['calibrate', false]);
    await flow.startScan();
    await flow.startRecording();
    expect(scanJob.start).not.toHaveBeenCalled();
    expect(recJob.start).not.toHaveBeenCalled();
  });

  it('recording: needs a calibration (O13); picking → working → «Скасувати» → choose; a shown result loads + saves + navigates', async () => {
    const instruments = TestBed.inject(InstrumentSession);
    await instruments.ready;
    expect(flow.canRecord()).toBe(false);
    await instruments.saveCalibration(fakeCalibration(MY_BANDURA), 'fake.wav');
    expect(flow.canRecord()).toBe(true);

    flow.show();
    let job = flow.startRecording();
    expect([flow.step(), flow.blockedBy()]).toEqual(['picking', 'recording']);
    recJob.run();
    expect(flow.step()).toBe('working');
    flow.cancelJob();
    expect(recognizer.cancel).toHaveBeenCalledOnce();
    recJob.end({ kind: 'cancelled' });
    await job;
    expect([flow.step(), flow.error(), flow.canStart()]).toEqual(['choose', null, true]);

    job = flow.startRecording();
    recJob.end({ kind: 'picked-none' });
    await job;
    expect(flow.step()).toBe('choose');

    job = flow.startRecording();
    recJob.run();
    const s: Score = { ...score(), source: 'recording' };
    recJob.end({ kind: 'ok', score: s, title: 'chords', recording: { fileName: 'chords.wav', sampleRate: 48000, duration: 5 } });
    await job;
    expect(session.piece()?.score).toBe(s);
    expect(lib.shelf().recordings.map((c) => c.title)).toEqual(['chords']);
    expect(navigate).toHaveBeenCalledWith(['/composition']);
    expect(flow.visible()).toBe(false);
  });

  it('file / library entry (O14): an error keeps the dialog on choose; a gone entry → error + fresh list; a good one → «Композиція»', async () => {
    flow.show();
    await flow.openFile(new File(['не ноти'], 'x.musicxml'));
    expect(flow.error()).toBeTruthy();
    expect([flow.visible(), flow.step()]).toEqual([true, 'choose']);
    expect(navigate).not.toHaveBeenCalled();

    await lib.keep(score(), 'Збережене');
    flow.openLibrary();
    await vi.waitFor(() => expect(flow.rows().map((r) => r.title)).toEqual(['Збережене']));
    const id = flow.rows()[0].id;
    await flow.openEntry('gone');
    expect(flow.error()).toBe('Цього запису вже немає в бібліотеці.');
    expect(flow.visible()).toBe(true);

    await flow.openEntry(id);
    expect(lib.currentId()).toBe(id);
    expect(flow.error()).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/composition']);
    expect(flow.visible()).toBe(false);
    flow.show();
    flow.openLibrary();
    expect(flow.rows()[0]).toMatchObject({ id, current: true });
  });
});

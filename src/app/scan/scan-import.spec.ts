import { TestBed } from '@angular/core/testing';
import { fixture } from '../../core/fixtures/load';
import type { RecognizeProgress, RecognizeResult } from '../desktop/desktop-api';
import { PlayerSession } from '../session/player-session';
import { SilentTransport } from '../transport/silent-transport';
import { TRANSPORT } from '../transport/transport.token';
import { ScanImport } from './scan-import';

/** A fake bridge whose `recognizeScan` resolves when the test says so. */
function fakeDesktop() {
  let listener: ((p: RecognizeProgress) => void) | null = null;
  let settle: (r: RecognizeResult | null) => void = () => undefined;
  const api = {
    recognizeScan: vi.fn(() => new Promise<RecognizeResult | null>((r) => (settle = r))),
    cancelRecognize: vi.fn(async () => undefined),
    onRecognizeProgress: vi.fn((l: (p: RecognizeProgress) => void) => {
      listener = l;
      return () => (listener = null);
    }),
  };
  return {
    api,
    progress: (page = 1, total = 2) => listener?.({ page, total, fileName: `p${page}.png`, phase: 'recognize' }),
    resolve: (r: RecognizeResult | null) => settle(r),
  };
}

const page = (image = true) => ({
  fileName: 'p1.png',
  musicXml: [fixture('omr/audiveris/p1.musicxml')],
  omrSheet: fixture('omr/audiveris/p1.sheet.xml'),
  image: image ? { png: new Uint8Array([1, 2, 3]), width: 2380, height: 3590, scale: 1 } : null,
});

describe('ScanImport', () => {
  let desktop: ReturnType<typeof fakeDesktop>;
  let scan: ScanImport;

  beforeEach(() => {
    desktop = fakeDesktop();
    window.banduraDesktop = desktop.api as unknown as typeof window.banduraDesktop;
    TestBed.configureTestingModule({ providers: [{ provide: TRANSPORT, useValue: new SilentTransport(() => 0) }] });
    scan = TestBed.inject(ScanImport);
  });
  afterEach(() => delete window.banduraDesktop);

  it('phases: picking while the OS dialog is open, running from the first progress event; the result is returned, nothing loaded', async () => {
    const job = scan.open({ scanType: 'exercise' });
    expect(scan.phase()).toBe('picking');
    expect(scan.busy()).toBe(true);
    expect(scan.progressText()).toBe('Вибір сторінок…');
    desktop.progress(1, 2);
    expect(scan.phase()).toBe('running');
    expect(scan.progressText()).toBe('Розпізнаю сторінку 1 з 2…');
    desktop.resolve({ ok: true, pages: [page()] });
    const r = await job;
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.scanType).toBe('exercise');
    expect(r.score.source).toBe('omr');
    expect(r.title).toBeTruthy();
    expect(r.pages?.map((p) => p.fileName)).toEqual(['p1.png']);
    expect(r.report.boxedNotes).toBeGreaterThan(0);
    expect(scan.phase()).toBe('idle');
    expect(scan.progressText()).toBe('');
    expect(TestBed.inject(PlayerSession).piece()).toBeNull();
  });

  it('a page without PNG → no pages in the result', async () => {
    const job = scan.open({ scanType: 'composition' });
    desktop.resolve({ ok: true, pages: [page(false)] });
    const r = await job;
    expect(r.kind === 'ok' && r.pages).toBeUndefined();
  });

  it('OS dialog closed → picked-none', async () => {
    const job = scan.open({ scanType: 'composition' });
    desktop.resolve(null);
    expect(await job).toEqual({ kind: 'picked-none' });
    expect(scan.busy()).toBe(false);
  });

  it('a second open while busy fails without reaching main', async () => {
    const job = scan.open({ scanType: 'composition' });
    expect(await scan.open({ scanType: 'composition' })).toEqual({ kind: 'failed', message: 'Розпізнавання вже триває.' });
    expect(desktop.api.recognizeScan).toHaveBeenCalledTimes(1);
    desktop.resolve(null);
    await job;
  });

  it('late cancel (critic #6): a result arriving after «Скасувати» is dropped', async () => {
    const job = scan.open({ scanType: 'composition' });
    desktop.progress();
    scan.cancel();
    expect(desktop.api.cancelRecognize).toHaveBeenCalledTimes(1);
    desktop.resolve({ ok: true, pages: [page()] });
    expect(await job).toEqual({ kind: 'cancelled' });
    expect(scan.busy()).toBe(false);
  });

  it('a cancel before the pages were chosen is repeated on the first progress event; main\'s own «cancelled» → cancelled', async () => {
    const job = scan.open({ scanType: 'composition' });
    scan.cancel();
    desktop.progress();
    expect(desktop.api.cancelRecognize).toHaveBeenCalledTimes(2);
    desktop.resolve({ ok: false, error: { kind: 'cancelled' } });
    expect(await job).toEqual({ kind: 'cancelled' });
  });

  it('a failed page → failed with the message; cancel without a job is a no-op', async () => {
    scan.cancel();
    expect(desktop.api.cancelRecognize).not.toHaveBeenCalled();
    const job = scan.open({ scanType: 'composition' });
    desktop.resolve({ ok: false, error: { kind: 'page-failed', page: 2, fileName: 'p2.png', message: 'немає станів', log: '' } });
    expect(await job).toEqual({ kind: 'failed', message: 'Не вдалося розпізнати сторінку 2 («p2.png»): немає станів' });
  });

  it('alignAfterLoad aligns only the playing score with boxed notes', async () => {
    const job = scan.open({ scanType: 'composition' });
    desktop.resolve({ ok: true, pages: [page()] });
    const r = await job;
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(scan.alignAfterLoad(r.score, r.report)).toBe(false); // not loaded
    const session = TestBed.inject(PlayerSession);
    session.load(r.title, r.score);
    expect(scan.alignAfterLoad(r.score, { ...r.report, boxedNotes: 0 })).toBe(false);
    scan.alignAfterLoad(r.score, r.report);
    expect(session.error()).toBeNull();
  });
});

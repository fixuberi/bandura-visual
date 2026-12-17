import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { fixture } from '../../../../core/fixtures/load';
import { importMusicXml, type Score } from '../../../../core/score';
import { buildTimeline } from '../../../../core/timeline';
import { createInstrument, MY_BANDURA } from '../../../../core/instrument';
import { openLibrary } from '../../../../core/library';
import { InstrumentSession } from '../../../instrument/instrument-session';
import { LIBRARY } from '../../../library/library-session';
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

  it('status: scan progress with «Скасувати», recording recognition progress, the error as an alert', async () => {
    const scan = TestBed.inject(ScanImport);
    const cancel = vi.spyOn(scan, 'cancel');
    scan.phase.set('running');
    TestBed.inject(RecordingRecognizer).busy.set('transcribe');
    session.error.set('Не вдалося відкрити «x»');
    await f.whenStable();
    const status = [...el.querySelectorAll('.status')].map((p) => p.textContent?.trim());
    expect(status).toEqual(['Розпізнаю…Скасувати', 'Розпізнаю…']);
    el.querySelector<HTMLButtonElement>('.status button')!.click();
    expect(cancel).toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe('Не вдалося відкрити «x»');
  });
});

import { TestBed } from '@angular/core/testing';
import { createInstrument, MY_BANDURA } from '../../core/instrument';
import { fixture } from '../../core/fixtures/load';
import { scoreFromScan } from '../../core/recognition';
import { Fraction, type Score } from '../../core/score';
import { buildTimeline } from '../../core/timeline';
import { EditSession } from '../editing/edit-session';
import { keyAction } from '../editing/keyboard';
import { LIBRARY } from '../library/library-session';
import { PlayerSession } from '../session/player-session';
import { SilentTransport } from '../transport/silent-transport';
import { TRANSPORT } from '../transport/transport.token';
import { ScanIndex } from './model/scan-index';
import { ScanLink } from './scan-link';
import { revealScroll, zoomByWheel, zoomIn, zoomOut, ZOOM_MAX, ZOOM_MIN } from './view/zoom';

const myBandura = createInstrument(MY_BANDURA);

const scanned = (): Score =>
  scoreFromScan([{ parts: [fixture('omr/audiveris/p1.musicxml')], omrSheet: fixture('omr/audiveris/p1.sheet.xml') }]).score;

describe('ScanIndex', () => {
  const score = scanned();
  const timeline = buildTimeline(score, myBandura);
  const index = new ScanIndex(score, timeline);
  const bandura = score.notes.find((n) => n.partId === 'P1' && n.scanBox && !n.grace)!;
  const voice = score.notes.find((n) => n.partId === 'P2' && n.scanBox)!;

  it('рамки по сторінках; нота голосу не редагується', () => {
    expect(index.size).toBe(score.notes.filter((n) => n.scanBox).length);
    expect(index.boxes(1).length).toBe(index.size);
    expect(index.boxes(2)).toEqual([]);
    expect(index.box(bandura.id)).toMatchObject({ page: 1, editable: true });
    expect(index.box(voice.id)!.editable).toBe(false);
    expect(new ScanIndex(null, null).size).toBe(0);
  });

  it('клік: всередині рамки, поруч у межах допуску, далеко - нічого', () => {
    const b = index.box(bandura.id)!;
    expect(index.hit(1, b.x + b.w / 2, b.y + b.h / 2)?.id).toBe(bandura.id);
    expect(index.hit(1, b.x - 4, b.y + b.h / 2, 6)?.id).toBe(bandura.id);
    expect(index.hit(1, 5, 5, 6)).toBeNull();
    expect(index.hit(2, b.x + 1, b.y + 1, 6)).toBeNull();
  });

  it('секунда старту й ноти, що звучать', () => {
    const t = index.secondsOf(bandura.id)!;
    expect(t).toBeCloseTo((Fraction.toNumber(bandura.start) * 60) / score.tempoBpm, 6);
    expect(index.soundingAt(t + 0.001)).toContain(bandura.id);
    expect(index.soundingAt(-1)).toEqual([]);
    expect(index.secondsOf('немає')).toBeNull();
  });
});

describe('ScanIndex.leadingAt', () => {
  const note = (id: string, partId: string) => ({ id, partId, scanBox: { page: 1, bbox: [0, 0, 1, 1] } });
  const score = { parts: [{ id: 'P1', role: 'bandura' }], notes: [note('held', 'P2'), note('a', 'P1'), note('b', 'P1'), note('v', 'P2'), note('c', 'P1')] } as unknown as Score;
  const timeline = {
    events: [
      { noteId: 'a', tOn: 1, tOff: 2 },
      { noteId: 'b', tOn: 1.0004, tOff: 2 },
      { noteId: 'c', tOn: 2, tOff: 3 },
    ],
    melody: [
      { noteId: 'held', tOn: 0, tOff: 5 },
      { noteId: 'v', tOn: 1, tOff: 2 },
    ],
    missing: [],
  } as unknown as ReturnType<typeof buildTimeline>;
  const index = new ScanIndex(score, timeline);

  it('найновіший початок: акорд + голос разом, тримана нота не входить', () => {
    expect(index.soundingAt(1.5).sort()).toEqual(['a', 'b', 'held', 'v']);
    expect(index.leadingAt(1.5).sort()).toEqual(['a', 'b', 'v']);
    expect(index.leadingAt(2.5)).toEqual(['c']);
  });

  it('до першої ноти порожньо', () => {
    expect(index.leadingAt(-1)).toEqual([]);
  });
});

describe('zoom / прокрутка', () => {
  it('кроки й межі', () => {
    expect(zoomIn(1)).toBe(1.25);
    expect(zoomOut(1)).toBe(0.8);
    expect(zoomIn(ZOOM_MAX)).toBe(ZOOM_MAX);
    expect(zoomOut(ZOOM_MIN)).toBe(ZOOM_MIN);
    expect(zoomByWheel(1, -100)).toBeGreaterThan(1);
    expect(zoomByWheel(1, 100)).toBeLessThan(1);
  });

  it('видима рамка - не гортати; невидима - по центру', () => {
    const view = { top: 0, left: 0, width: 400, height: 600 };
    expect(revealScroll({ x: 100, y: 100, w: 10, h: 10 }, view)).toBeNull();
    expect(revealScroll({ x: 100, y: 1500, w: 10, h: 10 }, view)).toEqual({ top: 1205, left: 0 });
    expect(revealScroll({ x: 900, y: 100, w: 10, h: 10 }, view)).toEqual({ top: 0, left: 705 });
  });
});

describe('ScanLink + EditSession', () => {
  let link: ScanLink;
  let edit: EditSession;
  let session: PlayerSession;
  let transport: SilentTransport;
  let score: Score;

  beforeEach(() => {
    transport = new SilentTransport(() => 0);
    TestBed.configureTestingModule({
      providers: [
        { provide: TRANSPORT, useValue: transport },
        { provide: LIBRARY, useValue: null },
      ],
    });
    link = TestBed.inject(ScanLink);
    edit = TestBed.inject(EditSession);
    session = TestBed.inject(PlayerSession);
    score = scanned();
    session.load('Скан', score);
  });

  const late = () => score.notes.filter((n) => n.partId === 'P1' && n.scanBox && !n.grace && n.start.n > 0)[5];

  it('клік по рамці бандури: виділення + перехід плеєра + фокус', () => {
    const n = late();
    link.pick(n.id);
    expect([...edit.selection()]).toEqual([n.id]);
    expect(transport.state().position).toBeCloseTo((Fraction.toNumber(n.start) * 60) / score.tempoBpm, 6);
    expect(link.focus()?.id).toBe(n.id);
  });

  it('голос: перехід і фокус, але без виділення', () => {
    const v = score.notes.find((n) => n.partId === 'P2' && n.scanBox)!;
    link.pick(v.id);
    expect(edit.selection().size).toBe(0);
    expect(link.focus()?.id).toBe(v.id);
  });

  it('reveal: лише нота з рамкою; той самий id - новий seq (знову гортати)', () => {
    link.reveal('немає');
    expect(link.focus()).toBeNull();
    const n = late();
    link.reveal(n.id);
    const first = link.focus()!.seq;
    link.reveal(n.id);
    expect(link.focus()!.seq).toBeGreaterThan(first);
  });

  it('«Зсунути далі» і «Вирівняти»: правки з undo; клавіші [ ] A', () => {
    const n = late();
    edit.select([n.id]);
    expect(edit.shiftRest(1)).toBe(true);
    const moved = session.piece()!.score.notes.find((x) => x.id === n.id)!;
    expect(Fraction.toString(moved.start)).toBe(Fraction.toString(Fraction.add(n.start, edit.grid().step)));
    expect(edit.undo()).toBe(true);
    expect(session.piece()!.score).toBe(score);

    expect(edit.align(true)).toBe(true);
    expect(session.piece()!.score).not.toBe(score);
    expect(edit.undo()).toBe(true);

    const k = (key: string) => keyAction({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }, true);
    expect([k('['), k('ї'), k('a'), k('ф')]).toEqual(['shift-earlier', 'shift-later', 'align', 'align']);
    expect(keyAction({ key: '[', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }, false)).toBeNull();
  });
});

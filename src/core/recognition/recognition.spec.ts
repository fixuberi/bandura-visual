import { createInstrument, MY_BANDURA } from '../instrument';
import { fixture } from '../fixtures/load';
import { buildTimeline } from '../timeline';
import { exportMusicXml, Fraction, importMusicXml, type Score } from '../score';
import { scoreFromScan, titleFromFileName } from './index';

const myBandura = createInstrument(MY_BANDURA);

const page = (n: string) => fixture(`omr/audiveris/${n}.musicxml`);

describe('scoreFromScan (Audiveris, сторінки 1-3 без маскування голосу)', () => {
  const { score, report } = scoreFromScan([page('p1'), page('p2'), page('p3')], { firstFileName: 'супрун 1.png' });
  const timeline = buildTimeline(score, myBandura);

  it('збирає три сторінки по 4 системи', () => {
    expect(report.pages).toBe(3);
    expect(report.systemsPerPage).toEqual([4, 4, 4]);
    expect(report.systems).toBe(12);
    expect(score.systems.map((s) => s.page)).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3]);
  });

  const voiceId = score.parts.find((p) => p.role === 'voice')?.id;
  const bandura = score.notes.filter((n) => n.partId !== voiceId);
  const voice = score.notes.filter((n) => n.partId === voiceId);

  it('два нижні стани - бандура (без тексту), стан над ними - голос (з текстом)', () => {
    expect(report.droppedStaves).toBe(0);
    expect(score.parts.map((p) => p.role)).toEqual(['bandura', 'voice']);
    expect(bandura.some((n) => n.lyric)).toBe(false);
    expect(new Set(bandura.map((n) => n.staff))).toEqual(new Set(['treble', 'bass']));
    expect(report.voiceNotes).toBe(voice.length);
    expect(voice.length).toBeGreaterThan(120);
    expect(voice.filter((n) => n.lyric).length).toBeGreaterThan(voice.length / 2);
    expect(voice.every((n) => n.pitchMidi >= 55 && n.pitchMidi <= 84)).toBe(true); // голос, не бас
  });

  it('голос по сторінках; система без голосу (стор. 1, сист. 1) - без його нот', () => {
    const perPage = ['p1', 'p2', 'p3'].map((p) => scoreFromScan([page(p)]).report.voiceNotes);
    console.info(`omr голос по сторінках: ${perPage.join(' + ')}`);
    perPage.forEach((n) => expect(n).toBeGreaterThan(30));
    expect(perPage.reduce((a, b) => a + b)).toBe(report.voiceNotes);
    const s1 = score.systems[0];
    expect(voice.some((n) => Fraction.cmp(n.start, s1.end) < 0)).toBe(false);
    expect(bandura.some((n) => Fraction.cmp(n.start, s1.end) < 0)).toBe(true);
  });

  it('голос іде в melody, не в events і не в missing', () => {
    const ids = new Set(voice.map((n) => n.id));
    expect(timeline.melody).toHaveLength(voice.length);
    expect(timeline.events.some((e) => ids.has(e.noteId))).toBe(false);
    expect(timeline.missing.some((n) => ids.has(n.id))).toBe(false);
  });

  it('експорт -> імпорт MusicXML зберігає голос', () => {
    const again = importMusicXml(exportMusicXml(score));
    const view = (s: Score, role: 'voice' | 'bandura') => {
      const id = s.parts.find((p) => p.role === role)!.id;
      return s.notes
        .filter((n) => n.partId === id)
        .map((n) => `${n.pitchMidi}@${Fraction.toString(n.start)}+${Fraction.toString(n.duration)} ${n.lyric ?? ''}`)
        .sort();
    };
    expect(again.parts.map((p) => p.role)).toEqual(['bandura', 'voice']);
    expect(view(again, 'voice')).toEqual(view(score, 'voice'));
    expect(view(again, 'bandura')).toEqual(view(score, 'bandura'));
    expect(again.systems.map((s) => Fraction.toString(s.start))).toEqual(score.systems.map((s) => Fraction.toString(s.start)));
  });

  it('кількість нот бандури того ж порядку, що в еталона (395 + 170)', () => {
    console.info(`omr p1-3: ${report.notes} нот (голос ${report.voiceNotes}), ${timeline.missing.length} без струни`);
    expect(bandura.length).toBeGreaterThan(300);
    expect(bandura.length).toBeLessThan(900);
  });

  it('джерело, назва, темп, таймлайн', () => {
    expect(score.source).toBe('omr');
    expect(score.title).toBe('супрун');
    expect(score.tempoBpm).toBeGreaterThan(0);
    expect(timeline.events.length).toBeGreaterThan(0);
    expect(timeline.duration).toBeGreaterThan(0);
  });
});

describe('scoreFromScan: одна партія з двома станами (сторінка 7)', () => {
  it('читається без відкидання і без голосу', () => {
    const { score, report } = scoreFromScan([page('p7-masked')]);
    expect(report.droppedStaves).toBe(0);
    expect(report.voiceNotes).toBe(0);
    expect(score.parts.map((p) => p.role)).toEqual(['bandura']);
    expect(report.pages).toBe(1);
    expect(score.notes.length).toBeGreaterThan(20);
    expect(new Set(score.notes.map((n) => n.staff))).toEqual(new Set(['treble', 'bass']));
  });
});

describe('scoreFromScan: частини mvt однієї сторінки', () => {
  it('рахуються однією сторінкою', () => {
    const { report } = scoreFromScan([[page('p1'), page('p2')]]);
    expect(report.pages).toBe(1);
    expect(report.systems).toBe(8);
  });
  it('сторінка без голосу між сторінками з голосом: такти партій не зсуваються', () => {
    const { score } = scoreFromScan([page('p1'), page('p7-masked'), page('p2')]);
    expect(score.parts.map((p) => p.role)).toEqual(['bandura', 'voice']);
    const p7 = score.systems.filter((s) => s.page === 2);
    const voiceId = score.parts.find((p) => p.role === 'voice')!.id;
    const voiceOnP7 = score.notes.filter(
      (n) => n.partId === voiceId && p7.some((s) => Fraction.cmp(n.start, s.start) >= 0 && Fraction.cmp(n.start, s.end) < 0),
    );
    expect(voiceOnP7).toEqual([]);
  });
  it('порожній вхід - помилка', () => {
    expect(() => scoreFromScan([])).toThrow();
  });
});

describe('titleFromFileName', () => {
  it.each([
    ['супрун 1.png', 'супрун'],
    ['Про Супруна_03.jpg', 'Про Супруна'],
    ['page-12.tif', 'page-12'],
    ['пісня.png', 'пісня'],
  ])('%s -> %s', (name, title) => {
    expect(titleFromFileName(name)).toBe(title);
  });
});

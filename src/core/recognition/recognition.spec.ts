import { myBandura } from '../instrument';
import { fixture } from '../fixtures/load';
import { buildTimeline } from '../timeline';
import { scoreFromScan, titleFromFileName } from './index';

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

  it('лишає два нижні стани, голос відкидає', () => {
    expect(report.droppedStaves).toBe(3);
    expect(score.parts).toHaveLength(1);
    expect(score.parts[0].role).toBe('bandura');
    expect(score.notes.some((n) => n.lyric)).toBe(false);
    expect(new Set(score.notes.map((n) => n.staff))).toEqual(new Set(['treble', 'bass']));
  });

  it('кількість нот того ж порядку, що в еталона (395 + 170)', () => {
    console.info(`omr p1-3: ${report.notes} нот, ${timeline.missing.length} без струни`);
    expect(report.notes).toBeGreaterThan(300);
    expect(report.notes).toBeLessThan(900);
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
  it('читається без відкидання', () => {
    const { score, report } = scoreFromScan([page('p7-masked')]);
    expect(report.droppedStaves).toBe(0);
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

import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import type { MeasuredString } from '../../../core/recognition/recording';
import { MY_BANDURA } from '../../../core/instrument';
import { openLibrary, type Library } from '../../../core/library';
import { InstrumentSession } from '../../instrument/instrument-session';
import { LIBRARY } from '../../library/library-session';
import { fakeCalibration, otherBandura, saveOtherBandura } from '../../testing/banduras';
import { SilentTransport } from '../../transport/silent-transport';
import { TRANSPORT } from '../../transport/transport.token';
import { RecordingRecognizer, type PendingCalibration } from '../recording-recognizer';
import { CalibrationPanel } from './calibration-panel';

/** The dialog only (I12, I13): a fake recognizer drives it; banduras come from InstrumentSession on fake-indexeddb. */
describe('CalibrationPanel', () => {
  let library: Library;
  let instruments: InstrumentSession;

  const fakeRecognizer = () => {
    const panelTarget = signal<string | null>(null);
    return {
      pending: signal<PendingCalibration | null>(null),
      panelOpen: signal(false),
      panelTarget,
      panelBandura: computed(() => instruments.bandura(panelTarget())),
      busy: signal(null),
      lastTake: signal(null),
      progressText: signal(''),
      openPanel(id?: string) {
        panelTarget.set(id ?? null);
        this.panelOpen.set(true);
      },
      saveCalibration: vi.fn(async () => true),
      discardPending: vi.fn(),
      pickFile: vi.fn(),
      calibrate: vi.fn(),
    };
  };
  let rec: ReturnType<typeof fakeRecognizer>;

  beforeEach(async () => {
    library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    await saveOtherBandura(library);
    await library.saveCalibration(fakeCalibration(otherBandura()), 'druha.wav');
    TestBed.configureTestingModule({
      providers: [
        { provide: TRANSPORT, useValue: new SilentTransport(() => 0) },
        { provide: LIBRARY, useValue: library },
        { provide: RecordingRecognizer, useFactory: () => (rec = fakeRecognizer()) },
      ],
    });
    instruments = TestBed.inject(InstrumentSession);
    TestBed.inject(RecordingRecognizer);
    await instruments.ready;
  });
  afterEach(() => library.close());

  const open = async (id?: string) => {
    const f = TestBed.createComponent(CalibrationPanel);
    rec.openPanel(id);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    return { f, el, dialog: el.querySelector('dialog')!, heading: () => el.querySelector('h2')!.textContent!.trim() };
  };

  it('has no button of its own; opens for the target bandura with its current calibration', async () => {
    const { el, dialog, heading } = await open('druha');
    expect(el.querySelector(':scope > button')).toBeNull();
    expect(dialog.open || dialog.hasAttribute('open')).toBe(true);
    expect(heading()).toBe('Калібрування струн — «Друга»');
    expect(el.textContent).toContain('Зараз: druha.wav');
    expect(el.textContent).not.toContain('Збережених калібрувань');
    expect(el.textContent).toContain('Звучатиме, коли бандура стане активною.'); // «Друга» is not the active one
  });

  it('without a target: the active bandura, not calibrated', async () => {
    const { el, heading } = await open();
    expect(heading()).toBe('Калібрування струн — «Моя бандура»');
    expect(el.textContent).toContain('Ще не відкалібровано');
    expect(el.textContent).toContain('за ним одразу звучать струни');
  });

  it('a pending result names its own bandura (the name it was measured under); a save closes the dialog', async () => {
    const { f, el, dialog, heading } = await open();
    rec.pending.set({
      fileName: 'take.wav',
      instrumentId: 'druha',
      name: 'Друга (тоді)',
      result: { strings: [], problems: [], calibration: fakeCalibration(otherBandura()) },
    });
    await f.whenStable();
    expect(heading()).toBe('Калібрування струн — «Друга (тоді)»');
    expect(el.textContent).toContain('Зараз: druha.wav');

    el.querySelector<HTMLButtonElement>('button.save')!.click();
    await vi.waitFor(() => expect(rec.panelOpen()).toBe(false));
    expect(rec.saveCalibration).toHaveBeenCalledTimes(1);
    expect(dialog.open || dialog.hasAttribute('open')).toBe(false);
  });

  it('a failed save keeps the dialog open', async () => {
    const { f, el } = await open();
    rec.saveCalibration.mockResolvedValueOnce(false);
    rec.pending.set({ fileName: 'take.wav', instrumentId: MY_BANDURA.id, name: 'Моя бандура', result: { strings: [], problems: [], calibration: fakeCalibration(MY_BANDURA) } });
    await f.whenStable();
    el.querySelector<HTMLButtonElement>('button.save')!.click();
    await f.whenStable();
    expect(rec.saveCalibration).toHaveBeenCalledTimes(1);
    expect(rec.panelOpen()).toBe(true);
  });

  it('the «Пропонована нота» column: equal, different (octave + ≠), clash (? + title), none', async () => {
    const { f, el } = await open();
    const row = (order: number, writtenMidi: number, suggested: MeasuredString['suggested']): MeasuredString => ({
      stringId: 's' + order, order, name: 'Ре', writtenMidi, presetHz: 293.7, hz: 293.7, cents: 0, onset: 1, ok: true, suggested,
    });
    const sg = (writtenMidi: number, name: string, clash = false) => ({ writtenMidi, name, cents: 0, clash });
    rec.pending.set({
      fileName: 'take.wav', instrumentId: MY_BANDURA.id, name: 'Моя бандура',
      result: {
        strings: [row(1, 50, sg(50, 'Ре')), row(2, 52, sg(55, 'Соль')), row(3, 55, sg(55, 'Соль', true)), row(4, 57, null)],
        problems: [], calibration: fakeCalibration(MY_BANDURA),
      },
    });
    await f.whenStable();
    expect(el.querySelector('thead')!.textContent).toContain('Пропонована нота');
    const cells = [...el.querySelectorAll('tbody tr')].map((tr) => tr.children[2] as HTMLElement);
    expect(cells.map((c) => c.textContent!.trim())).toEqual(['Ре', 'соль3 ≠', 'Соль ?', '—']);
    expect(cells[2].title).toBe('Сусідня струна ближча до цієї ноти');
    expect(cells[0].hasAttribute('title')).toBe(false);
  });
});

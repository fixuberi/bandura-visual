import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { MY_BANDURA } from '../../../core/instrument';
import { openLibrary, type Library } from '../../../core/library';
import { BanduraWizard } from '../../bandura-wizard/bandura-wizard';
import { BanduraWizardDialog } from '../../bandura-wizard/dialog/bandura-wizard-dialog';
import { WIZARD_IO } from '../../bandura-wizard/wizard-io';
import { WizardLauncher } from '../../bandura-wizard/wizard-launcher';
import { InstrumentSession } from '../../instrument/instrument-session';
import { LIBRARY } from '../../library/library-session';
import { PlayerSession } from '../../session/player-session';
import { fakeCalibration, nextMillisecond, saveCalibrationFor, saveOtherBandura } from '../../testing/banduras';
import { fakeTunerIo, pluck } from '../../testing/tuner-io';
import { fakeWizardIo, smallTake } from '../../testing/wizard-io';
import { RecordingRecognizer } from '../../transcription/recording-recognizer';
import { SilentTransport } from '../../transport/silent-transport';
import { TRANSPORT } from '../../transport/transport.token';
import { ConfirmDialog } from '../../ui/confirm/confirm-dialog';
import { InstrumentsPage } from './instruments';
import { TUNER_IO } from './tuner/tuner-io';

describe('InstrumentsPage', () => {
  let library: Library;
  let f: ComponentFixture<InstrumentsPage>;
  let el: HTMLElement;
  let dialog: HTMLDialogElement;
  let tunerIo: ReturnType<typeof fakeTunerIo>;

  /** IndexedDB round trips, then a render. */
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 20));
      await f.whenStable();
    }
  };
  const button = (text: string, root: ParentNode = el) => {
    const b = [...root.querySelectorAll('button')].find((x) => x.textContent?.trim() === text);
    if (!b) throw new Error(`no button «${text}»`);
    return b;
  };
  const click = async (b: HTMLElement) => {
    b.click();
    await settle();
  };
  const tabs = () => [...el.querySelectorAll<HTMLButtonElement>('[role=tab]')];
  const tabNames = () => tabs().map((t) => t.querySelector('.label')?.textContent);
  const tab = (name: string) => tabs().find((t) => t.querySelector('.label')?.textContent === name)!;
  /** The «⋯» menu of a tab. */
  const menu = (name: string) => tab(name).closest('.tab')!.querySelector('app-menu')!;
  const heading = () => el.querySelector('section h2')?.textContent?.trim();
  /** The bandura wizard dialog (lazy, @defer) and its own BanduraWizard. */
  const wizardEl = () => el.querySelector('app-bandura-wizard-dialog');
  const wizardTitle = () => wizardEl()?.querySelector('h2')?.textContent?.trim();
  const wizard = () => f.debugElement.query(By.directive(BanduraWizardDialog)).injector.get(BanduraWizard);
  const meta = () => el.querySelector('.tab-meta')?.textContent?.trim();

  /** «Моя бандура» (oldest, active) + `more` banduras, then the page. */
  const start = async (opts: { other?: boolean } = {}) => {
    if (opts.other !== false) await saveOtherBandura(library);
    await TestBed.inject(InstrumentSession).ready;
    const host = TestBed.createComponent(ConfirmDialog); // the shell's dialog
    await host.whenStable();
    dialog = (host.nativeElement as HTMLElement).querySelector('dialog')!;
    f = TestBed.createComponent(InstrumentsPage);
    el = f.nativeElement;
    await settle();
  };

  beforeEach(async () => {
    tunerIo = fakeTunerIo();
    library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    TestBed.configureTestingModule({
      imports: [InstrumentsPage],
      providers: [
        provideRouter([{ path: 'instruments', children: [] }]),
        { provide: TRANSPORT, useValue: new SilentTransport(() => 0) },
        { provide: LIBRARY, useValue: library },
        { provide: WIZARD_IO, useValue: fakeWizardIo().io },
        { provide: TUNER_IO, useValue: tunerIo.io },
      ],
    });
    await TestBed.compileComponents(); // the page's @defer-ed wizard loads asynchronously
  });
  afterEach(() => library.close());

  it('tabs: the active one selected with «активна»; switching a tab only shows it (the player keeps its bandura)', async () => {
    await start();
    const setInstrument = vi.spyOn(TestBed.inject(PlayerSession), 'setInstrument');
    expect(tabNames()).toEqual(['Моя бандура', 'Друга']);
    expect(tab('Моя бандура').getAttribute('aria-selected')).toBe('true');
    expect(tab('Моя бандура').querySelector('.tag')?.textContent).toBe('активна');
    expect(heading()).toBe('Струни — Моя бандура');
    expect(meta()).toBe('21 струна · стрій −3 півтони · не відкалібрована');
    expect([...menu('Моя бандура').querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual(['⋯', 'Перейменувати', 'Калібрувати', 'Видалити']);

    await click(tab('Друга'));
    expect(tab('Друга').getAttribute('aria-selected')).toBe('true');
    expect(tab('Моя бандура').getAttribute('aria-selected')).toBe('false');
    expect(heading()).toBe('Струни — Друга');
    expect(el.querySelector('app-strings-table td:nth-child(2)')?.textContent).toBe('Ре·2');
    expect(button('Зробити активною', el.querySelector('.tab-meta')!)).toBeTruthy();
    expect(setInstrument).not.toHaveBeenCalled();
    expect(TestBed.inject(InstrumentSession).activeId()).toBe(MY_BANDURA.id);
  });

  it('«Зробити активною» (meta line) calls setActive; the tag moves', async () => {
    await start();
    const setActive = vi.spyOn(TestBed.inject(InstrumentSession), 'setActive');
    await click(tab('Друга'));
    await click(button('Зробити активною', el.querySelector('.tab-meta')!));
    expect(setActive).toHaveBeenCalledWith('druha');
    expect(tab('Друга').querySelector('.tag')?.textContent).toBe('активна');
    expect(tab('Моя бандура').querySelector('.tag')).toBeNull();
    expect(el.querySelector('.tab-meta button')).toBeNull();
  });

  it('deleting the viewed tab asks first, then falls back to the active bandura', async () => {
    await start();
    await click(tab('Друга'));
    await click(button('Видалити', menu('Друга')));
    expect(dialog.querySelector('h2')?.textContent).toBe('Видалити бандуру «Друга»?');
    expect(dialog.textContent).not.toContain('Активною стане');
    await click(button('Видалити', dialog));
    expect(tabNames()).toEqual(['Моя бандура']);
    expect(tab('Моя бандура').getAttribute('aria-selected')).toBe('true');
    expect(heading()).toBe('Струни — Моя бандура');
  });

  it('deleting the active bandura names the one that becomes active', async () => {
    await start();
    await click(button('Видалити', menu('Моя бандура')));
    expect(dialog.textContent).toContain('Активною стане «Друга».');
    await click(button('Скасувати', dialog));
    expect(tabNames()).toEqual(['Моя бандура', 'Друга']);
  });

  it('«Видалити» is disabled on the last bandura', async () => {
    await start({ other: false });
    const del = button('Видалити', menu('Моя бандура'));
    expect(del.disabled).toBe(true);
    expect(del.title).toBe('Остання бандура');
  });

  it('«Калібрувати» (tab «⋯») opens the wizard in recalibration for that bandura and shows its tab (W4)', async () => {
    await start();
    expect(wizardEl()).toBeNull();
    await click(button('Калібрувати', menu('Друга')));
    expect(wizardTitle()).toBe('Калібрування «Друга»');
    expect(wizard().mode()).toEqual({ kind: 'recalibrate', id: 'druha' });
    expect(heading()).toBe('Струни — Друга');

    await click(button('×', wizardEl()!)); // nothing measured: closes at once (W15)
    expect(wizardEl()).toBeNull();
    expect(TestBed.inject(WizardLauncher).start()).toBeNull();
  });

  it('«Калібрувати» in the meta line of a non-active bandura opens the wizard for it', async () => {
    await start();
    await click(tab('Друга'));
    await click(button('Калібрувати', el.querySelector('.tab-meta')!));
    expect(wizardTitle()).toBe('Калібрування «Друга»');
  });

  it('«Перейменувати» renames in place', async () => {
    await start();
    await click(button('Перейменувати', menu('Друга')));
    const field = el.querySelector<HTMLInputElement>('.tab app-rename-field input')!;
    expect(field.value).toBe('Друга');
    field.value = 'Учнівська';
    await click(button('Зберегти', el.querySelector('.tabs')!));
    expect(tabNames()).toEqual(['Моя бандура', 'Учнівська']);
  });

  it('«+ Додати бандуру» opens the wizard (no silent copy); after «Зберегти» its tab is shown, not made active (W7)', async () => {
    await start();
    await click(button('+ Додати бандуру'));
    expect(wizardTitle()).toBe('Нова бандура');
    expect(tabNames()).toEqual(['Моя бандура', 'Друга']);

    const w = wizard();
    expect(w.mode()).toEqual({ kind: 'new' });
    expect(w.name()).toBe('Бандура 3');
    w.next();
    TestBed.inject(RecordingRecognizer).lastTake.set(smallTake());
    await w.fillFromLastTake();
    w.next();
    await settle();
    await click(button('Зберегти', wizardEl()!));
    await vi.waitFor(() => expect(wizardEl()).toBeNull());
    await settle();
    expect(tabNames()).toEqual(['Моя бандура', 'Друга', 'Бандура 3']);
    expect(tab('Бандура 3').getAttribute('aria-selected')).toBe('true');
    expect(heading()).toBe('Струни — Бандура 3');
    expect(tab('Моя бандура').querySelector('.tag')?.textContent).toBe('активна');
    expect(TestBed.inject(InstrumentSession).activeId()).toBe(MY_BANDURA.id);
  });

  it('W5: no banduras in the library → the wizard opens by itself in the empty mode (no ×)', async () => {
    TestBed.overrideProvider(LIBRARY, { useValue: { banduras: async () => ({ activeId: null, items: [] }) } });
    await TestBed.inject(InstrumentSession).ready;
    f = TestBed.createComponent(InstrumentsPage);
    el = f.nativeElement;
    await settle();
    expect(TestBed.inject(InstrumentSession).empty()).toBe(true);
    expect(wizardTitle()).toBe('Нова бандура');
    expect(wizard().mode()).toEqual({ kind: 'empty' });
    expect(wizard().name()).toBe('Моя бандура');
    expect([...wizardEl()!.querySelectorAll('header button, footer button')].map((b) => b.textContent?.trim())).toEqual(['Далі →']);
  });

  it('strings table: measured Hz and cents of the current calibration; beyond ±15 cents in red', async () => {
    await start({ other: false });
    expect([...el.querySelectorAll('app-strings-table td.dev')].every((td) => td.textContent === '—')).toBe(true);

    const cal = fakeCalibration(MY_BANDURA, 2 ** (2 / 1200));
    const sharp = 2 ** (22 / 1200);
    await saveCalibrationFor(
      library,
      TestBed.inject(InstrumentSession),
      { ...cal, strings: cal.strings.map((s) => (s.order === 7 ? { ...s, hz: s.presetHz * sharp } : s)) },
      'strings.wav',
    );
    await settle();
    const bad = [...el.querySelectorAll('app-strings-table tr.bad')];
    expect(bad).toHaveLength(1);
    expect(bad[0].querySelector('td')?.textContent).toBe('7');
    expect(bad[0].querySelector('td.dev')?.textContent).toBe('+22');
    const row11 = el.querySelectorAll('app-strings-table tbody tr')[10];
    expect([...row11.querySelectorAll('td')].map((td) => td.textContent)).toEqual([
      '11',
      MY_BANDURA.strings[10].name,
      'фа♯4',
      MY_BANDURA.strings[10].referenceHz.toFixed(1).replace('.', ','),
      (MY_BANDURA.strings[10].referenceHz * 2 ** (2 / 1200)).toFixed(1).replace('.', ','),
      '+2',
    ]);
    expect(meta()).toMatch(/· калібрування \d\d\.\d\d\.\d{4}$/);
  });

  it('history: newest first, «поточне» on the current one, «Зробити поточним» pins another; «Ноти й Гц ▾» opens its strings', async () => {
    await library.saveCalibration(fakeCalibration(MY_BANDURA, 1.01), 'old.wav');
    await nextMillisecond();
    await library.saveCalibration(fakeCalibration(MY_BANDURA, 1.02), 'new.wav');
    await start({ other: false });
    const pin = vi.spyOn(TestBed.inject(InstrumentSession), 'setCurrentCalibration');
    const rows = () => [...el.querySelectorAll<HTMLElement>('app-calibration-history tbody tr:not(.detail)')];
    expect(rows().map((r) => r.children[1].textContent)).toEqual(['new.wav', 'old.wav']);
    expect(rows()[0].querySelector('.tag')?.textContent).toBe('поточне');
    expect(rows()[0].children[2].textContent).toBe('21');

    await click(button('Зробити поточним', rows()[1]));
    const old = TestBed.inject(InstrumentSession).history()[1];
    expect(pin).toHaveBeenCalledWith(MY_BANDURA.id, old.id);
    expect(rows()[1].querySelector('.tag')?.textContent).toBe('поточне');
    expect(button('Зробити поточним', rows()[0])).toBeTruthy();

    const toggle = button('Ноти й Гц ▾', rows()[0]);
    await click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const detail = el.querySelectorAll('app-calibration-history tr.detail span');
    expect(detail).toHaveLength(21);
    expect(detail[0].textContent).toBe(`1 ${MY_BANDURA.strings[0].name} ${(MY_BANDURA.strings[0].referenceHz * 1.02).toFixed(1).replace('.', ',')}`);
    await click(toggle);
    expect(el.querySelector('app-calibration-history tr.detail')).toBeNull();
  });

  it('history: a calibration of other notes is tagged «інший стрій» and has no «Зробити поточним» (W12)', async () => {
    await library.saveCalibration(fakeCalibration(MY_BANDURA, 1.01), 'old.wav');
    await nextMillisecond();
    const moved = { ...MY_BANDURA, strings: MY_BANDURA.strings.map((s) => ({ ...s, referenceHz: s.referenceHz * 2 ** (100 / 1200) })) };
    await library.saveBandura(moved, fakeCalibration(moved, 1.01), 'Майстер');
    await start({ other: false });
    const rows = () => [...el.querySelectorAll<HTMLElement>('app-calibration-history tbody tr:not(.detail)')];
    expect(rows().map((r) => r.children[1].textContent)).toEqual(['Майстер', 'old.wav']);
    expect(rows()[0].querySelector('.tag')?.textContent).toBe('поточне');
    expect(rows()[1].querySelector('.tag')?.textContent).toBe('інший стрій');
    expect(rows()[1].querySelector('.tag')?.classList.contains('solid')).toBe(false);
    expect([...rows()[1].querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual(['Ноти й Гц ▾']);
  });

  it('history without calibrations: a short line', async () => {
    await start({ other: false });
    expect(el.querySelector('app-calibration-history')?.textContent?.trim()).toBe('Ще не відкалібровано.');
  });

  it('tuner: the card sits beside «Струни» (right column); the viewed tab sets its targets', async () => {
    await start();
    const cols = el.querySelector('.cols')!;
    expect([...cols.children].map((c) => c.className)).toEqual(['main', 'tuner-col']);
    expect(el.querySelector('.tuner-col h2')?.textContent).toBe('Тюнер');
    await click(button('Слухати', el.querySelector('app-tuner')!));
    const targetOf = (hz: number) => (tunerIo.sessions.at(-1)!.play(pluck(hz, 0.8)), settle());
    // «Друга» has other notes: its string 1 is «Ре·2»
    await click(tab('Друга'));
    await targetOf(TestBed.inject(InstrumentSession).bandura('druha').def.strings[0].referenceHz);
    expect(el.querySelector('app-tuner .big')?.textContent?.trim()).toBe('Ре·2');
  });

  it('tuner: opening the wizard stops listening, and it stays stopped after the wizard closes (T15)', async () => {
    await start();
    await click(button('Слухати', el.querySelector('app-tuner')!));
    const session = tunerIo.sessions.at(-1)!;
    expect(session.stopped).toBe(false);
    await click(button('Калібрувати', menu('Друга')));
    expect(wizardEl()).not.toBeNull();
    expect(session.stopped).toBe(true);
    await click(button('×', wizardEl()!));
    expect(wizardEl()).toBeNull();
    expect(button('Слухати', el.querySelector('app-tuner')!)).toBeTruthy();
    expect(tunerIo.sessions).toHaveLength(1);
  });
});

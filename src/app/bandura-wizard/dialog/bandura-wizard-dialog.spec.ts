import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { MY_BANDURA } from '../../../core/instrument';
import { openLibrary, type Library } from '../../../core/library';
import { InstrumentSession } from '../../instrument/instrument-session';
import { LIBRARY } from '../../library/library-session';
import { fakeCalibration } from '../../testing/banduras';
import { fakeRecognition } from '../../testing/recognition-jobs';
import { fakeWizardIo, smallTake } from '../../testing/wizard-io';
import { SilentTransport } from '../../transport/silent-transport';
import { TRANSPORT } from '../../transport/transport.token';
import { Confirm } from '../../ui/confirm/confirm';
import { BanduraWizard, type WizardStart } from '../bandura-wizard';
import { WIZARD_IO } from '../wizard-io';
import { BanduraWizardDialog } from './bandura-wizard-dialog';

const NOTES = MY_BANDURA.strings.map((s) => s.writtenMidi);

describe('BanduraWizardDialog', () => {
  let library: Library;
  let fake: ReturnType<typeof fakeWizardIo>;
  let recognition: ReturnType<typeof fakeRecognition>;
  let f: ComponentFixture<BanduraWizardDialog>;
  let el: HTMLElement;
  let wizard: BanduraWizard;
  let closed: (string | null)[];

  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 10));
      await f.whenStable();
    }
  };
  const buttons = (root: ParentNode = el) => [...root.querySelectorAll('button')];
  const find = (text: string, root: ParentNode = el) => buttons(root).find((b) => b.textContent?.trim().startsWith(text)) ?? null;
  const button = (text: string, root: ParentNode = el) => {
    const b = find(text, root);
    if (!b) throw new Error(`no button «${text}»`);
    return b;
  };
  const click = async (b: HTMLElement) => {
    b.click();
    await settle();
  };
  const dialog = () => el.querySelector('dialog')!;
  const text = (selector: string) => el.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  const space = (target: EventTarget = dialog()) => {
    const e = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e;
  };
  const escape = () => {
    const e = new Event('cancel', { cancelable: true });
    dialog().dispatchEvent(e);
    return e;
  };
  const choose = async (select: HTMLSelectElement, midi: number) => {
    select.value = String(midi);
    select.dispatchEvent(new Event('change'));
    await settle();
  };
  const rows = () => [...el.querySelectorAll<HTMLTableRowElement>('tbody tr')];
  const confirm = () => TestBed.inject(Confirm);

  const open = async (start: WizardStart = { kind: 'new' }) => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'instruments', children: [] }]),
        { provide: TRANSPORT, useValue: new SilentTransport(() => 0) },
        { provide: LIBRARY, useValue: library },
        { provide: WIZARD_IO, useValue: fake.io },
        ...recognition.providers,
      ],
    });
    await TestBed.inject(InstrumentSession).ready;
    f = TestBed.createComponent(BanduraWizardDialog);
    f.componentRef.setInput('start', start);
    closed = [];
    f.componentInstance.closed.subscribe((id) => closed.push(id));
    el = f.nativeElement;
    wizard = f.debugElement.injector.get(BanduraWizard);
    await settle();
  };
  /** Step 2 of a new bandura, filled from the recorder's last take (all 21 rows, suggestions = the «Моя бандура» notes). */
  const filled = async (start: WizardStart = { kind: 'new' }) => {
    fake.state.fillRatio = 2 ** (-31 / 1200);
    recognition.lastTake.set(smallTake('запис 1.wav'));
    await open(start);
    await click(button('Далі →'));
    await click(button('Останній запис'));
  };
  /** One take of the selected row through the dialog (fake clock: pluck at 1 s, measured 1.6 s later). */
  const recordRow = async () => {
    await click(button('Записати'));
    await vi.advanceTimersByTimeAsync(3000);
    await settle();
  };

  beforeEach(() => {
    library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    fake = fakeWizardIo();
    recognition = fakeRecognition();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    library.close();
  });

  it('step 1: title, step bar, name required for «Далі», transposition − / + / typed, microphones; the mic stays closed', async () => {
    await open();
    expect(dialog().hasAttribute('open')).toBe(true);
    expect(text('h2')).toBe('Нова бандура');
    expect([...el.querySelectorAll('.steps li')].map((li) => li.getAttribute('aria-current'))).toEqual(['step', null, null]);
    expect(dialog().classList.contains('narrow')).toBe(true);
    const name = el.querySelector<HTMLInputElement>('#wizard-name')!;
    expect(name.value).toBe('Бандура 2');
    expect(button('Далі →').disabled).toBe(false);
    name.value = '  ';
    name.dispatchEvent(new Event('input'));
    await settle();
    expect(button('Далі →').disabled).toBe(true);
    name.value = 'Учнівська';
    name.dispatchEvent(new Event('input'));
    await settle();
    expect(wizard.name()).toBe('Учнівська');

    const semis = el.querySelector<HTMLInputElement>('.semis input')!;
    expect(semis.value).toBe('−3');
    expect(text('.semis')).toContain('півтони');
    await click(button('−'));
    expect(semis.value).toBe('−4');
    semis.value = '-5';
    semis.dispatchEvent(new Event('change'));
    await settle();
    expect(wizard.transposition()).toBe(-5);
    expect(text('.semis')).toContain('півтонів');
    semis.value = 'абв';
    semis.dispatchEvent(new Event('change'));
    await settle();
    expect(semis.value).toBe('−5');
    semis.value = '+40';
    semis.dispatchEvent(new Event('change'));
    await settle();
    expect(semis.value).toBe('+12');

    expect([...el.querySelectorAll('#wizard-mic option')].map((o) => o.textContent)).toEqual(['Типовий пристрій', 'Мікрофон 1', 'Мікрофон 2']);
    expect(text('.body')).toContain('Далі защипнете кожну з 21 струн по черзі');
    expect(space().defaultPrevented).toBe(false); // Space does nothing on step 1
    expect(fake.io.startRecording).not.toHaveBeenCalled();
  });

  it('step 2: «Далі» waits for 21 measured rows; Space = «Записати» / «Зупинити» (not in a select); the next row is selected', async () => {
    await open();
    await click(button('Далі →'));
    expect([...el.querySelectorAll('.steps li')].map((li) => li.className)).toEqual(['done', '', '']);
    expect(dialog().classList.contains('narrow')).toBe(false);
    expect(rows()).toHaveLength(21);
    expect(text('footer .dim')).toBe('Виміряно 0 з 21');
    expect(button('Далі →').disabled).toBe(true);
    expect(rows()[0].classList.contains('sel')).toBe(true);
    expect(text('tbody tr td.state')).toBe('не записано');
    expect(find('Останній запис')).toBeNull(); // no take of the recorder

    const select = el.querySelector<HTMLSelectElement>('.rec select')!;
    expect(space(select).defaultPrevented).toBe(false);
    expect(fake.io.startRecording).not.toHaveBeenCalled();

    expect(space().defaultPrevented).toBe(true);
    await settle();
    expect(fake.io.startRecording).toHaveBeenCalledTimes(1);
    expect(text('.rec .say')).toBe('Щипніть струну 1…');
    expect(text('tbody tr td.state')).toBe('Щипніть…');
    expect(button('Зупинити').disabled).toBe(false);
    expect(text('.bar2')).toContain('зафіксовано');
    await vi.advanceTimersByTimeAsync(1050);
    await settle();
    expect(text('.rec .say')).toBe('Слухаю…');
    expect(parseFloat(el.querySelector<HTMLElement>('.meter i')!.style.width)).toBeGreaterThan(0);

    space();
    await settle();
    expect(fake.sessions[0].stoppedAt).toBeCloseTo(1.05, 1);
    expect(text('tbody tr td.state')).toBe('✓');
    expect(rows()[1].classList.contains('sel')).toBe(true);
    expect(text('footer .dim')).toBe('Виміряно 1 з 21');
    expect(text('.rec .big')).toBe('2');
    expect(el.querySelector<HTMLElement>('.meter i')!.style.width).toBe('0%');

    await click(rows()[0]);
    expect(text('.rec .big')).toBe('1');
    expect(button('Записати ще раз')).toBeTruthy();
  });

  it('a failed take shows its reason in the row and the panel', async () => {
    await open();
    await click(button('Далі →'));
    fake.queue.push({ kind: 'two-plucks' });
    await recordRow();
    expect(text('tbody tr td.state')).toBe('Два щипки — перезапишіть');
    expect(text('.rec .err')).toBe('Два щипки — перезапишіть');
    expect(button('Записати ще раз')).toBeTruthy();
  });

  it('fill from the last take → banner, «Далі»; step 3: a duplicate note blocks «Зберегти»; save → closed with the id (not active, W7)', async () => {
    await filled();
    expect(text('.banner')).toBe('Заповнено з «запис 1.wav»: виміряно 21 з 21.');
    expect(button('Далі →').disabled).toBe(false);
    await click(button('Далі →'));

    expect(text('.body > app-wizard-notes-step > p')).toBe(
      '«Бандура 2» · стрій −3 півтони · 21 струна виміряна. Перевірте ноти: пропоновані — за виміром, кожну можна змінити.',
    );
    expect(text('footer .dim')).toBe('Бандура з’явиться окремою вкладкою.');
    const selects = () => [...el.querySelectorAll<HTMLSelectElement>('tbody select')];
    expect(selects().map((s) => Number(s.value))).toEqual(NOTES);
    expect([...rows()[10].querySelectorAll('td')].map((td) => td.textContent?.trim()).slice(2, 4)).toEqual(['фа♯4', expect.stringMatching(/^\d+,\d$/)]);
    expect(button('Зберегти').disabled).toBe(false);

    await choose(selects()[7], NOTES[6]);
    expect(el.querySelectorAll('.problems li')).toHaveLength(1);
    expect(selects().map((s, i) => (s.classList.contains('bad') ? i + 1 : 0)).filter(Boolean)).toEqual([7, 8]);
    expect(rows()[7].textContent).toContain('✎ пропонована');
    expect(button('Зберегти').disabled).toBe(true);
    await choose(selects()[7], NOTES[7]);
    expect(el.querySelector('.problems')).toBeNull();

    vi.useRealTimers();
    await click(button('Зберегти'));
    await vi.waitFor(() => expect(closed).toHaveLength(1));
    const id = closed[0]!;
    expect(id).toEqual(expect.any(String));
    expect(dialog().hasAttribute('open')).toBe(false);
    const instruments = TestBed.inject(InstrumentSession);
    expect(instruments.bandura(id).def.name).toBe('Бандура 2');
    expect(instruments.activeId()).toBe(MY_BANDURA.id);
  });

  it('W15: Escape / × close at once with nothing measured', async () => {
    await open();
    expect(escape().defaultPrevented).toBe(true);
    await settle();
    expect(confirm().request()).toBeNull();
    expect(closed).toEqual([null]);
    expect(dialog().hasAttribute('open')).toBe(false);
  });

  it('W15: with measured strings Escape asks first; «Скасувати» keeps the dialog, «Закрити» closes it', async () => {
    await open();
    await click(button('Далі →'));
    await recordRow();
    escape();
    await settle();
    expect(confirm().request()).toMatchObject({ title: 'Закрити майстер?', detail: 'Виміряне буде втрачено (1 струна).', ok: 'Закрити' });
    confirm().answer(false);
    await settle();
    expect(closed).toEqual([]);
    expect(dialog().hasAttribute('open')).toBe(true);

    await click(button('×'));
    confirm().answer(true);
    await settle();
    expect(closed).toEqual([null]);
  });

  it('W5 empty mode: intro, «Моя бандура», no × and no «Скасувати», Escape does nothing', async () => {
    await open({ kind: 'empty' });
    expect(text('.body p')).toBe('У бібліотеці ще немає жодної бандури. Додайте свою — без неї застосунок не може грати й розпізнавати.');
    expect(el.querySelector<HTMLInputElement>('#wizard-name')!.value).toBe('Моя бандура');
    expect(find('×')).toBeNull();
    expect(find('Скасувати')).toBeNull();
    escape();
    await settle();
    expect(confirm().request()).toBeNull();
    expect(closed).toEqual([]);
    expect(dialog().hasAttribute('open')).toBe(true);
  });

  it('recalibration: title, «Зараз:» line; step 3 shows the W11 warning for a changed note and «Нове калібрування стане поточним.»', async () => {
    await library.saveCalibration(fakeCalibration(MY_BANDURA), 'old.wav');
    await filled({ kind: 'recalibrate', id: MY_BANDURA.id });
    expect(text('h2')).toBe('Калібрування «Моя бандура»');
    await click(button('← Назад'));
    expect(text('app-wizard-name-step p.dim')).toMatch(/^Зараз: old\.wav · \d\d\.\d\d\.\d{4} — лишиться в історії калібрувань\.$/);
    expect(text('.body')).not.toContain('Далі защипнете');
    await click(button('Далі →'));
    await click(button('Далі →'));

    expect(text('.body > app-wizard-notes-step > p')).toBe('«Моя бандура» · стрій −3 півтони · 21 струна виміряна.');
    expect(el.querySelector('.warn')).toBeNull();
    await choose([...el.querySelectorAll<HTMLSelectElement>('tbody select')][11], 71);
    expect(text('.warn')).toBe(
      '⚠ Змінено ноти (струна 12). Композиції перерозкладуться за нотами; старі калібрування в історії стануть «інший стрій».',
    );
    expect(text('footer .dim')).toBe('Нове калібрування стане поточним.');
  });
});

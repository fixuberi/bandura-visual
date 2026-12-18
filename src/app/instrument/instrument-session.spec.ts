import { TestBed } from '@angular/core/testing';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { MY_BANDURA, createInstrument } from '../../core/instrument';
import { fixture } from '../../core/fixtures/load';
import { openLibrary, type Banduras, type Library } from '../../core/library';
import { importMusicXml } from '../../core/score';
import { LIBRARY } from '../library/library-session';
import { PlayerSession } from '../session/player-session';
import { fakeCalibration, nextMillisecond, otherBandura, saveOtherBandura } from '../testing/banduras';
import { SpyTransport } from '../testing/spy-transport';
import { TRANSPORT } from '../transport/transport.token';
import { InstrumentSession } from './instrument-session';
import { sameInstrument } from './same-instrument';

const demo = () => importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'));

describe('InstrumentSession on a library', () => {
  let library: Library;
  let transport: SpyTransport;

  beforeEach(() => {
    library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    transport = new SpyTransport(() => 0);
    TestBed.configureTestingModule({
      providers: [
        { provide: TRANSPORT, useValue: transport },
        { provide: LIBRARY, useValue: library },
      ],
    });
  });
  afterEach(() => library.close());

  const start = async () => {
    const instruments = TestBed.inject(InstrumentSession);
    await instruments.ready;
    return { instruments, player: TestBed.inject(PlayerSession) };
  };

  it('start: the active bandura and its calibration; the instrument sounds at the calibration Hz', async () => {
    const cal = fakeCalibration(MY_BANDURA, 1.02);
    await library.saveCalibration(cal, 'strings.wav');
    const { instruments, player } = await start();
    expect(instruments.def().id).toBe('my-bandura');
    expect(instruments.calibration()?.sourceName).toBe('strings.wav');
    expect(instruments.history().map((h) => h.sourceName)).toEqual(['strings.wav']);
    expect(instruments.instrument().strings.map((s) => s.hz)).toEqual(cal.strings.map((s) => s.hz));
    expect(instruments.instrument().strings[0].referenceHz).toBe(MY_BANDURA.strings[0].referenceHz);
    expect(player.instrument()).toBe(instruments.instrument());

    player.load('Демо', demo());
    expect(transport.instrument?.strings.map((s) => s.hz)).toEqual(cal.strings.map((s) => s.hz));
  });

  it('setActive switches the bandura; the player rebuilds the piece on it (names and Hz follow)', async () => {
    const druha = otherBandura();
    await library.saveInstrument(druha);
    const { instruments, player } = await start();
    player.load('Демо', demo());
    const score = player.piece()!.score;
    expect(transport.loads).toHaveLength(1);

    expect(await instruments.setActive('druha')).toBe(true);
    expect(instruments.def().name).toBe('Друга');
    expect(instruments.calibration()).toBeNull();
    expect(player.instrument().id).toBe('druha');
    expect(player.instrument().strings[6].name).toBe('ре·2');
    expect(transport.loads).toHaveLength(2);
    expect(transport.instrument?.strings.map((s) => s.hz)).toEqual(druha.strings.map((s) => s.referenceHz));
    expect(player.piece()!.score).toBe(score);
    expect(await library.activeInstrument()).toMatchObject({ def: { id: 'druha' } });
  });

  it('a re-read with the same strings and Hz (a rename) does not reload the player', async () => {
    const { instruments, player } = await start();
    player.load('Демо', demo());
    const before = instruments.instrument();
    await library.saveInstrument({ ...MY_BANDURA, name: 'Перейменована' });
    await instruments.setActive('my-bandura'); // same id: just a re-read
    expect(instruments.def().name).toBe('Перейменована');
    expect(instruments.instrument()).toBe(before);
    expect(transport.loads).toHaveLength(1);
  });

  it('a calibration is kept for its own bandura; it plays only once that bandura is active', async () => {
    const druha = otherBandura();
    await library.saveInstrument(druha);
    const { instruments, player } = await start();
    player.load('Демо', demo());
    const cal = fakeCalibration(druha, 0.99);

    expect(await instruments.saveCalibration(cal, 'druha.wav')).toBe(true);
    expect(instruments.calibration()).toBeNull(); // «Моя бандура» is still active
    expect(transport.loads).toHaveLength(1);
    expect((await library.latestCalibration('druha'))?.sourceName).toBe('druha.wav');

    await instruments.setActive('druha');
    expect(instruments.calibration()?.sourceName).toBe('druha.wav');
    expect(transport.instrument?.strings.map((s) => s.hz)).toEqual(cal.strings.map((s) => s.hz));
  });

  it('an unknown bandura is an error in the player line; nothing changes', async () => {
    const { instruments, player } = await start();
    expect(await instruments.setActive('nope')).toBe(false);
    expect(player.error()).toContain('Бібліотека: не вдалося вибрати бандуру');
    expect(instruments.def().id).toBe('my-bandura');
  });

  describe('BV-14: saveBandura and empty', () => {
    it('saveBandura: a new bandura with its calibration, one read, one player update, not made active (W7)', async () => {
      const { instruments, player } = await start();
      player.load('Демо', demo());
      const read = vi.spyOn(library, 'banduras');
      const setInstrument = vi.spyOn(player, 'setInstrument');
      const def = otherBandura();
      expect(await instruments.saveBandura(def, fakeCalibration(def, 1.01), 'Майстер')).toBe(true);
      expect(read).toHaveBeenCalledTimes(1);
      expect(setInstrument).not.toHaveBeenCalled(); // «Моя бандура» still plays, unchanged
      expect(instruments.activeId()).toBe('my-bandura');
      expect(instruments.bandura('druha').current?.sourceName).toBe('Майстер');
      expect(instruments.bandura('druha').history.map((h) => h.fits)).toEqual([true]);
    });

    it('saveBandura on the active bandura: its new calibration plays after ONE setInstrument', async () => {
      const { instruments, player } = await start();
      player.load('Демо', demo());
      const setInstrument = vi.spyOn(player, 'setInstrument');
      const def = { ...MY_BANDURA, name: 'Нова' };
      expect(await instruments.saveBandura(def, fakeCalibration(def, 1.02), 'Майстер')).toBe(true);
      expect(setInstrument).toHaveBeenCalledTimes(1);
      expect(instruments.def().name).toBe('Нова');
      expect(instruments.instrument().strings[0].hz).toBeCloseTo(MY_BANDURA.strings[0].referenceHz * 1.02, 6);
    });

    it('saveBandura: an error (foreign calibration) goes to the player line, nothing changes, no re-read', async () => {
      const { instruments, player } = await start();
      const read = vi.spyOn(library, 'banduras');
      const def = otherBandura();
      expect(await instruments.saveBandura(def, fakeCalibration(MY_BANDURA), 'x')).toBe(false);
      expect(player.error()).toContain('Бібліотека: не вдалося зберегти бандуру');
      expect(read).not.toHaveBeenCalled();
      expect(instruments.banduras().map((b) => b.def.id)).toEqual(['my-bandura']);
    });

    it('empty: false with banduras; true when the library has none, the session still plays «Моя бандура»', async () => {
      const { instruments } = await start();
      expect(instruments.empty()).toBe(false);
      vi.spyOn(library, 'banduras').mockResolvedValue({ activeId: null, items: [] });
      await instruments.setActive('my-bandura');
      expect(instruments.empty()).toBe(true);
      expect(instruments.def().id).toBe('my-bandura');
      expect(instruments.banduras()).toHaveLength(1);
    });
  });

  describe('BV-34: banduras, add, rename, remove, pin', () => {
    const calibrated = async (def = MY_BANDURA) => {
      const old = await library.saveCalibration(fakeCalibration(def, 1.02), 'old.wav');
      await nextMillisecond();
      const now = await library.saveCalibration(fakeCalibration(def, 0.98), 'new.wav');
      return { old, now };
    };

    it('exposes all banduras and the active id from one banduras() read', async () => {
      await saveOtherBandura(library);
      const spy = vi.spyOn(library, 'banduras');
      const { instruments } = await start();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(instruments.activeId()).toBe('my-bandura');
      expect(instruments.banduras().map((b) => b.def.id)).toEqual(['my-bandura', 'druha']);
      expect(instruments.bandura('druha').def.name).toBe('Друга');
      expect(instruments.bandura('gone').def.id).toBe('my-bandura');
    });

    it('a newer read wins over an older one still in flight', async () => {
      const { instruments } = await start();
      const stale = await library.banduras();
      let release!: (b: Banduras) => void;
      vi.spyOn(library, 'banduras').mockImplementationOnce(() => new Promise((r) => (release = r)));
      const first = instruments.rename('my-bandura', 'Перша');
      await vi.waitFor(() => expect(release).toBeDefined());
      expect(await instruments.rename('my-bandura', 'Друга назва')).toBe(true);
      release(stale);
      expect(await first).toBe(true);
      expect(instruments.def().name).toBe('Друга назва');
    });

    it('a failed call or read leaves the state as it was; the error goes to the player line', async () => {
      await saveOtherBandura(library);
      const { instruments, player } = await start();
      expect(await instruments.rename('my-bandura', '  ')).toBe(false);
      expect(player.error()).toBe('Бібліотека: не вдалося перейменувати бандуру: назва порожня');
      expect(await instruments.remove('nope')).toBe(false);
      expect(player.error()).toContain('Бібліотека: не вдалося видалити бандуру');
      expect(await instruments.setCurrentCalibration('druha', 'nope')).toBe(false);
      expect(player.error()).toContain('Бібліотека: не вдалося вибрати калібрування');

      vi.spyOn(library, 'banduras').mockRejectedValueOnce(new Error('диск'));
      expect(await instruments.setActive('druha')).toBe(true);
      expect(player.error()).toBe('Бібліотека: не вдалося прочитати бандуру: диск');
      expect(instruments.activeId()).toBe('my-bandura');
      expect(instruments.banduras()).toHaveLength(2);
    });

    it('add(): the preset named «Бандура N» with a new id (a taken N skipped); not active; no reload', async () => {
      await library.setActiveInstrument('my-bandura'); // not the createdAt tie-break
      const { instruments, player } = await start();
      player.load('Демо', demo());
      const setInstrument = vi.spyOn(player, 'setInstrument');
      const id2 = (await instruments.add())!;
      expect(id2).not.toBe('my-bandura');
      expect(instruments.bandura(id2).def).toMatchObject({ id: id2, name: 'Бандура 2', strings: MY_BANDURA.strings });
      const id3 = (await instruments.add())!;
      expect(instruments.bandura(id3).def.name).toBe('Бандура 3');
      await instruments.remove(id2);
      const id4 = (await instruments.add())!;
      expect(instruments.bandura(id4).def.name).toBe('Бандура 4'); // count 2 → «Бандура 3» is taken
      expect(await instruments.add(otherBandura())).toBe('druha');
      expect(instruments.banduras().map((b) => b.def.name).sort()).toEqual(['Бандура 3', 'Бандура 4', 'Друга', 'Моя бандура']);
      expect(instruments.activeId()).toBe('my-bandura');
      expect(setInstrument).not.toHaveBeenCalled();
      expect(transport.loads).toHaveLength(1);
    });

    it('rename(): the name changes everywhere; the player is not reloaded', async () => {
      const { instruments, player } = await start();
      player.load('Демо', demo());
      const setInstrument = vi.spyOn(player, 'setInstrument');
      expect(await instruments.rename('my-bandura', ' Концертна ')).toBe(true);
      expect(instruments.def().name).toBe('Концертна');
      expect(instruments.banduras()[0].def.name).toBe('Концертна');
      expect(setInstrument).not.toHaveBeenCalled();
      expect(transport.loads).toHaveLength(1);
    });

    it('remove(): the active bandura goes, the oldest plays; the last one cannot go', async () => {
      await saveOtherBandura(library);
      await calibrated(otherBandura());
      const { instruments, player } = await start();
      await instruments.setActive('druha');
      player.load('Демо', demo());
      expect(await instruments.remove('druha')).toBe(true);
      expect(instruments.activeId()).toBe('my-bandura');
      expect(instruments.banduras().map((b) => b.def.id)).toEqual(['my-bandura']);
      expect(player.instrument().id).toBe('my-bandura');
      expect(transport.loads).toHaveLength(2);
      expect(await library.calibrations('druha')).toEqual([]);

      expect(await instruments.remove('my-bandura')).toBe(false);
      expect(player.error()).toContain('Остання бандура не видаляється');
    });

    it('pin on a non-active bandura: its current changes, the player is untouched', async () => {
      await saveOtherBandura(library);
      const { old } = await calibrated(otherBandura());
      const { instruments, player } = await start();
      player.load('Демо', demo());
      expect(instruments.bandura('druha').current?.sourceName).toBe('new.wav');
      const setInstrument = vi.spyOn(player, 'setInstrument');
      expect(await instruments.setCurrentCalibration('druha', old.id)).toBe(true);
      expect(instruments.bandura('druha').current?.id).toBe(old.id);
      expect(instruments.calibration()).toBeNull();
      expect(setInstrument).not.toHaveBeenCalled();
      expect(transport.loads).toHaveLength(1);
    });

    it('pin on the active bandura: the synth plays it at once, the piece rebuilds once', async () => {
      const { old } = await calibrated();
      const { instruments, player } = await start();
      player.load('Демо', demo());
      const setInstrument = vi.spyOn(player, 'setInstrument');
      expect(await instruments.setCurrentCalibration('my-bandura', old.id)).toBe(true);
      expect(instruments.calibration()?.id).toBe(old.id);
      expect(setInstrument).toHaveBeenCalledTimes(1);
      expect(transport.loads).toHaveLength(2);
      expect(transport.instrument?.strings[0].hz).toBeCloseTo(MY_BANDURA.strings[0].referenceHz * 1.02);
      expect(await instruments.setCurrentCalibration('my-bandura', old.id)).toBe(true); // same pin: no reload
      expect(setInstrument).toHaveBeenCalledTimes(1);
    });
  });
});

describe('InstrumentSession without a library', () => {
  let transport: SpyTransport;

  beforeEach(() => {
    transport = new SpyTransport(() => 0);
    TestBed.configureTestingModule({
      providers: [
        { provide: TRANSPORT, useValue: transport },
        { provide: LIBRARY, useValue: null },
      ],
    });
  });

  it('plays «Моя бандура» with its table Hz; a saved calibration lives in memory', async () => {
    const instruments = TestBed.inject(InstrumentSession);
    const player = TestBed.inject(PlayerSession);
    await instruments.ready;
    expect(instruments.def()).toBe(MY_BANDURA);
    expect(instruments.history()).toEqual([]);
    expect(sameInstrument(player.instrument(), createInstrument(MY_BANDURA))).toBe(true);

    player.load('Демо', demo());
    const cal = fakeCalibration(MY_BANDURA, 1.03);
    expect(await instruments.saveCalibration(cal, 'strings.wav')).toBe(true);
    expect(instruments.calibration()?.sourceName).toBe('strings.wav');
    expect(transport.instrument?.strings[0].hz).toBe(cal.strings[0].hz);
    expect(await instruments.setActive('druha')).toBe(false);
  });

  it('rename is kept in memory without a reload; add, remove and pin are errors', async () => {
    const instruments = TestBed.inject(InstrumentSession);
    const player = TestBed.inject(PlayerSession);
    await instruments.ready;
    player.load('Демо', demo());
    const setInstrument = vi.spyOn(player, 'setInstrument');
    expect(instruments.activeId()).toBe('my-bandura');
    expect(instruments.banduras().map((b) => b.def.id)).toEqual(['my-bandura']);

    expect(await instruments.rename('my-bandura', ' Моя ')).toBe(true);
    expect(instruments.def().name).toBe('Моя');
    expect(setInstrument).not.toHaveBeenCalled();
    expect(await instruments.rename('my-bandura', ' ')).toBe(false);
    expect(instruments.def().name).toBe('Моя');

    expect(instruments.empty()).toBe(false);
    expect(await instruments.saveBandura(otherBandura(), fakeCalibration(otherBandura()), 'x')).toBe(false);
    expect(player.error()).toBe('Бібліотека недоступна: бандуру не збережено');
    expect(await instruments.add()).toBeNull();
    expect(player.error()).toBe('Бібліотека недоступна: бандуру не додано');
    expect(await instruments.remove('my-bandura')).toBe(false);
    expect(await instruments.setCurrentCalibration('my-bandura', 'x')).toBe(false);
    expect(instruments.banduras()).toHaveLength(1);
    expect(transport.loads).toHaveLength(1);
  });
});

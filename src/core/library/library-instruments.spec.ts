import Dexie from 'dexie';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { MY_BANDURA, type InstrumentDef } from '../instrument';
import { openLibrary, type Library } from './index';
import { DEFAULT_DB_NAME } from './store/database';

const MIN = 60 * 1000;

/** BV-30: banduras, the active one and its calibration (Dexie v5 on fake-indexeddb). */
describe('Library banduras (Dexie on fake-indexeddb)', () => {
  let clock: number;
  let lib: Library;
  let factory: IDBFactory;
  let raw: Dexie;
  const T0 = Date.UTC(2026, 11, 16, 10, 0);
  const open = () => openLibrary({ indexedDB: factory, IDBKeyRange, now: () => clock });

  beforeEach(async () => {
    clock = T0;
    factory = new IDBFactory();
    lib = open();
    await lib.instruments(); // creates the database before the raw connection opens it
    raw = new Dexie(DEFAULT_DB_NAME, { indexedDB: factory, IDBKeyRange });
    await raw.open();
  });
  afterEach(() => {
    raw.close();
    lib.close();
  });

  /** Direct access, for states the API cannot make yet (BV-34: delete, «Зробити поточним»). */
  const row = (table: string, id: string) => raw.table(table).get(id);
  const patch = (table: string, id: string, change: object) => raw.table(table).update(id, change);

  const other = (id = 'b2', name = 'Друга'): InstrumentDef => ({
    id,
    name,
    transposition: 0,
    strings: MY_BANDURA.strings.map((s) => ({ ...s, referenceHz: s.referenceHz * 2 })),
  });
  const cal = (instrumentId: string, hz: number) => ({
    version: 1 as const,
    instrumentId,
    sampleRate: 48000,
    grid: { hzStart: 58.59, hzStep: 11.72 },
    strings: [{ stringId: 's1', order: 1, presetHz: 59.5, hz, cents: 0, onset: 1, template: [0.6, 0.8] }],
  });

  it('a new library has «Моя бандура», active, uncalibrated', async () => {
    expect(await lib.instruments()).toEqual([{ ...MY_BANDURA, createdAt: T0, updatedAt: T0 }]);
    expect(await lib.activeInstrument()).toEqual({ def: MY_BANDURA, calibration: null });
    expect(await row('instruments', 'my-bandura')).toMatchObject({ rev: 1, deletedAt: null, activeCalibrationId: null });
    expect(await raw.table('settings').toArray()).toEqual([]);
  });

  it('seeds only when the database is created: a renamed seed stays renamed after reopening', async () => {
    clock += MIN;
    await lib.saveInstrument({ ...MY_BANDURA, name: 'Стара' });
    lib.close();
    lib = open();
    expect((await lib.instruments()).map((i) => [i.id, i.name])).toEqual([['my-bandura', 'Стара']]);
  });

  it('saveInstrument: create rev 1; update rev+1 keeps createdAt and the pinned calibration; only def fields stored', async () => {
    clock += MIN;
    const withExtras = { ...other(), createdAt: 1, rev: 99, strings: other().strings.map((s) => ({ ...s, hz: 1, id: 'x' })) };
    const created = await lib.saveInstrument(withExtras);
    expect(created).toEqual({ ...other(), createdAt: T0 + MIN, updatedAt: T0 + MIN });
    expect(await row('instruments', 'b2')).toEqual({ ...other(), createdAt: T0 + MIN, updatedAt: T0 + MIN, rev: 1, deletedAt: null, activeCalibrationId: null });

    await patch('instruments', 'b2', { activeCalibrationId: 'c-pinned' });
    clock += MIN;
    const updated = await lib.saveInstrument({ ...other(), name: '  Нова назва ', transposition: 2 });
    expect(updated).toMatchObject({ name: 'Нова назва', transposition: 2, createdAt: T0 + MIN, updatedAt: T0 + 2 * MIN });
    expect(await row('instruments', 'b2')).toMatchObject({ rev: 2, activeCalibrationId: 'c-pinned', deletedAt: null });
    expect((await lib.instruments()).map((i) => i.id)).toEqual(['my-bandura', 'b2']);
  });

  it('saveInstrument: an invalid def is rejected and nothing is stored', async () => {
    await expect(lib.saveInstrument({ ...other(), strings: other().strings.slice(1) })).rejects.toThrow('має бути 21 струна');
    await expect(lib.saveInstrument({ ...other(), transposition: 0.5 })).rejects.toThrow('транспозиція');
    await expect(lib.saveInstrument({ ...other(), name: ' ' })).rejects.toThrow('немає назви');
    expect(await row('instruments', 'b2')).toBeUndefined();
  });

  it('saveInstrument: a deleted bandura is rejected and not listed', async () => {
    await lib.saveInstrument(other());
    await patch('instruments', 'b2', { deletedAt: T0 });
    await expect(lib.saveInstrument(other())).rejects.toThrow('бандуру видалено: b2');
    expect((await lib.instruments()).map((i) => i.id)).toEqual(['my-bandura']);
  });

  it('setActiveInstrument: switches, rev+1 per change, same id is a no-op', async () => {
    await lib.saveInstrument(other());
    await lib.setActiveInstrument('b2');
    expect((await lib.activeInstrument())!.def).toEqual(other());
    expect(await row('settings', 'activeInstrumentId')).toEqual({ key: 'activeInstrumentId', value: 'b2', rev: 1, updatedAt: T0 });

    clock += MIN;
    await lib.setActiveInstrument('my-bandura');
    await lib.setActiveInstrument('my-bandura');
    expect((await lib.activeInstrument())!.def.id).toBe('my-bandura');
    expect(await row('settings', 'activeInstrumentId')).toMatchObject({ value: 'my-bandura', rev: 2, updatedAt: T0 + MIN });
  });

  it('setActiveInstrument: an unknown or deleted bandura is rejected, the active one stays', async () => {
    await lib.saveInstrument(other());
    await patch('instruments', 'b2', { deletedAt: T0 });
    await expect(lib.setActiveInstrument('nope')).rejects.toThrow('бандуру не знайдено: nope');
    await expect(lib.setActiveInstrument('b2')).rejects.toThrow('бандуру не знайдено: b2');
    expect(await row('settings', 'activeInstrumentId')).toBeUndefined();
    expect((await lib.activeInstrument())!.def.id).toBe('my-bandura');
  });

  it('activeInstrument falls back to the oldest bandura when the set one is missing or deleted, then to null', async () => {
    clock += MIN;
    await lib.saveInstrument(other('b2'));
    clock += MIN;
    await lib.saveInstrument(other('b3', 'Третя'));
    await lib.setActiveInstrument('b3');

    await raw.table('instruments').delete('b3');
    expect((await lib.activeInstrument())!.def.id).toBe('my-bandura');

    await patch('instruments', 'my-bandura', { deletedAt: T0 });
    expect((await lib.activeInstrument())!.def.id).toBe('b2');

    await raw.table('settings').put({ key: 'activeInstrumentId', value: 'my-bandura', rev: 5, updatedAt: T0 }); // deleted
    expect((await lib.activeInstrument())!.def.id).toBe('b2');

    await patch('instruments', 'b2', { deletedAt: T0 });
    expect(await lib.activeInstrument()).toBeNull();
  });

  it('saveCalibration: rejects an unknown or deleted bandura; new rows carry rev 1 / deletedAt null', async () => {
    await expect(lib.saveCalibration(cal('nope', 59), 'x.wav')).rejects.toThrow('бандуру не знайдено: nope');
    await lib.saveInstrument(other());
    await patch('instruments', 'b2', { deletedAt: T0 });
    await expect(lib.saveCalibration(cal('b2', 59), 'x.wav')).rejects.toThrow('бандуру не знайдено: b2');
    expect(await raw.table('calibrations').count()).toBe(0);

    const saved = await lib.saveCalibration(cal('my-bandura', 59.2), 'струни.wav');
    expect(await row('calibrations', saved.id)).toMatchObject({ instrumentId: 'my-bandura', rev: 1, deletedAt: null, createdAt: T0 });
    expect((await lib.activeInstrument())!.calibration).toMatchObject({ id: saved.id, sourceName: 'струни.wav' });
  });

  it('the active calibration: pinned one if set and not deleted, else the newest; deleted rows are skipped; another bandura\'s never', async () => {
    clock += MIN;
    await lib.saveInstrument(other());
    const a = await lib.saveCalibration(cal('my-bandura', 59.1), 'a.wav');
    clock += MIN;
    const b = await lib.saveCalibration(cal('my-bandura', 59.3), 'b.wav');
    clock += MIN;
    await lib.saveCalibration(cal('b2', 120), 'інша.wav');
    expect((await lib.activeInstrument())!.calibration!.id).toBe(b.id);

    await patch('instruments', 'my-bandura', { activeCalibrationId: a.id });
    const pinned = (await lib.activeInstrument())!.calibration!;
    expect(pinned).toMatchObject({ id: a.id, sourceName: 'a.wav' });
    expect(pinned.calibration.strings[0].hz).toBe(59.1);
    expect((await lib.latestCalibration('my-bandura'))!.id).toBe(b.id); // latest = newest, not the pinned one

    await patch('calibrations', a.id, { deletedAt: T0 });
    expect((await lib.activeInstrument())!.calibration!.id).toBe(b.id);
    await patch('calibrations', b.id, { deletedAt: T0 });
    expect((await lib.activeInstrument())!.calibration).toBeNull();
    expect(await lib.latestCalibration('my-bandura')).toBeNull();
    expect(await lib.calibrations('my-bandura')).toEqual([]);
  });

  it('saving a calibration lets a pinned older one go: the new one plays', async () => {
    const a = await lib.saveCalibration(cal('my-bandura', 59.1), 'a.wav');
    await patch('instruments', 'my-bandura', { activeCalibrationId: a.id });
    clock += MIN;
    const b = await lib.saveCalibration(cal('my-bandura', 59.3), 'b.wav');
    expect((await lib.activeInstrument())!.calibration!.id).toBe(b.id);
    expect(await row('instruments', 'my-bandura')).toMatchObject({ activeCalibrationId: null, rev: 2, updatedAt: T0 + MIN });
  });

  describe('BV-34: banduras(), rename, delete, pin', () => {
    it('banduras(): an empty library gives no active id and no items', async () => {
      await patch('instruments', 'my-bandura', { deletedAt: T0 });
      expect(await lib.banduras()).toEqual({ activeId: null, items: [] });
    });

    it('banduras(): live banduras oldest first, history newest first, current = newest; deleted rows skipped', async () => {
      clock += MIN;
      await lib.saveInstrument(other());
      const a = await lib.saveCalibration(cal('my-bandura', 59.1), 'a.wav');
      clock += MIN;
      const b = await lib.saveCalibration(cal('my-bandura', 59.3), 'b.wav');
      clock += MIN;
      const gone = await lib.saveCalibration(cal('my-bandura', 59.5), 'gone.wav');
      await patch('calibrations', gone.id, { deletedAt: T0 });
      await lib.saveCalibration(cal('b2', 120), 'інша.wav');

      const { activeId, items } = await lib.banduras();
      expect(activeId).toBe('my-bandura');
      expect(items.map((i) => i.def.id)).toEqual(['my-bandura', 'b2']);
      expect(items[0].def).toEqual(MY_BANDURA);
      expect(items[0].history.map((h) => h.id)).toEqual([b.id, a.id]);
      expect(items[0].current).toEqual(items[0].history[0]);
      expect(items[0].current!.calibration.strings[0].hz).toBe(59.3);
      expect(items[1].history.map((h) => h.sourceName)).toEqual(['інша.wav']);
      expect(items[0].def).not.toHaveProperty('createdAt');
    });

    it('banduras(): a bandura without calibrations has current null and empty history', async () => {
      expect((await lib.banduras()).items[0]).toEqual({ def: MY_BANDURA, current: null, history: [] });
    });

    it('banduras(): activeId follows the settings row and falls back to the oldest like activeInstrument()', async () => {
      clock += MIN;
      await lib.saveInstrument(other('b2'));
      clock += MIN;
      await lib.saveInstrument(other('b3', 'Третя'));
      await lib.setActiveInstrument('b3');
      expect((await lib.banduras()).activeId).toBe('b3');

      await patch('instruments', 'b3', { deletedAt: T0 }); // settings point at a deleted row
      const fallback = await lib.banduras();
      expect(fallback.activeId).toBe('my-bandura');
      expect(fallback.activeId).toBe((await lib.activeInstrument())!.def.id);

      await raw.table('instruments').delete('b3'); // ... and at a missing one
      expect((await lib.banduras()).activeId).toBe('my-bandura');
    });

    it('banduras(): current is the pinned calibration', async () => {
      const a = await lib.saveCalibration(cal('my-bandura', 59.1), 'a.wav');
      clock += MIN;
      const b = await lib.saveCalibration(cal('my-bandura', 59.3), 'b.wav');
      await patch('instruments', 'my-bandura', { activeCalibrationId: a.id });
      const [item] = (await lib.banduras()).items;
      expect(item.current!.id).toBe(a.id);
      expect(item.history.map((h) => h.id)).toEqual([b.id, a.id]);
    });

    it('renameInstrument: trims, rev+1, other fields kept', async () => {
      clock += MIN;
      await lib.renameInstrument('my-bandura', '  Нова  ');
      expect(await row('instruments', 'my-bandura')).toMatchObject({ name: 'Нова', rev: 2, updatedAt: T0 + MIN, createdAt: T0, transposition: MY_BANDURA.transposition });
      expect((await lib.banduras()).items[0].def.name).toBe('Нова');
    });

    it('renameInstrument: the same name (after trim) is a no-op', async () => {
      clock += MIN;
      await lib.renameInstrument('my-bandura', ` ${MY_BANDURA.name} `);
      expect(await row('instruments', 'my-bandura')).toMatchObject({ rev: 1, updatedAt: T0 });
    });

    it('renameInstrument: empty, unknown and deleted are rejected, nothing changes', async () => {
      await expect(lib.renameInstrument('my-bandura', '   ')).rejects.toThrow('назва порожня');
      await expect(lib.renameInstrument('nope', 'X')).rejects.toThrow('бандуру не знайдено: nope');
      await lib.saveInstrument(other());
      await patch('instruments', 'b2', { deletedAt: T0 });
      await expect(lib.renameInstrument('b2', 'X')).rejects.toThrow('бандуру не знайдено: b2');
      expect(await row('instruments', 'my-bandura')).toMatchObject({ name: MY_BANDURA.name, rev: 1 });
      expect(await row('instruments', 'b2')).toMatchObject({ name: 'Друга', rev: 1 });
    });

    it('deleteInstrument: soft-deletes the bandura and its live calibrations (rev+1), leaves the others', async () => {
      await lib.saveInstrument(other());
      const a = await lib.saveCalibration(cal('b2', 120), 'a.wav');
      const b = await lib.saveCalibration(cal('b2', 121), 'b.wav');
      const mine = await lib.saveCalibration(cal('my-bandura', 59.1), 'm.wav');
      await patch('calibrations', b.id, { deletedAt: 5 }); // already deleted: untouched
      clock += MIN;
      await lib.deleteInstrument('b2');

      expect(await row('instruments', 'b2')).toMatchObject({ deletedAt: T0 + MIN, rev: 2, updatedAt: T0 + MIN });
      expect(await row('calibrations', a.id)).toMatchObject({ deletedAt: T0 + MIN, rev: 2 });
      expect(await row('calibrations', b.id)).toMatchObject({ deletedAt: 5, rev: 1 });
      expect(await row('calibrations', mine.id)).toMatchObject({ deletedAt: null, rev: 1 });
      expect(await row('instruments', 'my-bandura')).toMatchObject({ deletedAt: null, rev: 1 });
      expect(await raw.table('settings').toArray()).toEqual([]); // the settings row is not written
      expect((await lib.banduras()).items.map((i) => i.def.id)).toEqual(['my-bandura']);
      expect(await lib.calibrations('b2')).toEqual([]);
    });

    it('deleteInstrument: the last live bandura, an unknown one and a second delete are rejected', async () => {
      await expect(lib.deleteInstrument('my-bandura')).rejects.toThrow('Остання бандура');
      await expect(lib.deleteInstrument('nope')).rejects.toThrow('бандуру не знайдено: nope');
      await lib.saveInstrument(other());
      await lib.deleteInstrument('b2');
      await expect(lib.deleteInstrument('b2')).rejects.toThrow('бандуру не знайдено: b2');
      await expect(lib.deleteInstrument('my-bandura')).rejects.toThrow('Остання бандура');
      expect(await row('instruments', 'my-bandura')).toMatchObject({ deletedAt: null, rev: 1 });
    });

    it('deleteInstrument: a failure leaves the rows and calibrations untouched', async () => {
      const c = await lib.saveCalibration(cal('my-bandura', 59.1), 'a.wav');
      await expect(lib.deleteInstrument('my-bandura')).rejects.toThrow('Остання бандура');
      expect(await row('instruments', 'my-bandura')).toMatchObject({ deletedAt: null, rev: 1 });
      expect(await row('calibrations', c.id)).toMatchObject({ deletedAt: null, rev: 1 });
    });

    it('deleteInstrument: deleting the active bandura makes the oldest live one active', async () => {
      clock += MIN;
      await lib.saveInstrument(other('b2'));
      clock += MIN;
      await lib.saveInstrument(other('b3', 'Третя'));
      await lib.setActiveInstrument('b3');
      await lib.deleteInstrument('b3');
      expect((await lib.banduras()).activeId).toBe('my-bandura');
      expect((await lib.activeInstrument())!.def.id).toBe('my-bandura');
      expect(await row('settings', 'activeInstrumentId')).toMatchObject({ value: 'b3', rev: 1 });
    });

    it('deleteInstrument: a bandura with a pinned calibration goes with it', async () => {
      await lib.saveInstrument(other());
      const a = await lib.saveCalibration(cal('b2', 120), 'a.wav');
      await lib.saveCalibration(cal('b2', 121), 'b.wav');
      await lib.setActiveCalibration('b2', a.id);
      await lib.deleteInstrument('b2');
      expect(await row('instruments', 'b2')).toMatchObject({ deletedAt: T0, activeCalibrationId: a.id });
      expect(await row('calibrations', a.id)).toMatchObject({ deletedAt: T0, rev: 2 });
      expect((await lib.banduras()).items.map((i) => i.def.id)).toEqual(['my-bandura']);
    });

    it('setActiveCalibration: pins, rev+1; banduras() and activeInstrument() play the pinned one', async () => {
      const a = await lib.saveCalibration(cal('my-bandura', 59.1), 'a.wav');
      clock += MIN;
      const b = await lib.saveCalibration(cal('my-bandura', 59.3), 'b.wav');
      expect((await lib.banduras()).items[0].current!.id).toBe(b.id);

      clock += MIN;
      await lib.setActiveCalibration('my-bandura', a.id);
      expect(await row('instruments', 'my-bandura')).toMatchObject({ activeCalibrationId: a.id, rev: 2, updatedAt: T0 + 2 * MIN });
      expect((await lib.banduras()).items[0].current!.id).toBe(a.id);
      expect((await lib.activeInstrument())!.calibration!.id).toBe(a.id);
    });

    it('setActiveCalibration: pinning the newest one is an explicit pin; pinning the same one again is a no-op', async () => {
      const a = await lib.saveCalibration(cal('my-bandura', 59.1), 'a.wav');
      clock += MIN;
      await lib.setActiveCalibration('my-bandura', a.id);
      expect(await row('instruments', 'my-bandura')).toMatchObject({ activeCalibrationId: a.id, rev: 1 + 1 });
      clock += MIN;
      await lib.setActiveCalibration('my-bandura', a.id);
      expect(await row('instruments', 'my-bandura')).toMatchObject({ rev: 2, updatedAt: T0 + MIN });
    });

    it('setActiveCalibration: another bandura\'s, a deleted, an unknown calibration and a bad bandura are rejected', async () => {
      await lib.saveInstrument(other());
      const mine = await lib.saveCalibration(cal('my-bandura', 59.1), 'm.wav');
      const theirs = await lib.saveCalibration(cal('b2', 120), 't.wav');
      const dead = await lib.saveCalibration(cal('my-bandura', 59.2), 'd.wav');
      await patch('calibrations', dead.id, { deletedAt: T0 });

      await expect(lib.setActiveCalibration('my-bandura', theirs.id)).rejects.toThrow('калібрування не знайдено');
      await expect(lib.setActiveCalibration('my-bandura', dead.id)).rejects.toThrow('калібрування не знайдено');
      await expect(lib.setActiveCalibration('my-bandura', 'nope')).rejects.toThrow('калібрування не знайдено');
      await expect(lib.setActiveCalibration('nope', mine.id)).rejects.toThrow('бандуру не знайдено: nope');
      await patch('instruments', 'b2', { deletedAt: T0 });
      await expect(lib.setActiveCalibration('b2', theirs.id)).rejects.toThrow('бандуру не знайдено: b2');
      expect(await row('instruments', 'my-bandura')).toMatchObject({ activeCalibrationId: null, rev: 1 });
    });

    it('setActiveCalibration: a later saveCalibration clears the pin, the new one plays', async () => {
      const a = await lib.saveCalibration(cal('my-bandura', 59.1), 'a.wav');
      clock += MIN;
      await lib.saveCalibration(cal('my-bandura', 59.3), 'b.wav');
      await lib.setActiveCalibration('my-bandura', a.id);
      clock += MIN;
      const c = await lib.saveCalibration(cal('my-bandura', 59.5), 'c.wav');
      expect(await row('instruments', 'my-bandura')).toMatchObject({ activeCalibrationId: null });
      expect((await lib.banduras()).items[0].current!.id).toBe(c.id);
    });
  });
});

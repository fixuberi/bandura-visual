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
});

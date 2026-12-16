import { TestBed } from '@angular/core/testing';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { MY_BANDURA, createInstrument } from '../../core/instrument';
import { fixture } from '../../core/fixtures/load';
import { openLibrary, type Library } from '../../core/library';
import { importMusicXml } from '../../core/score';
import { LIBRARY } from '../library/library-session';
import { PlayerSession } from '../session/player-session';
import { fakeCalibration, otherBandura } from '../testing/banduras';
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
});

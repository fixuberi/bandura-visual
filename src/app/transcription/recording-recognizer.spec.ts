import { TestBed } from '@angular/core/testing';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLibrary, type Library } from '../../core/library';
import { RECORDINGS_DIR, repoFile } from '../../core/fixtures/load';
import { MY_BANDURA } from '../../core/instrument';
import { decodeWav, encodeWav } from '../../core/recording';
import { InstrumentSession } from '../instrument/instrument-session';
import { LIBRARY } from '../library/library-session';
import { PlayerSession } from '../session/player-session';
import { fakeCalibration, otherBandura } from '../testing/banduras';
import { SilentTransport } from '../transport/silent-transport';
import { TRANSPORT } from '../transport/transport.token';
import { decodeAudioFile, type Take } from './audio-file';
import { NO_CALIBRATION_TEXT, RecordingRecognizer } from './recording-recognizer';

/** jsdom has no Worker: the DSP runs inline (dsp-client.ts fallback), same code as in the worker. */
describe('RecordingRecognizer (calibrate → save → transcribe → player + library)', () => {
  let library: Library;
  let rec: RecordingRecognizer;
  let session: PlayerSession;
  let instruments: InstrumentSession;
  const take = (name: string, seconds?: number): Take => {
    const r = decodeWav(repoFile(`${RECORDINGS_DIR}/${name}.wav`));
    const samples = seconds ? r.samples.subarray(0, seconds * r.sampleRate) : r.samples;
    return { samples, sampleRate: r.sampleRate, duration: samples.length / r.sampleRate, fileName: `${name}.wav`, path: `C:\\Записи\\${name}.wav` };
  };

  beforeEach(() => {
    localStorage.clear();
    library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    TestBed.configureTestingModule({
      providers: [
        { provide: TRANSPORT, useValue: new SilentTransport(() => 0) },
        { provide: LIBRARY, useValue: library },
      ],
    });
    rec = TestBed.inject(RecordingRecognizer);
    session = TestBed.inject(PlayerSession);
    instruments = TestBed.inject(InstrumentSession);
  });
  afterEach(() => library.close());

  it('without a calibration: a clear message, nothing loaded', async () => {
    await rec.transcribe(take('chords', 5));
    expect(session.error()).toBe(NO_CALIBRATION_TEXT);
    expect(session.piece()).toBeNull();
  });

  it('calibrates, keeps the calibration, transcribes into the player and the library', async () => {
    await rec.calibrate(take('strings-1-21'));
    const pending = rec.pending()!;
    expect(pending.result.problems).toEqual([]);
    expect(pending.result.strings).toHaveLength(21);
    expect(await rec.saveCalibration()).toBe(true);
    expect(rec.pending()).toBeNull();
    expect(instruments.calibration()?.sourceName).toBe('strings-1-21.wav');
    expect((await library.latestCalibration('my-bandura'))?.calibration.strings).toHaveLength(21);
    // the synth now plays the measured Hz (D32)
    const measured = pending.result.calibration!.strings.map((s) => s.hz);
    expect(session.instrument().strings.map((s) => s.hz)).toEqual(measured);

    await rec.transcribe(take('chords', 12));
    expect(session.error()).toBeNull();
    const piece = session.piece()!;
    expect(piece.name).toBe('chords');
    expect(piece.score.source).toBe('recording');
    expect(piece.score.notes.length).toBeGreaterThan(5);
    expect(session.playback().metronome).toBe(false);
    const [entry] = (await library.shelf()).recordings;
    expect(entry).toMatchObject({ source: 'recording', recording: { fileName: 'chords.wav', path: 'C:\\Записи\\chords.wav', sampleRate: 48000 } });
    expect(piece.compositionId).toBe(entry.id);
    expect(rec.busy()).toBeNull();
  }, 60_000);

  it('uses the active bandura\'s calibration: none after a switch, then that bandura\'s own, without the "other instrument" error', async () => {
    await rec.calibrate(take('strings-1-21'));
    const mine = rec.pending()!.result.calibration!;
    await rec.saveCalibration();

    await library.saveInstrument(otherBandura());
    await instruments.setActive('druha');
    await rec.transcribe(take('chords', 5));
    expect(session.error()).toBe(NO_CALIBRATION_TEXT); // «Моя бандура»'s calibration is not used for «Друга»
    expect(session.piece()).toBeNull();

    session.error.set(null);
    expect(await instruments.saveCalibration({ ...mine, instrumentId: 'druha' }, 'druha.wav')).toBe(true);
    await rec.transcribe(take('chords', 5));
    expect(session.error()).toBeNull();
    expect(session.piece()?.score.source).toBe('recording');
    expect(session.instrument().id).toBe('druha');
  }, 60_000);

  it('a calibration measured before a switch is kept for the bandura it was measured on', async () => {
    await library.saveInstrument(otherBandura());
    await rec.calibrate(take('strings-1-21'));
    await instruments.setActive('druha');
    expect(await rec.saveCalibration()).toBe(true);
    expect(instruments.calibration()).toBeNull();
    expect((await library.latestCalibration('my-bandura'))?.sourceName).toBe('strings-1-21.wav');
    expect(await library.latestCalibration('druha')).toBeNull();
  }, 60_000);

  it('the panel target: calibrate measures against that bandura; its deletion drops the pending result', async () => {
    await instruments.add(otherBandura());
    await instruments.setActive('my-bandura'); // not the createdAt tie-break
    rec.openPanel();
    expect(rec.panelTarget()).toBeNull();
    expect(rec.panelBandura().def.id).toBe('my-bandura');

    rec.openPanel('druha');
    expect(rec.panelOpen()).toBe(true);
    expect(rec.panelBandura().def.name).toBe('Друга');
    await rec.calibrate(take('strings-1-21', 15));
    const p = rec.pending()!;
    expect(p).toMatchObject({ fileName: 'strings-1-21.wav', instrumentId: 'druha', name: 'Друга' });
    expect(p.result.strings[6].name).toBe('ре·2');
    expect(p.result.strings[6].presetHz).toBe(otherBandura().strings[6].referenceHz);
    expect(instruments.activeId()).toBe('my-bandura');

    rec.discardPendingFor('my-bandura');
    expect(rec.pending()).toBe(p);
    expect(await instruments.remove('druha')).toBe(true);
    expect(rec.pending()).toBeNull();
    expect(rec.panelBandura().def.id).toBe('my-bandura'); // the target is gone → the active one
  }, 60_000);

  it('a rejected calibration cannot be saved', async () => {
    await rec.calibrate(take('strings-1-21', 15));
    expect(rec.pending()?.result.calibration).toBeNull();
    expect(await rec.saveCalibration()).toBe(false);
    expect(instruments.calibration()).toBeNull();
  }, 60_000);

  it('decodes our WAV exactly, keeping name and path', async () => {
    const bytes = repoFile(`${RECORDINGS_DIR}/chords.wav`);
    const t = await decodeAudioFile(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, 'chords.wav', 'C:\\x.wav');
    expect(t).toMatchObject({ sampleRate: 48000, fileName: 'chords.wav', path: 'C:\\x.wav' });
    expect(t.duration).toBeCloseTo(56.1, 1);
  });
});

/** «Запис…» of the «Відкрити» dialog: a fake bridge whose file dialog resolves when the test says so. */
describe('RecordingRecognizer.openRecording (phases, cancel; nothing loaded or saved)', () => {
  let library: Library;
  let rec: RecordingRecognizer;
  let session: PlayerSession;
  let instruments: InstrumentSession;
  let choose: (f: { fileName: string; path: string; bytes: Uint8Array } | null) => void;
  const openAudioFile = vi.fn(() => new Promise<{ fileName: string; path: string; bytes: Uint8Array } | null>((r) => (choose = r)));
  /** The first `seconds` of a repo recording as WAV bytes, as main sends them. */
  const wavFile = (name: string, seconds: number) => {
    const r = decodeWav(repoFile(`${RECORDINGS_DIR}/${name}.wav`));
    const samples = r.samples.slice(0, seconds * r.sampleRate);
    return { fileName: `${name}.wav`, path: `C:\\Записи\\${name}.wav`, bytes: new Uint8Array(encodeWav({ samples, sampleRate: r.sampleRate, duration: seconds })) };
  };

  beforeEach(async () => {
    localStorage.clear();
    openAudioFile.mockClear();
    window.banduraDesktop = { openAudioFile } as unknown as typeof window.banduraDesktop;
    library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    TestBed.configureTestingModule({
      providers: [
        { provide: TRANSPORT, useValue: new SilentTransport(() => 0) },
        { provide: LIBRARY, useValue: library },
      ],
    });
    rec = TestBed.inject(RecordingRecognizer);
    session = TestBed.inject(PlayerSession);
    instruments = TestBed.inject(InstrumentSession);
    await instruments.ready;
  });
  afterEach(() => {
    delete window.banduraDesktop;
    library.close();
  });

  it('without a calibration: failed with the calibration text, no file dialog', async () => {
    expect(await rec.openRecording()).toEqual({ kind: 'failed', message: NO_CALIBRATION_TEXT });
    expect(openAudioFile).not.toHaveBeenCalled();
    expect(rec.busy()).toBeNull();
  });

  it('busy and «picking» while the file dialog is open, so a second start is refused; closed → picked-none', async () => {
    await instruments.saveCalibration(fakeCalibration(MY_BANDURA), 'fake.wav');
    const job = rec.openRecording();
    expect(rec.busy()).toBe('transcribe');
    expect(rec.phase()).toBe('picking');
    await vi.waitFor(() => expect(openAudioFile).toHaveBeenCalledOnce());
    expect(rec.progressText()).toBe('Вибір файлу…');
    expect(await rec.openRecording()).toEqual({ kind: 'failed', message: 'Розпізнавання вже триває.' });
    choose(null);
    expect(await job).toEqual({ kind: 'picked-none' });
    expect([rec.busy(), rec.phase()]).toEqual([null, 'idle']);
  });

  it('a calibration running → refused with its own reason', async () => {
    rec.busy.set('calibrate');
    expect(await rec.openRecording()).toEqual({ kind: 'failed', message: 'Йде калібрування.' });
    expect(rec.busy()).toBe('calibrate');
  });

  it('«Скасувати» after the file was chosen → cancelled, nothing loaded or saved', async () => {
    await instruments.saveCalibration(fakeCalibration(MY_BANDURA), 'fake.wav');
    const job = rec.openRecording();
    await vi.waitFor(() => expect(openAudioFile).toHaveBeenCalledOnce());
    choose(wavFile('chords', 5));
    // the inline DSP (no Worker in jsdom) would finish before a timer-based wait: cancel at the first microtask in 'running'
    for (let i = 0; i < 1000 && rec.phase() !== 'running'; i++) await Promise.resolve();
    expect(rec.phase()).toBe('running');
    rec.cancel();
    expect(await job).toEqual({ kind: 'cancelled' });
    expect([rec.busy(), rec.phase()]).toEqual([null, 'idle']);
    expect(session.piece()).toBeNull();
    expect(session.error()).toBeNull();
    expect((await library.shelf()).recordings).toEqual([]);
  }, 60_000);

  it('a transcribed file is returned with its audio reference; the player and the library are untouched', async () => {
    await instruments.saveCalibration(fakeCalibration(MY_BANDURA), 'fake.wav');
    rec.cancel(); // no job: a no-op
    const job = rec.openRecording();
    await vi.waitFor(() => expect(openAudioFile).toHaveBeenCalledOnce());
    choose(wavFile('chords', 5));
    const r = await job;
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.title).toBe('chords');
    expect(r.score.source).toBe('recording');
    expect(r.recording).toMatchObject({ fileName: 'chords.wav', path: 'C:\\Записи\\chords.wav', sampleRate: 48000 });
    expect(r.recording.duration).toBeCloseTo(5, 1);
    expect(session.piece()).toBeNull();
    expect((await library.shelf()).recordings).toEqual([]);
    expect(rec.busy()).toBeNull();
  }, 60_000);
});

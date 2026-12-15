import { TestBed } from '@angular/core/testing';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLibrary, type Library } from '../../core/library';
import { RECORDINGS_DIR, repoFile } from '../../core/fixtures/load';
import { decodeWav } from '../../core/recording';
import { LIBRARY } from '../library/library-session';
import { PlayerSession } from '../session/player-session';
import { SilentTransport } from '../transport/silent-transport';
import { TRANSPORT } from '../transport/transport.token';
import { decodeAudioFile, type Take } from './audio-file';
import { NO_CALIBRATION_TEXT, RecordingRecognizer } from './recording-recognizer';

/** jsdom has no Worker: the DSP runs inline (dsp-client.ts fallback), same code as in the worker. */
describe('RecordingRecognizer (calibrate → save → transcribe → player + library)', () => {
  let library: Library;
  let rec: RecordingRecognizer;
  let session: PlayerSession;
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
    expect(rec.active()?.sourceName).toBe('strings-1-21.wav');
    expect((await library.latestCalibration('my-bandura'))?.calibration.strings).toHaveLength(21);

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

  it('a fresh session reads the active calibration from the library', async () => {
    await rec.calibrate(take('strings-1-21'));
    await rec.saveCalibration();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: TRANSPORT, useValue: new SilentTransport(() => 0) },
        { provide: LIBRARY, useValue: library },
      ],
    });
    const again = TestBed.inject(RecordingRecognizer);
    await again.load();
    expect(again.active()?.sourceName).toBe('strings-1-21.wav');
    expect(again.history()).toHaveLength(1);
  }, 60_000);

  it('a rejected calibration cannot be saved', async () => {
    await rec.calibrate(take('strings-1-21', 15));
    expect(rec.pending()?.result.calibration).toBeNull();
    expect(await rec.saveCalibration()).toBe(false);
    expect(rec.active()).toBeNull();
  }, 60_000);

  it('decodes our WAV exactly, keeping name and path', async () => {
    const bytes = repoFile(`${RECORDINGS_DIR}/chords.wav`);
    const t = await decodeAudioFile(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, 'chords.wav', 'C:\\x.wav');
    expect(t).toMatchObject({ sampleRate: 48000, fileName: 'chords.wav', path: 'C:\\x.wav' });
    expect(t.duration).toBeCloseTo(56.1, 1);
  });
});

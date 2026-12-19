import { FakeContext, FakeNode, chunk, domError, installFakeMic, type FakeMic } from '../fixtures/fake-capture';
import { RecordingError, startListening } from './index';

let mic: FakeMic;
const noop = () => undefined;

beforeEach(() => {
  mic = installFakeMic();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('startListening', () => {
  it.each([
    ['NotAllowedError', 'permission'],
    ['NotFoundError', 'no-device'],
    ['NotReadableError', 'no-device'],
    ['AbortError', 'other'],
  ])('maps %s to %s', async (domName, kind) => {
    mic.getUserMedia.mockRejectedValueOnce(domError(domName));
    const err = await startListening({ onSamples: noop }).catch((e) => e);
    expect(err).toBeInstanceOf(RecordingError);
    expect((err as RecordingError).kind).toBe(kind);
  });

  it('a worklet failure is an "other" error and releases the microphone', async () => {
    FakeContext.addModuleError = new Error('boom');
    const err = await startListening({ onSamples: noop }).catch((e) => e);
    expect((err as RecordingError).kind).toBe('other');
    expect(mic.track.stopped).toBe(true);
  });

  it('captures raw at the device rate with the chosen device', async () => {
    const s = await startListening({ deviceId: 'dev-1', onSamples: noop });
    const audio = mic.getUserMedia.mock.calls[0][0].audio;
    expect([audio.echoCancellation, audio.noiseSuppression, audio.autoGainControl]).toEqual([false, false, false]);
    expect(audio.deviceId).toEqual({ exact: 'dev-1' });
    expect(FakeContext.last.options).toEqual({ sampleRate: 44100 });
    expect(s.info.sampleRate).toBe(44100);
    s.stop();
  });

  it('hands every chunk to onSamples in order and keeps none', async () => {
    const got: number[][] = [];
    const s = await startListening({ onSamples: (x) => got.push([...x]) });
    FakeNode.last.emit(chunk(1, 2));
    FakeNode.last.emit(chunk(3));
    FakeNode.last.emit({ type: 'flushed' }); // not a chunk: ignored
    FakeNode.last.emit(chunk(4, 5));
    expect(got).toEqual([[1, 2], [3], [4, 5]]);
    expect(s).not.toHaveProperty('elapsed');
    s.stop();
  });

  it('stop releases the tracks and context and silences onSamples', async () => {
    const onSamples = vi.fn();
    const s = await startListening({ onSamples });
    s.stop();
    expect(mic.track.stopped).toBe(true);
    expect(FakeContext.last.closed).toBe(true);
    expect(FakeNode.last.disconnected).toBe(true);
    FakeNode.last.emit(chunk(1));
    expect(onSamples).not.toHaveBeenCalled();
  });

  it('stop is synchronous (no flush) and idempotent', async () => {
    const s = await startListening({ onSamples: noop });
    s.stop();
    expect(() => s.stop()).not.toThrow();
    expect(FakeNode.last.flushes).toBe(0);
    expect(mic.track.stopped).toBe(true);
  });

  it('onLost fires when the track ends', async () => {
    const onLost = vi.fn();
    const s = await startListening({ onSamples: noop, onLost });
    mic.track.end();
    expect(onLost).toHaveBeenCalledTimes(1);
    s.stop();
  });

  it('onLost does not fire after stop', async () => {
    const onLost = vi.fn();
    const s = await startListening({ onSamples: noop, onLost });
    s.stop();
    mic.track.end();
    expect(onLost).not.toHaveBeenCalled();
  });

  it('level() is the RMS of the latest chunk, 0 before any', async () => {
    const s = await startListening({ onSamples: noop });
    expect(s.level()).toBe(0);
    FakeNode.last.emit(chunk(0.5, -0.5, 0.5, -0.5));
    expect(s.level()).toBeCloseTo(0.5, 6);
    expect(s.level()).toBeCloseTo(0.5, 6); // not reset by reading
    FakeNode.last.emit(chunk(0, 0));
    expect(s.level()).toBe(0);
    s.stop();
  });
});

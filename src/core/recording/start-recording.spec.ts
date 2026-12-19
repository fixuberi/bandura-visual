import { FakeContext, FakeNode, chunk, domError, installFakeMic, type FakeMic } from '../fixtures/fake-capture';
import { RecordingError, startRecording } from './index';

let mic: FakeMic;

beforeEach(() => {
  mic = installFakeMic();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('startRecording: opening the microphone', () => {
  it.each([
    ['NotAllowedError', 'permission'],
    ['SecurityError', 'permission'],
    ['NotFoundError', 'no-device'],
    ['OverconstrainedError', 'no-device'],
    ['NotReadableError', 'no-device'],
    ['AbortError', 'other'],
  ])('maps %s to %s', async (domName, kind) => {
    mic.getUserMedia.mockRejectedValueOnce(domError(domName));
    const err = await startRecording().catch((e) => e);
    expect(err).toBeInstanceOf(RecordingError);
    expect((err as RecordingError).kind).toBe(kind);
  });

  it('asks for a raw signal: EC / NS / AGC off', async () => {
    await startRecording();
    const audio = mic.getUserMedia.mock.calls[0][0].audio;
    expect([audio.echoCancellation, audio.noiseSuppression, audio.autoGainControl]).toEqual([false, false, false]);
  });

  it('opens the context at the track rate and reports it', async () => {
    mic.track.settings = { ...mic.track.settings, sampleRate: 44100 };
    const s = await startRecording();
    expect(FakeContext.last.options).toEqual({ sampleRate: 44100 });
    expect(s.info.sampleRate).toBe(44100);
    expect(s.info.deviceLabel).toBe('Fake mic');
  });

  it('falls back to the context default rate when the track reports none', async () => {
    mic.track.settings = {};
    const s = await startRecording();
    expect(FakeContext.last.options).toBeUndefined();
    expect(s.info.sampleRate).toBe(48000);
  });

  it('uses the rate the context really runs at', async () => {
    FakeContext.rateOverride = 48000; // asked 44100, got 48000
    const s = await startRecording();
    expect(s.info.sampleRate).toBe(48000);
  });

  it('passes the chosen device as an exact constraint', async () => {
    await startRecording({ deviceId: 'dev-1' });
    expect(mic.getUserMedia.mock.calls[0][0].audio.deviceId).toEqual({ exact: 'dev-1' });
  });

  it('a worklet failure is an "other" error and releases the microphone', async () => {
    FakeContext.addModuleError = new Error('boom');
    const err = await startRecording().catch((e) => e);
    expect(err).toBeInstanceOf(RecordingError);
    expect((err as RecordingError).kind).toBe('other');
    expect(mic.track.stopped).toBe(true);
    expect(FakeContext.last.closed).toBe(true);
  });
});

describe('startRecording: the take', () => {
  it('concatenates the chunks into the take', async () => {
    const s = await startRecording();
    FakeNode.last.emit(chunk(1, 2));
    FakeNode.last.emit(chunk(3));
    FakeNode.last.emit(chunk(4, 5));
    expect(s.elapsed()).toBeCloseTo(5 / 44100, 9);
    const rec = await s.stop();
    expect([...rec.samples]).toEqual([1, 2, 3, 4, 5]);
    expect(rec.sampleRate).toBe(44100);
    expect(rec.duration).toBeCloseTo(5 / 44100, 9);
  });

  it('keeps the chunk the worklet posts while flushing', async () => {
    const s = await startRecording();
    FakeNode.last.emit(chunk(1));
    FakeNode.pendingOnFlush = [chunk(2, 3)];
    const rec = await s.stop();
    expect([...rec.samples]).toEqual([1, 2, 3]);
  });

  it('reports peak since the last read and a sticky clipped flag', async () => {
    const s = await startRecording();
    FakeNode.last.emit(chunk(0.2, -0.5));
    expect(s.level()).toEqual({ peak: 0.5, clipped: false });
    expect(s.level()).toEqual({ peak: 0, clipped: false });
    FakeNode.last.emit(chunk(1));
    expect(s.level()).toEqual({ peak: 1, clipped: true });
    expect(s.level().clipped).toBe(true);
  });

  it('stop releases the tracks and closes the context', async () => {
    const s = await startRecording();
    await s.stop();
    expect(mic.track.stopped).toBe(true);
    expect(FakeContext.last.closed).toBe(true);
    expect(FakeNode.last.disconnected).toBe(true);
  });

  it('stop waits at most 1 s for a worklet that never answers, keeping what it has', async () => {
    vi.useFakeTimers();
    const s = await startRecording();
    FakeNode.answerFlush = false;
    FakeNode.last.emit(chunk(7, 8));
    let done = false;
    const p = s.stop().then((r) => ((done = true), r));
    await vi.advanceTimersByTimeAsync(999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    const rec = await p;
    expect([...rec.samples]).toEqual([7, 8]);
    expect(mic.track.stopped).toBe(true);
  });

  it('stop twice rejects; cancel releases without a take and is safe twice', async () => {
    const s = await startRecording();
    await s.stop();
    await expect(s.stop()).rejects.toThrow();
    const s2 = await startRecording();
    s2.cancel();
    s2.cancel();
    expect(mic.track.stopped).toBe(true);
    expect(FakeContext.last.closed).toBe(true);
  });

  it('onLost fires when the track ends', async () => {
    const onLost = vi.fn();
    await startRecording({ onLost });
    mic.track.end();
    expect(onLost).toHaveBeenCalledTimes(1);
  });

  it('onLost does not fire after stop or cancel', async () => {
    const onLost = vi.fn();
    const s = await startRecording({ onLost });
    await s.stop();
    mic.track.end();
    const s2 = await startRecording({ onLost });
    s2.cancel();
    mic.track.end();
    expect(onLost).not.toHaveBeenCalled();
  });
});

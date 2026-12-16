import { createInstrument, MY_BANDURA } from '../../core/instrument';
import type { PlaybackState } from '../../core/playback/contract';
import type { Timeline } from '../../core/timeline';
import { SilentTransport } from './silent-transport';

const myBandura = createInstrument(MY_BANDURA);

const timeline = (duration: number): Timeline => ({ events: [], missing: [], melody: [], systemTimes: [0], duration });

describe('SilentTransport', () => {
  let ms = 0;
  let t: SilentTransport;
  const advance = (seconds: number) => (ms += seconds * 1000);

  beforeEach(() => {
    ms = 1000;
    t = new SilentTransport(() => ms);
    t.load(timeline(10), myBandura, 120);
  });

  it('runs on the wall clock while playing and holds while paused', async () => {
    expect(t.now()).toBe(0);
    await t.play();
    advance(2);
    expect(t.now()).toBeCloseTo(2);
    t.pause();
    advance(5);
    expect(t.now()).toBeCloseTo(2);
    expect(t.state().status).toBe('paused');
  });

  it('scales time by tempo, keeping the position when tempo changes', async () => {
    await t.play();
    advance(2);
    t.setTempo(0.5);
    advance(2);
    expect(t.now()).toBeCloseTo(3);
    t.setTempo(9);
    expect(t.state().tempoFactor).toBe(1.5);
  });

  it('seeks within the piece', () => {
    t.seek(4);
    expect(t.now()).toBe(4);
    t.seek(99);
    expect(t.now()).toBe(10);
  });

  it('wraps inside the loop', async () => {
    t.setLoop({ from: 2, to: 4 });
    t.seek(1);
    await t.play();
    advance(3.5); // 1 → 4.5 → wraps to 2.5
    expect(t.now()).toBeCloseTo(2.5);
    expect(t.state().loop).toEqual({ from: 2, to: 4 });
  });

  it('stops at the end, notifies, and restarts from 0', async () => {
    const seen: PlaybackState[] = [];
    t.subscribe((s) => seen.push(s));
    await t.play();
    advance(11);
    expect(t.now()).toBe(10);
    expect(seen.at(-1)?.status).toBe('stopped');
    await t.play();
    expect(t.now()).toBe(0);
  });

  it('shows the picture later by the latency calibration while playing', async () => {
    t.setLatencyCalibration(200);
    t.seek(5);
    expect(t.now()).toBe(5);
    await t.play();
    advance(1);
    expect(t.now()).toBeCloseTo(5.8);
    expect(t.state().latencyCalibrationMs).toBe(200);
  });

  it('notifies subscribers until they unsubscribe', () => {
    const seen: boolean[] = [];
    const off = t.subscribe((s) => seen.push(s.metronome));
    t.setMetronome(true);
    off();
    t.setMetronome(false);
    expect(seen).toEqual([true]);
  });
});

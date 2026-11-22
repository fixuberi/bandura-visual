"""Calibration: strings-1-21.wav (each string plucked once, 1 -> 21) -> measured Hz per string + spectral templates.

  .venv/Scripts/python.exe -I calibrate.py [strings-1-21]   -> out/calibration.json (method B builds its templates from it)

Plucks = the 21 strongest spectral-flux peaks at least 1.5 s apart (the recording has a pluck every ≈3 s and a few
weaker handling noises). The order is checked, not assumed: measured pitches must rise string by string.
Pitch: zero-padded FFT of 0.2-1.5 s after the pluck (past the attack glide), harmonic-sum search +-150 cents around
the preset Hz (partials 1..8, small inharmonicity allowed), then parabolic refinement of the fundamental peak.
"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import numpy as np
import librosa

import common

SR = 48000


def strongest_onsets(x, sr, n, min_gap=1.5, hop=256):
    env = librosa.onset.onset_strength(y=x, sr=sr, hop_length=hop)
    peaks = [i for i in range(1, len(env) - 1) if env[i] >= env[i - 1] and env[i] > env[i + 1]]
    peaks.sort(key=lambda i: -env[i])
    chosen = []
    for i in peaks:
        if all(abs(i - j) * hop / sr >= min_gap for j in chosen):
            chosen.append(i)
        if len(chosen) == n:
            break
    return sorted(c * hop / sr for c in chosen), env


def measure_f0(seg, sr, f_guess):
    n = 1 << 20
    w = np.hanning(len(seg))
    spec = np.abs(np.fft.rfft(seg * w, n))
    freqs = np.fft.rfftfreq(n, 1 / sr)
    lspec = np.log(spec + 1e-9 * spec.max())

    def at(f):
        return np.interp(f, freqs, lspec)

    best = None
    for c in np.arange(-150, 150.5, 1):
        f = f_guess * 2 ** (c / 1200)
        score = 0
        for k in range(1, 9):
            fk = k * f
            if fk > sr / 2 - 100:
                break
            # partial k may sit a little sharp (stiff string): take the max within +0..+15 cents
            score += max(at(fk * 2 ** (d / 1200)) for d in (0, 5, 10, 15))
        if best is None or score > best[0]:
            best = (score, f)
    f = best[1]
    # refine on the fundamental peak (+-20 cents), parabolic interpolation
    lo, hi = np.searchsorted(freqs, [f * 2 ** (-20 / 1200), f * 2 ** (20 / 1200)])
    i = lo + int(np.argmax(spec[lo:hi]))
    a, b, c = np.log(spec[i - 1:i + 2] + 1e-20)
    p = 0.5 * (a - c) / (a - 2 * b + c)
    f1 = freqs[i] + p * (freqs[1] - freqs[0])
    # relative level of the fundamental vs the strongest partial (weak f0 on low strings -> harmonic matters)
    parts = []
    for k in range(1, 9):
        lo, hi = np.searchsorted(freqs, [k * f1 * 2 ** (-30 / 1200), k * f1 * 2 ** (30 / 1200)])
        parts.append(float(spec[lo:hi].max()) if hi > lo else 0.0)
    parts = np.array(parts)
    return float(f1), (20 * np.log10(parts / parts.max() + 1e-12)).round(1).tolist()


def main(name='strings-1-21'):
    x, sr = common.load(name)
    assert sr == SR, sr
    pre = common.preset()
    onsets, _ = strongest_onsets(x, sr, 21)
    rows = []
    for (num, sname, midi, hz), t in zip(pre, onsets):
        nxt = [o for o in onsets if o > t + 0.5]
        end = min(t + 1.5, (nxt[0] - 0.05) if nxt else t + 1.5)
        seg = x[int((t + 0.2) * sr):int(end * sr)]
        f1, partials_db = measure_f0(seg, sr, hz)
        rows.append(dict(string=num, name=sname, onset=round(t, 3), preset_hz=hz, hz=round(f1, 2),
                         cents_vs_preset=round(float(common.cents(f1, hz)), 1),
                         cents_vs_et=round(float(common.cents(f1, 440 * 2 ** ((round(69 + 12 * np.log2(f1 / 440)) - 69) / 12))), 1),
                         partials_db=partials_db))
    hz = np.array([r['hz'] for r in rows])
    order_ok = bool(np.all(np.diff(hz) > 0))
    common.save_json(common.OUT / 'calibration.json', dict(source=name, sample_rate=sr, order_rising=order_ok,
                                                          strings=rows))
    print(f'order rising: {order_ok}')
    print('str  name   onset   preset   measured  cents  vs-ET  partials dB (1..8)')
    for r in rows:
        print(f"{r['string']:>3}  {r['name']:<5} {r['onset']:6.2f}  {r['preset_hz']:7.1f}  {r['hz']:8.2f}  {r['cents_vs_preset']:+6.1f}  {r['cents_vs_et']:+5.1f}  {r['partials_db'][:6]}")


if __name__ == '__main__':
    main(*sys.argv[1:])

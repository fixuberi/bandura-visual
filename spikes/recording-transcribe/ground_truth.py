"""Ground truth for chords.wav: which string starts when.

  .venv/Scripts/python.exe -I ground_truth.py   -> truth/chords.truth.json (+ evidence tables on stdout)

Known: the strings. The «Акорди» exercise (D10) = 4 chords of 5 strings; which chord each sound cluster is was read
off the spectrogram by hand (lowest string + sustained partials) -> CLUSTERS. Timing is free (no metronome).

Measured: the onsets. Spectral-flux peaks (librosa onset_strength, hop 128 = 2.7 ms) inside each cluster; peaks
closer than 20 ms are one pluck. A peak = one or more strings plucked at that moment.

Hand-assigned with evidence: which string is which peak (CURATED). Three helpers, none reliable alone:
- `ls`   - least-squares amplitudes of the string's *separable* partials (>= 12 Hz from every partial of the other
           chord strings; exact frequencies from a 1 s window after the cluster) in each inter-peak interval,
           relative to their level after the cluster. A jump from < 0.4 to >= 1 = the string starts at that peak.
           Best evidence where the interval is >= 40 ms; useless for octave pairs (D3 = 2 x D2: no own partial).
- `nnls` - NNLS of the positive spectral difference (43 ms after vs before the peak) on the chord's 5 calibration
           templates, string -> peak by Hungarian. Fooled when the pluck changes the partial mix (checked: it put
           string 9 on the first peak of cluster 0; a 330 ms high-resolution FFT shows F4 only after 4.73 s).
- `asc`  - bass -> treble order, as the exercise is written (demo: each chord string by string, upwards).
The spectrogram zooms decide where the helpers disagree (README: how to render them). Variants `notes_asc` and
`notes_nnls` are kept to show how much a method's score depends on the order inside a chord.

`ignore`: windows where a detection is neither a hit nor an extra note - a chord the player changed on the fly
(51.45-52.65 s: strings 5 7 9 10 11 sound, not chord 2), a light touch of string 13 (19.20-19.45 s), and an
unidentified pluck at the end of cluster 8 (34.03-34.07 s, all helpers point to the octave partner of string 11).
"""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import librosa
import numpy as np
from scipy.optimize import linear_sum_assignment, nnls
from scipy.signal import find_peaks

import common

CHORDS = {1: [1, 4, 6, 9, 11], 2: [2, 5, 7, 10, 12], 3: [3, 6, 8, 11, 13], 4: [4, 7, 9, 11, 14]}
# (approximate cluster start s, chord) - read off the spectrogram
CLUSTERS = [(4.40, 1), (7.51, 1), (13.21, 2), (15.43, 2), (20.60, 3), (22.86, 3), (30.42, 4), (32.26, 4),
            (33.74, 4), (37.91, 1), (41.99, 2), (45.90, 3), (53.58, 4)]
# cluster -> {string: peak index}; comment = deciding evidence (ls / nnls / asc / zoom = spectrogram)
CURATED = {
    0: {1: 0, 4: 1, 6: 2, 9: 3, 11: 4},  # ls: 6@2, 9@3; asc for the rest; nnls wrong on 9 (see docstring)
    1: {1: 0, 6: 0, 4: 1, 9: 2, 11: 3},  # ls: 6 already in interval 0; 9@2, 11@3 all agree
    2: {2: 0, 5: 0, 7: 0, 10: 1, 12: 2},  # ls: 5, 7 present at once, 12@2; 10 ambiguous -> asc
    3: {2: 0, 5: 0, 7: 0, 10: 1, 12: 3},  # ls: 7 in interval 0, 10 jumps at 1; peak 2 (27 ms before 3) - none
    4: {3: 0, 6: 1, 8: 2, 11: 3, 13: 4},  # all three helpers agree
    5: {3: 0, 8: 0, 6: 1, 11: 2, 13: 3},  # ls: 6, 8 present by peak 1 (26 ms after 0); nnls: 8 rises at 0
    6: {4: 0, 7: 0, 9: 0, 11: 2, 14: 2},  # zoom: 4 7 9 at 30.42, 11 + 14 at 30.635; ls: 11@2
    7: {4: 0, 7: 0, 9: 0, 11: 2, 14: 2},  # zoom: same two-group roll; ls: 9 in interval 0; peak 3 - none
    8: {4: 0, 9: 0, 7: 1, 14: 2, 11: 3},  # ls: 7, 9 by peak 1; zoom: 14 brightens at 33.84; 11@3 nnls + asc
    9: {1: 0, 6: 1, 4: 2, 9: 3, 11: 4},  # zoom + ls: 1@0; ls + nnls: 4@2; 9@3, 11@4 all agree
    10: {2: 0, 7: 1, 10: 2, 5: 3, 12: 4},  # ls: 10 jumps at 2; nnls: 7@1, 5@3; 12@4 all agree
    11: {3: 0, 8: 1, 6: 2, 11: 3, 13: 4},  # ls: 8 jumps at 1; nnls: 6@2; 11@3 nnls + asc
    12: {4: 0, 9: 0, 14: 0, 7: 1, 11: 1},  # nnls: 14@0, 7@1; ls + nnls: 11@1
}
IGNORE = [(51.45, 52.65, 'акорд змінено на ходу: звучать 5 7 9 10 11'),
          (19.20, 19.45, 'легкий дотик струни 13'),
          (34.03, 34.07, 'невідомий щипок наприкінці кластера 8')]
PEAK_MIN = 0.45  # onset_strength units; the weakest clear pluck in the file is ~0.6
MERGE = 0.020
N_FFT = 2048  # nnls helper: 43 ms, 23 Hz bins


def flux_peaks(x, sr):
    env = librosa.onset.onset_strength(y=x, sr=sr, hop_length=128)
    pk, _ = find_peaks(env, height=PEAK_MIN, distance=2)
    return pk * 128 / sr, env[pk]


def merge_close(times, heights, gap=MERGE):
    out = []
    for t, h in sorted(zip(times, heights)):
        if out and t - out[-1][0] < gap:
            out[-1] = (out[-1][0], max(h, out[-1][1]))  # keep the earlier time: the start of the attack
        else:
            out.append((t, h))
    return [t for t, _ in out]


def assign(score):
    """score[string, peak] -> peak index per string; every peak >= 1 string when there are fewer peaks, <= 3 each."""
    ns, npk = score.shape
    if npk >= ns:
        r, c = linear_sum_assignment(-score)
        return list(c[np.argsort(r)])
    big = 1e3  # the first copy of each peak must be used
    r, c = linear_sum_assignment(-np.hstack([score + big, score, score]))
    return list((c % npk)[np.argsort(r)])


def _spec(x, sr, t, n_fft):
    i = int(t * sr)
    seg = np.pad(x[i:i + n_fft], (0, max(0, n_fft - len(x[i:i + n_fft]))))
    f = np.fft.rfftfreq(n_fft, 1 / sr)
    return np.abs(np.fft.rfft(seg * np.hanning(n_fft)))[(f >= 50) & (f <= 4000)]


def chord_templates(strings, cal, xs, sr):
    W = []
    for s in strings:
        t = cal['strings'][s - 1]['onset']
        v = sum(_spec(xs, sr, t + 0.05 + k * 0.035, N_FFT) for k in range(10))
        W.append(v / np.linalg.norm(v))
    return np.array(W).T


def nnls_rise(x, sr, peaks, W):
    rise = np.zeros((W.shape[1], len(peaks)))
    for j, p in enumerate(peaks):
        d = np.maximum(_spec(x, sr, p + 0.005, N_FFT) - _spec(x, sr, p - 0.005 - N_FFT / sr, N_FFT), 0)
        rise[:, j], _ = nnls(W, d)
    return rise / (rise.max(axis=1, keepdims=True) + 1e-12)


def exact_partials(x, sr, t, strings, hz, K=12):
    seg = x[int((t + 0.1) * sr):int((t + 1.1) * sr)]
    n = 1 << 20
    S = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), n))
    f = np.fft.rfftfreq(n, 1 / sr)
    P = {}
    for s in strings:
        P[s] = []
        for k in range(1, K + 1):
            g = k * hz[s - 1] * (1 + 0.0003 * k * k)  # stiff strings: partials run a little sharp
            m = (f > g * 2 ** (-35 / 1200)) & (f < g * 2 ** (35 / 1200))
            P[s].append(float(f[m][np.argmax(S[m])]))
    return P


def ls_presence(x, sr, peaks, strings, P):
    """Per string: amplitude of its separable partials in each inter-peak interval / amplitude after the cluster."""
    allf = [(s, k, P[s][k]) for s in strings for k in range(len(P[s])) if P[s][k] < 3000]
    bounds = [(peaks[j] + 0.003, (peaks[j + 1] - 0.002) if j + 1 < len(peaks) else peaks[j] + 0.12)
              for j in range(len(peaks))] + [(peaks[-1] + 0.2, peaks[-1] + 0.35)]
    amps = []
    for a, b in bounds:
        if b - a < 0.025:
            amps.append(None)
            continue
        t = np.arange(int(a * sr), int(b * sr)) / sr
        A = np.column_stack([fn(2 * np.pi * fr * t) for _, _, fr in allf for fn in (np.cos, np.sin)])
        c, *_ = np.linalg.lstsq(A, x[int(a * sr):int(b * sr)], rcond=None)
        amps.append(np.hypot(c[0::2], c[1::2]))
    out = {}
    for s in strings:
        own = [i for i, (ss, k, fr) in enumerate(allf)
               if ss == s and all(abs(fr - q) >= 12 for o in strings if o != s for q in P[o])]
        if not own:
            out[s] = None
            continue
        ref = np.sqrt(np.sum(amps[-1][own] ** 2))
        out[s] = [None if a is None else round(float(np.sqrt(np.sum(a[own] ** 2)) / ref), 2) for a in amps[:-1]]
    return out


def build():
    x, sr = common.load('chords')
    cal = json.loads((common.OUT / 'calibration.json').read_text())
    xs, _ = common.load(cal['source'])
    hz = common.calibrated_hz()
    times, heights = flux_peaks(x, sr)
    notes, asc, auto, clusters = [], [], [], []
    for ci, (t0, chord) in enumerate(CLUSTERS):
        m = (times >= t0 - 0.1) & (times <= t0 + 0.45)
        peaks = merge_close(times[m], heights[m])
        strings = CHORDS[chord]
        rise = nnls_rise(x, sr, peaks, chord_templates(strings, cal, xs, sr))
        pick = assign(rise)
        ls = ls_presence(x, sr, peaks, strings, exact_partials(x, sr, peaks[-1], strings, hz))
        cur = CURATED[ci]
        assert sorted(cur) == strings and max(cur.values()) < len(peaks), (ci, cur, peaks)
        for s in strings:
            notes.append(dict(string=s, onset=round(peaks[cur[s]], 4), cluster=ci, chord=chord))
            auto.append(dict(string=s, onset=round(peaks[pick[strings.index(s)]], 4), cluster=ci, chord=chord))
        for s, t in zip(strings, sorted(peaks[cur[s]] for s in strings)):  # same slots, bass -> treble
            asc.append(dict(string=s, onset=round(t, 4), cluster=ci, chord=chord))
        clusters.append(dict(index=ci, chord=chord, peaks=[round(p, 4) for p in peaks],
                             span_ms=round(1000 * (peaks[-1] - peaks[0])), curated=cur,
                             nnls={s: rise[i].round(2).tolist() for i, s in enumerate(strings)}, ls=ls))
    truth = dict(source='chords', notes=notes, notes_asc=asc, notes_nnls=auto,
                 ignore=[dict(start=a, end=b, why=w) for a, b, w in IGNORE], clusters=clusters)
    common.save_json(common.HERE / 'truth/chords.truth.json', truth)

    def agree(var):
        k = lambda n: (n['cluster'], n['string'])
        return sum(abs(a['onset'] - b['onset']) <= 0.05 for a, b in zip(sorted(notes, key=k), sorted(var, key=k)))
    print(f'{len(notes)} notes, {len(clusters)} clusters; within +-50 ms of the curated onset: '
          f'bass->treble {agree(asc)}, nnls {agree(auto)}')
    for c in clusters:
        print(f"#{c['index']:<2} chord {c['chord']} peaks " + ' '.join(f'{p:.3f}' for p in c['peaks']))
        for s in CHORDS[c['chord']]:
            ls = c['ls'][s]
            lss = ' '.join('  .  ' if v is None else f'{v:5.2f}' for v in ls) if ls else 'no separable partial'
            print(f"   s{s:<3} curated@{c['curated'][s]}  nnls {' '.join(f'{v:4.2f}' for v in c['nnls'][s])}  "
                  f"| ls {lss}")


if __name__ == '__main__':
    build()

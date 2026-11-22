"""Method B: per-string spectral templates from the calibration recording + NNLS activations + per-string onsets.

  .venv/Scripts/python.exe -I method_templates.py <name> [--rel 0.08 --floor 0.04 --ratio 1.5 --memory 16
                                                          --tag default]   -> out/tpl-<tag>/<name>.notes.json

1. Templates: for each string, the mean magnitude spectrum 50-400 ms after its pluck in strings-1-21.wav
   (STFT 4096 / Hann, 50 Hz - 4 kHz), L2-normalised; plus one flat template that soaks up pluck noise.
2. Activations: every STFT frame (hop 256 = 5.3 ms) of the recording = NNLS mix of the templates -> H[string, t].
   Sustain of earlier notes is just part of the mix - it does not hide a new note, it is subtracted by the solver.
3. Per-string onsets: rise of H across half a window (see detect: relative to the strongest simultaneous rise,
   an absolute floor, and after/before ratio); one onset per string per 120 ms.
4. Timing: each onset snaps to the nearest broadband spectral-flux peak within +-40 ms (the 85 ms window smears
   the activation rise; flux has 2.7 ms resolution). No flux peak nearby -> not a pluck (beating, decay).
Tried and left off (worse on chords.wav): attack + sustain templates per string (SPANS), pluck-noise templates
(ATTACK), dropping weak octave partners (--ghost).
"""
import argparse
import json
import pathlib
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import librosa
import numpy as np
from scipy.optimize import nnls
from scipy.signal import find_peaks

import common

N_FFT, HOP = 4096, 256
F_LO, F_HI = 50.0, 4000.0
LAG = 8  # frames (43 ms): half the STFT window - the activation has fully risen / not yet started
MEMORY = 16  # frames: 'before' = max of H over lag..memory frames back (beating of a ringing string is not a pluck)
MIN_GAP = 0.120
SNAP = 0.040
ATTACK = 0  # s after the calibration pluck: frame for the pluck-noise templates (0 = none)
SPANS = [(0.05, 0.40)]  # s after the calibration pluck (tried attack + sustain pair: more extra notes)


def spectrogram(x, sr):
    S = np.abs(librosa.stft(x.astype(np.float32), n_fft=N_FFT, hop_length=HOP, window='hann', center=True))
    f = librosa.fft_frequencies(sr=sr, n_fft=N_FFT)
    keep = (f >= F_LO) & (f <= F_HI)
    return S[keep], HOP / sr


def templates(sr):
    cal = json.loads((common.OUT / 'calibration.json').read_text())
    x, sr2 = common.load(cal['source'])
    assert sr2 == sr, (sr2, sr)
    S, dt = spectrogram(x, sr)
    W = []
    for s in cal['strings']:
        for lo, hi in SPANS:  # one template per stage of the note: high partials die first
            v = S[:, int((s['onset'] + lo) / dt):int((s['onset'] + hi) / dt)].mean(axis=1)
            W.append(v / np.linalg.norm(v))
    flat = np.ones(S.shape[0])
    W.append(flat / np.linalg.norm(flat))
    if ATTACK:
        # pluck noise: the frame just after each calibration pluck minus that string's tone; non-string components
        for i, s in enumerate(cal['strings']):
            f = S[:, int((s['onset'] + ATTACK) / dt)]
            tone = W[i * len(SPANS)]
            r = np.maximum(f - (f @ tone) * tone, 0)
            W.append(r / (np.linalg.norm(r) + 1e-12))
    return np.array(W).T  # bins x (21 x len(SPANS) + 1 + 21 attack)


def activations(S, W):
    """NNLS per frame -> H[22, frames]: 21 strings (their stage templates summed) + all noise templates summed."""
    G = np.zeros((W.shape[1], S.shape[1]), dtype=np.float32)
    for t in range(S.shape[1]):
        G[:, t], _ = nnls(W, S[:, t], maxiter=400)
    k = len(SPANS)
    return np.vstack([G[:21 * k].reshape(21, k, -1).sum(axis=1), G[21 * k:].sum(axis=0, keepdims=True)])


def flux_peaks(x, sr):
    env = librosa.onset.onset_strength(y=x, sr=sr, hop_length=128)
    pk, _ = find_peaks(env, height=0.3, distance=3)
    return pk * 128 / sr


def detect(H, dt, flux, rel=0.08, floor=0.04, ratio=1.5, ghost=0.0, lag=LAG, memory=MEMORY, need_flux=True):
    """Per-string onsets from activations H[22, frames]: rise = H(t + lag) - max H(t - memory .. t - lag).
    Kept if rise >= rel x the strongest rise of any string within +-30 ms (harmonic ghosts of a loud note are
    a fraction of it), rise >= floor x the loud level of the recording, and H after >= ratio x H before (a ringing
    string must really be re-plucked)."""
    Hs = H[:21]
    n = Hs.shape[1]
    scale = np.percentile(Hs.sum(axis=0), 99) + 1e-9
    after = np.zeros_like(Hs)
    before = np.zeros_like(Hs)
    after[:, :n - lag] = Hs[:, lag:]
    for k in range(lag, memory + 1):
        before[:, k:] = np.maximum(before[:, k:], Hs[:, :n - k])
    rise = np.maximum(after - before, 0)
    w = max(1, int(0.03 / dt))
    local_max = np.lib.stride_tricks.sliding_window_view(np.pad(rise.max(axis=0), w, mode='edge'), 2 * w + 1).max(axis=1)
    notes = []
    for s in range(21):
        pk, _ = find_peaks(rise[s], height=floor * scale, distance=max(1, int(MIN_GAP / dt)))
        for p in pk:
            if rise[s, p] < rel * local_max[p] or after[s, p] < ratio * before[s, p]:
                continue
            t = p * dt
            near = flux[np.abs(flux - t) <= SNAP]
            if len(near):
                t = float(near[np.argmin(np.abs(near - t))])
            elif need_flux:
                continue  # an activation rise with no attack in the waveform: beating / decay, not a pluck
            notes.append(dict(string=s + 1, onset=round(t, 4), strength=round(float(rise[s, p] / scale), 3)))
    notes.sort(key=lambda n: n['onset'])
    return drop_octave_ghosts(notes, ghost) if ghost else notes


def drop_octave_ghosts(notes, ghost, hz=None, window=0.03, tol_cents=40):
    """A string whose Hz is k x (k = 2, 3, 4) another string's, starting within 30 ms of it with a rise < `ghost` x
    the partner's, is the partner's partials, not a pluck (and the other way round for a weak sub-octave)."""
    hz = common.calibrated_hz() if hz is None else hz
    drop = set()
    for i, a in enumerate(notes):
        for j, b in enumerate(notes):
            if i == j or abs(a['onset'] - b['onset']) > window:
                continue
            lo, hi = (a, b) if hz[a['string'] - 1] < hz[b['string'] - 1] else (b, a)
            r = hz[hi['string'] - 1] / hz[lo['string'] - 1]
            k = round(r)
            if k < 2 or k > 4 or abs(common.cents(r, k)) > tol_cents:
                continue
            if hi['strength'] < ghost * lo['strength']:
                drop.add(id(hi))
            elif lo['strength'] < ghost * hi['strength']:
                drop.add(id(lo))
    return [n for n in notes if id(n) not in drop]


def run(name, rel=0.08, floor=0.04, ratio=1.5, ghost=0.0, memory=MEMORY, tag='default'):
    x, sr = common.load(name)
    t0 = time.perf_counter()
    W = templates(sr)
    t_tpl = time.perf_counter() - t0
    t1 = time.perf_counter()
    S, dt = spectrogram(x, sr)
    H = activations(S, W)
    flux = flux_peaks(x, sr)
    notes = detect(H, dt, flux, rel, floor, ratio, ghost, memory=memory)
    secs = time.perf_counter() - t1
    res = dict(method='templates', params=dict(rel=rel, floor=floor, ratio=ratio, ghost=ghost, memory=memory),
               notes=notes, seconds=round(secs, 3),
               templates_s=round(t_tpl, 3), audio_seconds=round(len(x) / sr, 2))
    common.save_json(common.OUT / f'tpl-{tag}' / f'{name}.notes.json', res)
    np.save(common.OUT / f'tpl-{tag}' / f'{name}.H.npy', H)
    print(f'{name}: {len(notes)} notes, {secs:.2f} s for {len(x) / sr:.1f} s audio (templates {t_tpl:.2f} s)')
    return res


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('name')
    ap.add_argument('--rel', type=float, default=0.08)
    ap.add_argument('--floor', type=float, default=0.04)
    ap.add_argument('--ratio', type=float, default=1.5)
    ap.add_argument('--ghost', type=float, default=0.0)
    ap.add_argument('--memory', type=int, default=MEMORY)
    ap.add_argument('--tag', default='default')
    a = ap.parse_args()
    run(a.name, a.rel, a.floor, a.ratio, a.ghost, a.memory, a.tag)

"""Spectrogram + detected notes, for looking at the result by eye.

  .venv/Scripts/python.exe -I plot.py <name> <out dir with notes> [more dirs ...] [--truth truth/chords.truth.json]
      -> out/plots/<name>-<from>s.png, one PNG per 14 s

CQT 50 Hz - 6.4 kHz, 1/3 semitone, hop 2.7 ms; cyan lines = measured string Hz (number at the left).
Markers sit on the string's fundamental: white rings = truth, coloured dots = methods (legend). Ignore windows grey.
"""
import argparse
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import matplotlib

matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np

import common
from features import FMIN, HOP, bin_of, cqt_mag

CHUNK = 14.0
COLORS = ['#ff4fd8', '#3df56b', '#ffd23d', '#4fb3ff']


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('name')
    ap.add_argument('dirs', nargs='+')
    ap.add_argument('--truth')
    a = ap.parse_args()
    x, sr = common.load(a.name)
    hz = common.calibrated_hz()
    C = cqt_mag(x, sr)
    D = 20 * np.log10(C / C.max() + 1e-6)
    dur = len(x) / sr
    preds = [(pathlib.Path(d).name, json.loads((pathlib.Path(d) / f'{a.name}.notes.json').read_text())['notes'])
             for d in a.dirs]
    truth = json.loads(pathlib.Path(a.truth).read_text(encoding='utf-8')) if a.truth else None
    out = common.OUT / 'plots'
    out.mkdir(parents=True, exist_ok=True)
    yb = bin_of(hz)
    for t0 in np.arange(0, dur, CHUNK):
        t1 = min(dur, t0 + CHUNK)
        i0, i1 = int(t0 * sr / HOP), int(t1 * sr / HOP)
        fig, ax = plt.subplots(figsize=(22, 8))
        ax.imshow(D[:, i0:i1], origin='lower', aspect='auto', extent=[t0, t1, 0, D.shape[0]], vmin=-70, vmax=0,
                  cmap='magma')
        ax.set_ylim(0, bin_of(4 * FMIN * 8))
        for i, b in enumerate(yb):
            ax.axhline(b, color='c', lw=0.3, alpha=0.6)
            ax.text(t0 + 0.02, b + 0.5, str(i + 1), color='c', fontsize=8)
        if truth:
            for w in truth.get('ignore', []):
                ax.axvspan(w['start'], w['end'], color='grey', alpha=0.3)
            tn = [n for n in truth['notes'] if t0 <= n['onset'] < t1]
            ax.scatter([n['onset'] for n in tn], [yb[n['string'] - 1] for n in tn], s=110, facecolors='none',
                       edgecolors='white', linewidths=1.2, label='truth')
        for k, (label, notes) in enumerate(preds):
            pn = [n for n in notes if t0 <= n['onset'] < t1]
            ax.scatter([n['onset'] for n in pn], [yb[n['string'] - 1] + 0.8 * (k + 1) for n in pn], s=18,
                       color=COLORS[k % len(COLORS)], label=label)
        ax.set_xlim(t0, t1)
        ax.set_xticks(np.arange(np.ceil(t0), t1, 0.5), minor=True)
        ax.set_xlabel('s')
        ax.legend(loc='upper right', fontsize=8)
        fig.tight_layout()
        fig.savefig(out / f'{a.name}-{int(t0):02d}s.png', dpi=70)
        plt.close(fig)
    print(f'plots -> {out}')


if __name__ == '__main__':
    main()

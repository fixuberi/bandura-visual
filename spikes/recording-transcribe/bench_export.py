"""Exports method B's inputs (templates W, spectrogram S) and scipy's activations H of chords.wav for the JS bench."""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import numpy as np

import common
import method_templates as M

x, sr = common.load('chords')
W = M.templates(sr)
S, dt = M.spectrogram(x, sr)
H = M.activations(S, W)
d = common.OUT / 'bench'
d.mkdir(parents=True, exist_ok=True)
W.astype(np.float32).T.copy().tofile(d / 'W.f32')  # k x bins
S.astype(np.float32).T.copy().tofile(d / 'S.f32')  # frames x bins
H.astype(np.float32).T.copy().tofile(d / 'H.f32')  # frames x k
(d / 'shape.json').write_text(json.dumps(dict(bins=int(S.shape[0]), frames=int(S.shape[1]), k=int(W.shape[1]),
                                              audio_seconds=len(x) / sr)))

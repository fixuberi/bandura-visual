"""Shared bits of spike S3: paths, the instrument preset (read from the app's TS source), WAV loading, cents."""
import json
import pathlib
import re

import numpy as np
import soundfile as sf

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parents[1]
RECORDINGS = REPO / '.claude/new-feature-planning/bandura-visual-prd/inputs/recordings'
PRESET_TS = REPO / 'src/core/instrument/presets/my-bandura.ts'
OUT = HERE / 'out'


def preset():
    """[(string number 1..21, name, written MIDI, preset Hz)] parsed from my-bandura.ts — one source of truth."""
    rows = re.findall(r"\['(\w+)', '([^']+)', (\d+), ([\d.]+), line\(", PRESET_TS.read_text(encoding='utf-8'))
    assert len(rows) == 21, len(rows)
    return [(i + 1, name, int(midi), float(hz)) for i, (_g, name, midi, hz) in enumerate(rows)]


def preset_hz():
    return np.array([r[3] for r in preset()])


def calibrated_hz():
    """Measured string frequencies from calibrate.py (out/calibration.json); falls back to the preset."""
    p = OUT / 'calibration.json'
    if not p.exists():
        return preset_hz()
    return np.array([s['hz'] for s in json.loads(p.read_text())['strings']])


def load(name_or_path, sr=None):
    """Mono float64 samples + sample rate. `name` = file stem in RECORDINGS, or a path."""
    p = pathlib.Path(name_or_path)
    if not p.suffix:
        p = RECORDINGS / f'{name_or_path}.wav'
    x, rate = sf.read(str(p), always_2d=False)
    if x.ndim > 1:
        x = x.mean(axis=1)
    if sr and sr != rate:
        import librosa
        x = librosa.resample(x, orig_sr=rate, target_sr=sr)
        rate = sr
    return x, rate


def cents(f, ref):
    return 1200 * np.log2(np.asarray(f) / np.asarray(ref))


def nearest_string(hz, strings_hz, tol_cents=None):
    """1-based string number with the nearest frequency (in cents), or None if farther than tol_cents."""
    c = np.abs(cents(hz, strings_hz))
    i = int(np.argmin(c))
    if tol_cents is not None and c[i] > tol_cents:
        return None
    return i + 1


def save_json(path, obj):
    path = pathlib.Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=1), encoding='utf-8')

"""Method C (cheap hybrid): keep a template note (B) only if Basic Pitch (A, low thresholds) also has a note on the same
string within +-60 ms; bunty (strings 1-5) pass without it. The two make different mistakes: B's extras are octave/harmonic ghosts at the pluck, A's are
spread over the sustain. Times are B's (snapped to the waveform's attack).

  .venv/Scripts/python.exe -I method_hybrid.py <name> --b out/tpl-<tag> --a out/bp-<tag> [--tag default]
      -> out/hyb-<tag>/<name>.notes.json
"""
import argparse
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import common

WINDOW = 0.060
TRUST_B_UP_TO = 5  # bunty 1-5


def intersect(b_notes, a_notes, window=WINDOW, trust_b_up_to=TRUST_B_UP_TO):
    """B notes confirmed by A on the same string; strings <= trust_b_up_to (bunty) pass unconfirmed: Basic Pitch
    misses them (weak fundamental, 59-162 Hz)."""
    by_string = {}
    for n in a_notes:
        by_string.setdefault(n['string'], []).append(n['onset'])
    return [n for n in b_notes if n['string'] <= trust_b_up_to
            or any(abs(t - n['onset']) <= window for t in by_string.get(n['string'], []))]


def run(name, b_dir, a_dir, tag='default'):
    b = json.loads((pathlib.Path(b_dir) / f'{name}.notes.json').read_text(encoding='utf-8'))
    a = json.loads((pathlib.Path(a_dir) / f'{name}.notes.json').read_text(encoding='utf-8'))
    notes = intersect(b['notes'], a['notes'])
    res = dict(method='hybrid', params=dict(b=str(b_dir), a=str(a_dir), window=WINDOW, trust_b_up_to=TRUST_B_UP_TO), notes=notes,
               seconds=round(b['seconds'] + a['seconds'], 3), audio_seconds=b['audio_seconds'])
    common.save_json(common.OUT / f'hyb-{tag}' / f'{name}.notes.json', res)
    print(f'{name}: {len(b["notes"])} B notes -> {len(notes)} confirmed by A')
    return res


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('name')
    ap.add_argument('--b', required=True)
    ap.add_argument('--a', required=True)
    ap.add_argument('--tag', default='default')
    x = ap.parse_args()
    run(x.name, x.b, x.a, x.tag)

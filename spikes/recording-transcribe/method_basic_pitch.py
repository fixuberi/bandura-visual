"""Method A: Spotify Basic Pitch (ONNX model shipped in the pip package, onnxruntime CPU) -> MIDI notes -> string.

  .venv/Scripts/python.exe -I method_basic_pitch.py <name> [--onset 0.5 --frame 0.3 --min-ms 127.7 --tag default]
      -> out/bp-<tag>/<name>.notes.json

The model sees 22.05 kHz audio, outputs note / onset / contour posteriors at 86 frames/s (11.6 ms) for MIDI
21..108; basic_pitch.note_creation turns them into notes (onset threshold, frame threshold, min length).
Note -> string: the note's MIDI pitch (concert, A4 = 440) -> Hz -> nearest string by cents (measured Hz from
calibration). The bandura is ~3 semitones low and some strings sit between semitones (string 20 = 856 Hz is
between G#5 and A5) - nearest-string-by-cents takes either neighbour. Notes > 100 cents from every string are dropped.
"""
import argparse
import pathlib
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import numpy as np

import common


def run(name, onset=0.5, frame=0.3, min_ms=127.70, tag='default'):
    from basic_pitch import ICASSP_2022_MODEL_PATH, inference
    import basic_pitch.note_creation as infer
    from basic_pitch.constants import AUDIO_SAMPLE_RATE, FFT_HOP

    model_path = pathlib.Path(ICASSP_2022_MODEL_PATH).with_name('nmp.onnx')
    path = common.RECORDINGS / f'{name}.wav'
    t0 = time.perf_counter()
    model = inference.Model(model_path)
    t_load = time.perf_counter() - t0
    t1 = time.perf_counter()
    out = inference.run_inference(path, model)
    t_nn = time.perf_counter() - t1
    t2 = time.perf_counter()
    min_len = int(np.round(min_ms / 1000 * (AUDIO_SAMPLE_RATE / FFT_HOP)))
    _midi, events = infer.model_output_to_notes(out, onset_thresh=onset, frame_thresh=frame, min_note_len=min_len,
                                                 melodia_trick=True)
    t_post = time.perf_counter() - t2
    hz = common.calibrated_hz()
    notes, dropped = [], 0
    for start, end, pitch, amp, _bends in events:
        f = 440 * 2 ** ((pitch - 69) / 12)
        s = common.nearest_string(f, hz, tol_cents=100)
        if s is None:
            dropped += 1
            continue
        notes.append(dict(string=s, onset=round(float(start), 4), offset=round(float(end), 4), midi=int(pitch),
                          amp=round(float(amp), 3)))
    notes.sort(key=lambda n: n['onset'])
    x, sr = common.load(name)
    res = dict(method='basic-pitch', params=dict(onset=onset, frame=frame, min_ms=min_ms), notes=notes,
               dropped_out_of_tuning=dropped, seconds=round(t_nn + t_post, 3), model_load_s=round(t_load, 3),
               nn_s=round(t_nn, 3), post_s=round(t_post, 3), audio_seconds=round(len(x) / sr, 2))
    common.save_json(common.OUT / f'bp-{tag}' / f'{name}.notes.json', res)
    print(f'{name}: {len(notes)} notes ({dropped} out of tuning), NN {t_nn:.2f} s + post {t_post:.2f} s '
          f'for {len(x) / sr:.1f} s audio')
    return res


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('name')
    ap.add_argument('--onset', type=float, default=0.5)
    ap.add_argument('--frame', type=float, default=0.3)
    ap.add_argument('--min-ms', type=float, default=127.70)
    ap.add_argument('--tag', default='default')
    a = ap.parse_args()
    run(a.name, a.onset, a.frame, a.min_ms, a.tag)

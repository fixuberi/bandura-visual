# recording-transcribe — spike S3 (MR.1)

A recording of bandura playing → notes per string: Basic Pitch (A) vs string templates from calibration (B) and a hybrid (C) on the MR.0 recordings. Conclusions are in [REPORT.md](REPORT.md).

| What | Where |
|---|---|
| Shared: paths, preset (read from `src/core/instrument/presets/my-bandura.ts`), WAV, cents | [common.py](common.py), CQT for plots — [features.py](features.py) |
| Calibration: 21 plucks → measured Hz, order | [calibrate.py](calibrate.py) → `out/calibration.json` |
| Ground truth for «Акорди» (Chords): clusters, onsets, manual string assignment + `ls` / `nnls` hints | [ground_truth.py](ground_truth.py) → [truth/chords.truth.json](truth/chords.truth.json) |
| Methods | [method_basic_pitch.py](method_basic_pitch.py), [method_templates.py](method_templates.py), [method_hybrid.py](method_hybrid.py) → `out/<method>/<recording>.notes.json` |
| Scoring (string + onset ±50 ms, pairing; 4 readings) | [score.py](score.py), tests [tests/test_score.py](tests/test_score.py) → `out/scores/` |
| Plots: spectrogram + notes | [plot.py](plot.py) → `out/plots/` (not in git) |
| Method B's NNLS in pure JS (can the renderer handle it) | [bench_export.py](bench_export.py) + [bench/nnls_bench.mjs](bench/nnls_bench.mjs) |

Recordings are taken from `.claude/new-feature-planning/bandura-visual-prd/inputs/recordings/`.

```
# once: venv in the spike folder (not bare python — that is the Store stub)
uv venv .venv --python "<real python 3.13, see py -0p>"
uv pip install --python .venv/Scripts/python.exe numpy scipy matplotlib soundfile onnxruntime librosa pretty_midi mir_eval resampy
uv pip install --python .venv/Scripts/python.exe --no-deps basic-pitch

bash run_all.sh            # everything: tests → calibration → ground truth → A/B/C on 3 recordings → scoring → plots → JS bench
.venv/Scripts/python.exe -I score.py truth/chords.truth.json out/tpl-default/chords.notes.json --verbose   # misses and extras
```

To view the spectrogram of an arbitrary segment — `plot.py <recording> <notes folder> [--truth ...]` (14 s per image).

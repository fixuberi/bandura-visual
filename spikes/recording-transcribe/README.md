# recording-transcribe — спайк S3 (MR.1)

Запис гри на бандурі → ноти по струнах: Basic Pitch (A) проти шаблонів струн з калібрування (B) і гібрид (C) на записах MR.0. Висновки — у [REPORT.md](REPORT.md).

| Що | Де |
|---|---|
| Спільне: шляхи, пресет (читається з `src/core/instrument/presets/my-bandura.ts`), WAV, центи | [common.py](common.py), CQT для графіків — [features.py](features.py) |
| Калібрування: 21 щипок → виміряні Гц, порядок | [calibrate.py](calibrate.py) → `out/calibration.json` |
| Еталон «Акордів»: кластери, старти, ручне призначення струн + підказки `ls` / `nnls` | [ground_truth.py](ground_truth.py) → [truth/chords.truth.json](truth/chords.truth.json) |
| Методи | [method_basic_pitch.py](method_basic_pitch.py), [method_templates.py](method_templates.py), [method_hybrid.py](method_hybrid.py) → `out/<метод>/<запис>.notes.json` |
| Скоринг (струна + старт ±50 мс, паросполучення; 4 прочитання) | [score.py](score.py), тести [tests/test_score.py](tests/test_score.py) → `out/scores/` |
| Графіки: спектрограма + ноти | [plot.py](plot.py) → `out/plots/` (не в git) |
| NNLS методу B на чистому JS (чи потягне renderer) | [bench_export.py](bench_export.py) + [bench/nnls_bench.mjs](bench/nnls_bench.mjs) |

Записи беруться з `.claude/new-feature-planning/bandura-visual-prd/inputs/recordings/`.

```
# один раз: venv у теці спайку (не bare python — це заглушка Store)
uv venv .venv --python "<справжній python 3.13, див. py -0p>"
uv pip install --python .venv/Scripts/python.exe numpy scipy matplotlib soundfile onnxruntime librosa pretty_midi mir_eval resampy
uv pip install --python .venv/Scripts/python.exe --no-deps basic-pitch

bash run_all.sh            # усе: тести → калібрування → еталон → A/B/C на 3 записах → скоринг → графіки → JS-бенч
.venv/Scripts/python.exe -I score.py truth/chords.truth.json out/tpl-default/chords.notes.json --verbose   # промахи й зайві
```

Подивитись спектрограму довільного шматка — `plot.py <запис> <тека з нотами> [--truth ...]` (по 14 с на картинку).

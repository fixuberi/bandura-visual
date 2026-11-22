#!/usr/bin/env bash
# Spike S3 end to end: calibration -> truth -> methods A/B/C on the three recordings -> scores -> plots -> JS bench.
set -euo pipefail
cd "$(dirname "$0")"
PY=".venv/Scripts/python.exe -I"
$PY tests/test_score.py
$PY calibrate.py
$PY ground_truth.py | head -1
for n in chords free-play strings-1-21; do
  $PY method_basic_pitch.py "$n" 2>/dev/null
  $PY method_basic_pitch.py "$n" --onset 0.3 --frame 0.2 --min-ms 58 --tag mid 2>/dev/null
  $PY method_templates.py "$n"
  $PY method_hybrid.py "$n" --b out/tpl-default --a out/bp-mid
done
for m in bp-default bp-mid tpl-default hyb-default; do
  echo "== $m"; $PY score.py truth/chords.truth.json "out/$m/chords.notes.json" --json "out/scores/$m.json"
done
$PY plot.py chords out/tpl-default out/bp-default out/bp-mid --truth truth/chords.truth.json
$PY plot.py free-play out/tpl-default out/bp-default
$PY -c "import sys; sys.path.insert(0, '.'); import bench_export" && node bench/nnls_bench.mjs out/bench

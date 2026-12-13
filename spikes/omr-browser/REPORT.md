# Spike M0.0 — OMR in the browser

Date: 2026-11-09 · Context: [architecture.md §1](../../.claude/new-feature-planning/bandura-visual-prd/architecture.md), [critic-objections.md](../../.claude/new-feature-planning/bandura-visual-prd/critic-objections.md) O2, O3, O13.
Question: does an OMR engine run in a desktop browser, and does it fit within **≤ 3 min/page**. Accuracy was **not** measured here.

**Environment.** Ryzen 5 7600 (6 cores / 12 threads), 32 GB RAM, Radeon RX 7800 XT, Windows 11.
Browser: Chrome 157 headless via Playwright (`--enable-unsafe-webgpu`). WebGPU adapter: AMD RDNA3, i.e. the discrete card.
Versions: onnxruntime 1.31.1 (Python and web), Pyodide 314.0.7 (Python 3.14).
Sample: `tabi.jpg` from the oemer repository. A photo of a 1681×1740 page, piano on 2 staves, 28 measures. Each variant was run **once**.

## Summary table

| Engine | Native? | In browser? | Download (first visit) | Time/page (on what) | Blockers |
|---|---|---|---|---|---|
| **oemer 0.1.8**, WebGPU | ✅ | ✅ **full pipeline** | 189 MB raw (≈150 MB gzip); of which models 109 MB | **108 s** (Chrome, RX 7800 XT): NN 24+47 s, post-processing in Pyodide 28.5 s, startup 7.7 s | None. Needs an ONNX patch and opencv < 5 (see below) |
| oemer, WASM 12 threads | — | ✅ | same | 311 s ❌ | Slow without GPU |
| oemer, WASM 4 threads (default) | — | ✅ | same | 494 s ❌ | same |
| oemer native, CPU | ✅ | — | — | 185 s (ORT CPU): 54.5 + 110.7 + 19.9 s | — |
| **homr 0.7.0** | ✅ | ⚠️ **models only** (Python part not ported) | models 157 MB fp32 (fp16 variants exist); Pyodide part ≈30 MB (no scipy/sklearn) | native CPU **8.9 s**. In the browser the models alone take **13.3 s**: segnet+encoder on WebGPU 0.9 s, decoder on WASM 12.4 s over 608 steps. Forecast for a full page ≈ 30–45 s | Port of the Python part to Pyodide; AGPL license |
| Audiveris 5.11.0 | not run | ✗ (Java) | MSI 85 MB (JRE bundled) | — | Needs **Java 25**; the installed Java 11 won't do |

## Findings

1. **oemer runs fully in the browser.** oemer's Python code runs in Pyodide unchanged.
   - Both UNets run in onnxruntime-web. The bridge: Python tiles the image, `await js.runModel(...)` hands the tiles to JS (uint8), Python merges the results.
   - The predictions are then passed into oemer's own cache (`<img>.pkl`), and `ete.extract()` takes its normal path.
   - Code: [web/oemer_driver.py](web/oemer_driver.py), [web/main.mjs](web/main.mjs).
2. **ConvTranspose with negative pads confirmed.**
   - onnxruntime 1.31.1 (Python) fails on `1st_model.onnx`: "Attribute pads must not contain negative values". ORT 1.20.1 accepts this model.
   - onnxruntime-web 1.31.1 (WASM) **accepted** the original model: the unet stage passed.
   - Fix: [scripts/patch_onnx.py](scripts/patch_onnx.py). In 4 nodes `pads [0,0,-1,-1]` is replaced with `pads 0` + `output_padding [1,1]`. Checked on ORT 1.20.1: identical output (max abs diff 0.0). We use the patched model everywhere.
3. **Pyodide: all dependencies are available.** numpy 2.4.6, opencv 4.11, scipy 1.18, scikit-learn 1.8.0, pillow.
   - matplotlib is only needed for debug plots, so it was replaced with a stub.
   - The SVC pickle models were made with sklearn **1.2.0**. In 1.8.0 they load with `InconsistentVersionWarning` and work. Future risk: when sklearn is upgraded they will need re-saving.
4. **opencv 5 breaks oemer** (`IndexError` in `bbox.find_lines`, the HoughLinesP output shape changed). We stay on opencv < 5; Pyodide has exactly 4.11.
5. **The output MusicXML is reasonable.**
   - oemer: 2 staves, key of 4 sharps, 28 measures, 347 pitched notes, 13 rests.
   - Browser WebGPU and browser WASM agree on 99.4% of the note sequence. Browser vs native — ≈90%: mostly a different note order in chords and a few durations. The cause wasn't investigated. This is not an accuracy measure.
6. **oemer download size in the browser:**
   - Pyodide core 13.5 MB, packages 33.4 MB (scipy 14, opencv 10.7, sklearn 4.4, numpy 3);
   - oemer + sklearn models 1.3 MB zipped;
   - ORT-web 30 MB;
   - ONNX 109 MB. The weights barely compress (gzip gives 101 MB); fp16 would give ≈55 MB (not checked).
   - After the first visit everything comes from the cache. Cold start from a local server ≈ 7.7 s.
7. **homr (desk check + native run + model benchmark):**
   - Format: 3 ONNX models. segnet (Conv/Resize) and encoder (ViT) work on WebGPU. The decoder is int8 with `com.microsoft` ops (MatMulInteger, MultiHeadAttention); it was run on WASM.
   - Python dependencies: numpy, opencv, pillow, `musicxml` (pure Python). No scipy/sklearn. rapidocr and threads are only needed for title recognition and can be turned off.
   - Portability: high. The biggest job is rewriting the decoder loop (≈150 steps per staff, `io_binding`) as async calls in JS.
   - Other on-device runs: Andromr (Android) runs homr right on the phone, ≈ 30 s/page per its README. The homr.site demo runs on a server (`/api/convert`).
   - Symbols per homr's table: grace notes ✓, triplets ✓, several voices per staff ✓. Ties ✗, glissando ✗, octave shifts ✗. No lyrics or marks like «пр.р.» (r.h.). On the sample: 346 notes, 5 notes in triplets, voices 1/2/5.
   - License: **AGPL-3.0** on code and weights. The training data includes Camera-PrIMuS, which is CC BY-NC in the Hugging Face copy. Acceptable for a non-commercial open-source app, but the decision is yours.
8. **Audiveris 5.11.0:** `theMinJavaVersion = 25`. The installers (MSI 85 MB) carry their own jlink-built JRE. For a Tauri sidecar there are two paths:
   - the user installs the MSI;
   - we bundle JRE 25 + the jars, not Java 11.

## Recommendation

- **The browser path is plausible.** oemer on WebGPU fits the threshold with room to spare: 1.8 min vs 3. Without a GPU (WASM) the threshold isn't met: 5–8 min.
- **Make homr the main candidate, not oemer.**
  - It is ≈20× faster natively (9 s vs 185 s), and in the browser its models run in 13 s.
  - It supports grace notes, triplets and voices — exactly what oemer lacks (O2).
  - Next step: port homr's Python part to Pyodide, estimate 0.5–1 day.
- Keep Tauri + Audiveris as the fallback.

**What to check once the reference markup exists:**
- accuracy ≥ 70% (pitch + onset order) for oemer, homr and Audiveris on our pages. Use only full-resolution camera originals (O13);
- time on our pages (for homr it depends on the number of staves);
- a weak GPU: a laptop or integrated graphics;
- peak memory;
- fp16 models;
- running in a Web Worker and caching the models (Cache Storage/OPFS);
- the AGPL decision for homr.

## How to reproduce

```
uv venv .venv --python 3.13; uv pip install --no-deps oemer==0.1.8
uv pip install onnxruntime "opencv-python-headless==4.11.0.86" scikit-learn==1.8.0 scipy pillow onnx
python -I scripts/patch_onnx.py downloads/oemer-models/1st_model.onnx models/1st_model.patched.onnx
python -I scripts/run_native.py downloads/samples/tabi.jpg out/native      # native oemer
cd web; npm install; node server.mjs &                                    # COOP/COEP, port 8765
node run-playwright.mjs webgpu tabi.jpg 0                                 # or: wasm tabi.jpg 12
node bench-playwright.mjs "homr-bench.html?ep=webgpu&dec=wasm" homr-webgpu
```

`web/vendor/pyodide` = files from `node_modules/pyodide` + the needed wheel files from the Pyodide v314.0.7 CDN. Models live in `web/models/`. Large files don't go into git ([.gitignore](.gitignore)). Raw results: `out/` (JSON, MusicXML, logs).

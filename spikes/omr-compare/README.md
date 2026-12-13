# omr-compare — spike S1 (M0.1 + M0.2)

Three OMR engines run natively on 7 pages of "Pro Supruna" + an accuracy script against the reference. Conclusions are in [REPORT.md](REPORT.md).

| What | Where |
|---|---|
| Page preparation: staves → `inputs/regions.json`, voice whited out → `inputs/masked/pN.png` (interline 21 px) | [scripts/prep_pages.py](scripts/prep_pages.py) |
| Systems as separate images (homr "per system" variant) | [scripts/crop_systems.py](scripts/crop_systems.py), [scripts/merge_systems.py](scripts/merge_systems.py) |
| Running the engines + timing | [scripts/run_homr.py](scripts/run_homr.py), [scripts/run_oemer.py](scripts/run_oemer.py), [scripts/run_audiveris.sh](scripts/run_audiveris.sh) |
| Comparison (M0.1), stdlib only | [compare.py](compare.py) — algorithm described in the docstring; tests [tests/test_compare.py](tests/test_compare.py) |
| Results | `out/<engine>/pN.musicxml`, logs, `timing.json` / `pN.timing.json`, `stats.json` |

The venvs are taken from `../omr-browser` (`.venv` — oemer, `.venv-homr` — homr). Audiveris + its JRE 25 are in `tools/` (not in git).

```
PY=../omr-browser/.venv/Scripts/python.exe
$PY -I scripts/prep_pages.py "<repo>/.claude/new-feature-planning/bandura-visual-prd/inputs/scans/pro-supruna" inputs
$PY -I tests/test_compare.py
$PY -I compare.py score --ref ../../.claude/new-feature-planning/bandura-visual-prd/inputs/reference/pro-supruna-bandura.musicxml --engine out/homr-sys --pages 1-3
```

# omr-compare — спайк S1 (M0.1 + M0.2)

Три OMR-рушії нативно на 7 сторінках «Про Супруна» + скрипт точності проти еталона. Висновки — у [REPORT.md](REPORT.md).

| Що | Де |
|---|---|
| Підготовка сторінок: стани → `inputs/regions.json`, голос забілено → `inputs/masked/pN.png` (interline 21 px) | [scripts/prep_pages.py](scripts/prep_pages.py) |
| Системи окремими картинками (варіант homr «по системах») | [scripts/crop_systems.py](scripts/crop_systems.py), [scripts/merge_systems.py](scripts/merge_systems.py) |
| Запуск рушіїв + час | [scripts/run_homr.py](scripts/run_homr.py), [scripts/run_oemer.py](scripts/run_oemer.py), [scripts/run_audiveris.sh](scripts/run_audiveris.sh) |
| Порівняння (M0.1), лише stdlib | [compare.py](compare.py) — опис алгоритму в docstring; тести [tests/test_compare.py](tests/test_compare.py) |
| Результати | `out/<рушій>/pN.musicxml`, логи, `timing.json` / `pN.timing.json`, `stats.json` |

Venv-и беруться з `../omr-browser` (`.venv` — oemer, `.venv-homr` — homr). Audiveris + його JRE 25 — у `tools/` (не в git).

```
PY=../omr-browser/.venv/Scripts/python.exe
$PY -I scripts/prep_pages.py "<repo>/.claude/new-feature-planning/bandura-visual-prd/inputs/scans/pro-supruna" inputs
$PY -I tests/test_compare.py
$PY -I compare.py score --ref ../../.claude/new-feature-planning/bandura-visual-prd/inputs/reference/pro-supruna-bandura.musicxml --engine out/homr-sys --pages 1-3
```

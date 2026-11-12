# engines/audiveris

OMR-рушій для «Відкрити скан…» (M1.5). Бінарники сюди кладуться вручну й **не в git** (`runtime/` у `.gitignore`: ≈ 165 МБ разом із JRE).

Очікувана структура:

```
engines/audiveris/runtime/
  Audiveris.exe, app/, runtime/   <- розпакований Audiveris 5.11.0 (зі своїм JRE)
  tessdata/eng.traineddata, ukr.traineddata
```

Як отримати:
- Audiveris 5.11.0: MSI з GitHub releases (Audiveris/audiveris), розпакувати без встановлення:
  `msiexec /a Audiveris-5.11.0-windows-x86_64.msi /qn TARGETDIR=<тека>`; вміст `<тека>\Audiveris` -> `runtime/`.
- tessdata: `eng` і `ukr` з github.com/tesseract-ocr/tessdata -> `runtime/tessdata/`.

Де шукає застосунок (electron/recognition/audiveris.ts): `BANDURA_AUDIVERIS_HOME` -> `<resources>/engines/audiveris` (пакування, M5) -> цей `runtime/`.
Конфіг і мови OCR Audiveris отримує у власному APPDATA (`<userData>/engines/audiveris/`), tessdata копіюється туди при першому запуску.

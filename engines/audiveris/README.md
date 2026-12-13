# engines/audiveris

OMR engine for «Відкрити скан…» (Open scan…) (M1.5). Binaries are put here manually and **not in git** (`runtime/` is in `.gitignore`: ≈ 165 MB together with the JRE).

Expected structure:

```
engines/audiveris/runtime/
  Audiveris.exe, app/, runtime/   <- unpacked Audiveris 5.11.0 (with its own JRE)
  tessdata/eng.traineddata, ukr.traineddata
```

How to get it:
- Audiveris 5.11.0: MSI from GitHub releases (Audiveris/audiveris), unpack without installing:
  `msiexec /a Audiveris-5.11.0-windows-x86_64.msi /qn TARGETDIR=<folder>`; contents of `<folder>\Audiveris` -> `runtime/`.
- tessdata: `eng` and `ukr` from github.com/tesseract-ocr/tessdata -> `runtime/tessdata/`.

Where the app looks (electron/recognition/audiveris.ts): `BANDURA_AUDIVERIS_HOME` -> `<resources>/engines/audiveris` (packaging, M5) -> this `runtime/`.
Audiveris gets its config and OCR languages in its own APPDATA (`<userData>/engines/audiveris/`); tessdata is copied there on first launch.

# Спайк M0.0 — OMR у браузері

Дата: 2026-11-09 · Контекст: [architecture.md §1](../../.claude/new-feature-planning/bandura-visual-prd/architecture.md), [critic-objections.md](../../.claude/new-feature-planning/bandura-visual-prd/critic-objections.md) O2, O3, O13.
Питання: чи запускається OMR-рушій у десктоп-браузері і чи вкладається в **≤ 3 хв/стор.**. Точність тут **не** міряли.

**Середовище.** Ryzen 5 7600 (6 ядер / 12 потоків), 32 GB RAM, Radeon RX 7800 XT, Windows 11.
Браузер: Chrome 157 headless через Playwright (`--enable-unsafe-webgpu`). WebGPU-адаптер: AMD RDNA3, тобто дискретна карта.
Версії: onnxruntime 1.31.1 (Python і web), Pyodide 314.0.7 (Python 3.14).
Зразок: `tabi.jpg` із репозиторію oemer. Це фото сторінки 1681×1740, фортепіано на 2 стани, 28 тактів. Кожен варіант запускали **один раз**.

## Підсумкова таблиця

| Рушій | Нативно? | У браузері? | Завантаження (перший візит) | Час/стор. (на чому) | Блокери |
|---|---|---|---|---|---|
| **oemer 0.1.8**, WebGPU | ✅ | ✅ **повний пайплайн** | 189 MB сирих (≈150 MB gzip); з них моделі 109 MB | **108 с** (Chrome, RX 7800 XT): NN 24+47 с, постобробка в Pyodide 28,5 с, старт 7,7 с | Немає. Потрібні патч ONNX і opencv < 5 (див. нижче) |
| oemer, WASM 12 потоків | — | ✅ | те саме | 311 с ❌ | Повільно без GPU |
| oemer, WASM 4 потоки (типово) | — | ✅ | те саме | 494 с ❌ | те саме |
| oemer нативно, CPU | ✅ | — | — | 185 с (ORT CPU): 54,5 + 110,7 + 19,9 с | — |
| **homr 0.7.0** | ✅ | ⚠️ **лише моделі** (Python-частину не портовано) | моделі 157 MB fp32 (є fp16-варіанти); Pyodide-частина ≈30 MB (без scipy/sklearn) | нативно CPU **8,9 с**. У браузері самі моделі **13,3 с**: segnet+encoder на WebGPU 0,9 с, decoder на WASM 12,4 с за 608 кроків. Прогноз для повної сторінки ≈ 30–45 с | Порт Python-частини в Pyodide; ліцензія AGPL |
| Audiveris 5.11.0 | не запускали | ✗ (Java) | MSI 85 MB (JRE вбудовано) | — | Потрібна **Java 25**; встановлена Java 11 не підходить |

## Що з'ясовано

1. **oemer у браузері працює повністю.** Python-код oemer виконується в Pyodide без змін.
   - Обидві UNet запускаються в onnxruntime-web. Міст: Python тайлить зображення, `await js.runModel(...)` віддає тайли у JS (uint8), Python зводить результати.
   - Далі прогнози передаються у власний кеш oemer (`<img>.pkl`), а `ete.extract()` іде штатним шляхом.
   - Код: [web/oemer_driver.py](web/oemer_driver.py), [web/main.mjs](web/main.mjs).
2. **ConvTranspose з від'ємними pads підтверджено.**
   - onnxruntime 1.31.1 (Python) падає на `1st_model.onnx`: «Attribute pads must not contain negative values». ORT 1.20.1 цю модель приймає.
   - onnxruntime-web 1.31.1 (WASM) оригінальну модель **прийняв**: етап unet пройшов.
   - Виправлення: [scripts/patch_onnx.py](scripts/patch_onnx.py). У 4 вузлах `pads [0,0,-1,-1]` замінено на `pads 0` + `output_padding [1,1]`. Перевірено на ORT 1.20.1: вихід ідентичний (max abs diff 0.0). Використовуємо пропатчену модель скрізь.
3. **Pyodide: усі залежності є.** numpy 2.4.6, opencv 4.11, scipy 1.18, scikit-learn 1.8.0, pillow.
   - matplotlib потрібен лише для debug-графіків, тому підмінено заглушкою.
   - Pickle-моделі SVC зроблені в sklearn **1.2.0**. У 1.8.0 вони завантажуються з `InconsistentVersionWarning` і працюють. Ризик на майбутнє: при оновленні sklearn їх треба буде перезберегти.
4. **opencv 5 ламає oemer** (`IndexError` у `bbox.find_lines`, змінилася форма виходу HoughLinesP). Тримаємо opencv < 5; у Pyodide якраз 4.11.
5. **Вихідний MusicXML адекватний.**
   - oemer: 2 стани, ключ на 4 дієзи, 28 тактів, 347 нот із висотою, 13 пауз.
   - Браузер WebGPU і браузер WASM збігаються на 99,4 % послідовності нот. Браузер і нативний запуск — на ≈90 %: переважно інший порядок нот в акорді й кілька тривалостей. Причину не шукали. Це не міра точності.
6. **Розмір завантаження oemer у браузері:**
   - Pyodide-ядро 13,5 MB, пакети 33,4 MB (scipy 14, opencv 10,7, sklearn 4,4, numpy 3);
   - oemer + sklearn-моделі 1,3 MB у zip;
   - ORT-web 30 MB;
   - ONNX 109 MB. Ваги майже не стискаються (gzip дає 101 MB); fp16 дав би ≈55 MB (не перевіряли).
   - Після першого візиту все береться з кешу. Холодний старт із локального сервера ≈ 7,7 с.
7. **homr (desk-check + нативний запуск + бенчмарк моделей):**
   - Формат: 3 ONNX-моделі. segnet (Conv/Resize) і encoder (ViT) на WebGPU працюють. decoder — int8 з `com.microsoft` ops (MatMulInteger, MultiHeadAttention); запускали його на WASM.
   - Python-залежності: numpy, opencv, pillow, `musicxml` (чистий Python). Немає scipy/sklearn. rapidocr і потоки потрібні лише для розпізнавання заголовка, їх можна вимкнути.
   - Портованість: висока. Найбільша робота — переписати цикл decoder (≈150 кроків на стан, `io_binding`) на async-виклики в JS.
   - Інші запуски на пристрої: Andromr (Android) запускає homr прямо на телефоні, за його README ≈ 30 с/стор. Демо homr.site працює на сервері (`/api/convert`).
   - Символи за таблицею homr: форшлаги ✓, тріолі ✓, кілька голосів на стані ✓. Ребра ✗, глісандо ✗, октавні зсуви ✗. Тексту пісні й позначок на кшталт «пр.р.» немає. На зразку: 346 нот, 5 нот у тріолях, голоси 1/2/5.
   - Ліцензія: **AGPL-3.0** на код і ваги. Серед тренувальних даних є Camera-PrIMuS, у копії на Hugging Face він CC BY-NC. Для некомерційного open-source застосунку прийнятно, але це рішення за тобою.
8. **Audiveris 5.11.0:** `theMinJavaVersion = 25`. Інсталятори (MSI 85 MB) несуть власний JRE, зібраний jlink. Для Tauri-sidecar є два шляхи:
   - користувач ставить MSI;
   - ми кладемо в бандл JRE 25 + jar-и, а не Java 11.

## Рекомендація

- **Браузерний шлях правдоподібний.** oemer на WebGPU вкладається в поріг із запасом: 1,8 хв проти 3. Без GPU (WASM) поріг не взято: 5–8 хв.
- **Основним кандидатом зробити homr, а не oemer.**
  - Він ≈20× швидший нативно (9 с проти 185 с), а в браузері його моделі відпрацьовують за 13 с.
  - Він підтримує форшлаги, тріолі та голоси, а саме цього бракує oemer (O2).
  - Наступний крок: порт Python-частини homr у Pyodide, оцінка 0,5–1 день.
- Tauri + Audiveris залишаємо запасним варіантом.

**Що перевірити, коли буде еталонна розмітка:**
- точність ≥ 70 % (висота + порядок старту) для oemer, homr і Audiveris на наших сторінках. Брати лише оригінали з камери в повній роздільності (O13);
- час на наших сторінках (у homr він залежить від кількості станів);
- слабкий GPU: ноутбук або інтегрована графіка;
- пікова пам'ять;
- fp16-моделі;
- запуск у Web Worker і кешування моделей (Cache Storage/OPFS);
- рішення щодо AGPL для homr.

## Як відтворити

```
uv venv .venv --python 3.13; uv pip install --no-deps oemer==0.1.8
uv pip install onnxruntime "opencv-python-headless==4.11.0.86" scikit-learn==1.8.0 scipy pillow onnx
python -I scripts/patch_onnx.py downloads/oemer-models/1st_model.onnx models/1st_model.patched.onnx
python -I scripts/run_native.py downloads/samples/tabi.jpg out/native      # нативний oemer
cd web; npm install; node server.mjs &                                    # COOP/COEP, порт 8765
node run-playwright.mjs webgpu tabi.jpg 0                                 # або: wasm tabi.jpg 12
node bench-playwright.mjs "homr-bench.html?ep=webgpu&dec=wasm" homr-webgpu
```

`web/vendor/pyodide` = файли з `node_modules/pyodide` + потрібні wheel-файли з CDN Pyodide v314.0.7. Моделі лежать у `web/models/`. Великі файли в git не потрапляють ([.gitignore](.gitignore)). Сирі результати: `out/` (JSON, MusicXML, логи).

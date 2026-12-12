# Архітектура — Bandura Visual (v0.8)

Статус: **approved** (v0.3 — десктоп на Electron, Q1) · v0.4 — запис гри → ноти (F15): рішення Q13 approved, деталі реалізації **proposed** до S3 · 2026-11-09 · v0.5 — доріжка голосу (F16, Q14): **proposed** · 2026-11-12 · v0.6 — редагування на piano-roll (M3a, D16/D18): **proposed** · 2026-11-12 · v0.7 — зв'язок зі сканом і ремонт ритму (M3b, D19/D20): **proposed** · 2026-11-12 · v0.8 — запис → ноти (MR.3, D11/D21): **proposed** · 2026-11-22 · Основа: [prd.md](prd.md) (approved) · Враховано: [critic-objections.md](critic-objections.md) через [objections-plan.md](objections-plan.md)

## 1. Перевірка PRD на здійсненність

| Частина MVP | Чим робимо | Здійсненність |
|---|---|---|
| Бандура, piano-roll, плеєр, синтез | SVG + Web Audio (AudioWorklet, Karplus-Strong) | ✅ |
| MusicXML / MIDI | власний парсер MusicXML (DOMParser), `@tonejs/midi` | ✅ |
| Збереження | IndexedDB (Dexie) + Supabase Free + версії + нічний дамп | ✅ |
| **OMR** | нативно в окремому процесі: homr (Python, ≈9 с/стор.), Audiveris (Java 25, власний JRE), oemer (Python) | ✅ усі три запускаються ([спайк M0.0](../../../spikes/omr-browser/REPORT.md)); невідома лише точність на наших нотах → **S1 на еталоні** |
| Запис моєї гри (MVP, F15) | мікрофон у renderer (getUserMedia + AudioWorklet → WAV); розпізнавання — шаблони 21 струни з калібрування + NNLS (S3, D11), TS у Web Worker | ✅ MR.3: «Акорди» 81,5% strict, ≈ 1,4 с/хв |
| Аудіо (v1) | Demucs + Basic Pitch нативно (Python) | ✅ складники існують, якість — S2 |
| Пакування | Electron + electron-builder; Python-середовище і JRE поруч із застосунком, моделі довантажуються | ✅, розмір — див. PRD §8 |

**Gate S1:** ≤ 3 хв на сторінку і ≥ 70% нот з правильною висотою та порядком старту в системі (порівняння з еталоном). Обираємо найточніший рушій, що проходить поріг. Ліцензія AGPL (homr, Audiveris) прийнятна — застосунок особистий (D6).

## 2. Модулі

Процеси Electron:

- **renderer** — Angular (`src/app/`) + ядро на чистому TypeScript (`src/core/`). Web Audio і підсвітка працюють тут.
- **main** (`electron/`) — вікно, файли, запуск рушіїв розпізнавання як дочірніх процесів. Renderer говорить із main лише через вузький API у preload (`contextIsolation`, без Node у renderer).
- **рушії** (`engines/`) — Python (homr / oemer, згодом Demucs + Basic Pitch) і Java (Audiveris). Вхід — файли сторінок, вихід — MusicXML + проєкт Audiveris `.omr` (межі голівок, D19).

Кожен модуль — глибокий: мала поверхня, багато поведінки всередині.

| Модуль | Питання | Публічна поверхня |
|---|---|---|
| `core/instrument/` | Які струни є і яка струна грає цю ноту / частоту? | `Instrument`, `mapPitch(midi)`, `mapFrequency(hz)` |
| `core/score/` | Що таке композиція і звідки вона береться? | `Score`, `importMusicXml`, `importMidi`, `exportMusicXml`, `exportMidi`; правки — `core/score/edit`: `applyEdit(score, edit, instrument) → Score` (і ремонт ритму OMR: `shift-rest`, `align`, M3b) |
| `core/timeline/` | Коли і яку струну защипнути? | `buildTimeline(score, instrument) → Timeline` (струни бандури + `melody` — ноти голосу без струн); назад для редактора — `snapSeconds` (секунда → точка сітки системи) |
| `core/playback/` | Як звучить і як іде час? | `Transport` (play/pause/seek/tempo/loop, `now()`); синтез і планування — в AudioWorklet; F16: голос сопілкою, `setVoiceEnabled(on)`; F15: доріжка запису поруч із синтезом (`setReference(audio)`, мікс запис / синтез / разом) |
| `core/recognition/` | Як отримати ноти зі скану / аудіо? | `scoreFromScan(pages: {musicXml, omrSheet, image}[]) → Score` з `Note.scanBox` (note-boxes/; сам Audiveris — у main, preload `recognizeScan`); `core/recognition/recording`: `calibrateStrings(pcm, rate, instrument)` → калібрування (Гц + спектр кожної струни), `transcribeRecording(pcm, rate, calibration) → Score` (F15, метод B S3, D11/D21); `transcribeAudio` — v1 |
| `core/recording/` | Як записати гру? | `startRecording(device) → {level, stop(): Recording}`; Recording = PCM + sampleRate → WAV у локальну теку (через preload) |
| `electron/` | Як застосунок живе на комп'ютері? | main-процес: вікно, preload-API (`recognizeScan`, діалоги файлів), запуск рушіїв, прогрес |
| `engines/` | Який рушій розпізнає і як його запустити? | Audiveris CLI: сторінка → MusicXML + `.omr` (main дістає `sheet#1.xml`); вибір рушія — за S1 / M0.3 |
| `core/library/` | Де лежать композиції і як вони не губляться? | `openLibrary() → Library`: list / get / create / save / snapshot / history / restoreVersion / rename / кошик / purge / pages; калібрування струн (`saveCalibration` / `latestCalibration`, MR.3); локально на Dexie (M2b-L), синхронізація (M2b) — всередині поверх тих самих полів |
| `app/` (Angular) | Що бачить користувач? | `BanduraView`, `PianoRoll` (перегляд і редагування), `ScanViewer`, екрани імпорту |

Залежності йдуть в один бік: `recognition → score → timeline → playback → app`. `instrument` використовують `timeline` і `app`. Ядро не знає про Electron — `recognition` отримує API через інтерфейс, тож ядро й далі тестується без оболонки.

## 3. Модель даних

```mermaid
classDiagram
  class Instrument {
    id
    name
    strings: StringDef[]  // N, з пресета
    mapPitch(midi) StringDef?
    mapFrequency(hz) StringDef?
  }
  class StringDef {
    id
    order
    group: bunty|pidbasky|prystrunky
    name: "ре"
    writtenMidi: 62  // D4
    hz: 244
    geometry: Line
  }
  class Score {
    id
    title
    tempoBpm  // для OMR вводить користувач
    timeSigs?: TimeSig[]  // необов'язково
    systems: System[]
    parts: Part[]
    source: musicxml|midi|omr|recording|audio
    rev  // серверна версія
  }
  class System {
    index
    page
    start: Fraction
    end: Fraction
  }
  class Part {
    id
    role: voice|bandura
  }
  class Note {
    id
    partId
    staff: treble|bass
    voice
    pitchMidi
    spelling  // D, B♭ — для експорту
    start: Fraction  // у чвертях
    duration: Fraction
    grace?: group, index
    tuplet?: ratio
    hand?: L|R
    stringOverride?
    scanBox?: page, bbox
  }
  class Timeline {
    events: StringEvent[]
    melody: MelodyEvent[]  // F16, голос
    missing: Note[]
    systemTimes: sec[]
    duration
  }
  class StringEvent {
    stringId
    noteId
    tOn: sec  // при 100% темпу
    tOff: sec
    hand?: L|R
    grace: bool
  }
  class MelodyEvent {
    noteId
    pitchMidi
    tOn: sec
    tOff: sec
  }
  Instrument "1" *-- "N" StringDef
  Score "1" *-- "*" System
  Score "1" *-- "*" Part
  Score "1" *-- "*" Note
  Timeline "1" *-- "*" StringEvent
  Timeline "1" *-- "*" MelodyEvent
  Timeline ..> Score : будується з
  Timeline ..> Instrument : будується з
```

Правила:

- **Час у Score — музичний** (дроби від чверті). Секунди — лише в Timeline. Зміна темпу 25–150% не перебудовує Timeline.
- **Такти необов'язкові** (O1). Структурна одиниця — **система** (рядок нот). Луп — виділений діапазон на piano-roll або система. Метроном — долі ♩.
- **Системи — точки синхронізації** (O7): стани в системі вирівнюються до однакової довжини, похибка не тягнеться далі.
- **Нота → струна** за MIDI-номером записаної ноти (O15); `stringOverride` перекриває. Немає струни → `missing`.
- **Рука — властивість ноти** (O5). Імпорт: ноти під дужкою «[» з позначкою отримують її руку; текстові позначки з MusicXML (`<words>пр.р.</words>`) — до наступної позначки на стані. Немає даних → без кольору руки. Експорт — як `<words>`.
- **Ліги** зливаються при імпорті в одну ноту (O9). **Повтори й вольти** розгортаються при імпорті — Score лінійний (O15).
- **Форшлаги** (O10): k-й із n у групі звучить за (n−k)·Δ до основної ноти, Δ = min(60 мс, проміжок до попередньої / n); основна — на долі.
- **Правки (M3a, D16/D18):** чисті функції Score → Score; час — дроби на сітці системи (від її початку); зсув — у межах своєї системи; подовження ноти за край системи подовжує систему й зсуває наступні (система = найдовший стан); нова струна → її записана висота, `stringOverride` знімається; undo — стек цілих Score у app. *(proposed)*
- **Рамки нот (M3b, D19):** `scanBox` = сторінка + межі голівки в пікселях збереженого PNG. Звідки: голівки й межі — з `.omr` Audiveris; яка голівка чия — стан (система → партія → стан), позиція на стані (висота + ключ) і x із MusicXML (default-x). Ліга — рамка першої голівки. *(proposed)*
- **Ремонт ритму OMR (M3b, D20):** «Зсунути далі» — стан від ноти на крок сітки, попередня нота забирає різницю; «Вирівняти з іншим станом» — голівки одна над одною → той самий старт, між ними тривалості зберігаються. Обидва — правки `applyEdit` у межах системи (росте за D18). Після імпорту скану вирівнюються всі системи (правка з undo). *(proposed)*
- **Дублікати:** `buildTimeline` зливає однакові (струна, tOn) і обрізає tOff попередньої події на тій самій струні (O9).
- **Голос** (`role: voice`, F16) іде в `Timeline.melody`: без струн, без `missing`, ті самі секунди й системи. Звучить сопілкою (синтез у тому ж AudioWorklet) у строї бандури (D14: записана нота → найближча струна + решта півтонів); вимикається без перебудови Timeline. Скан: верхній стан системи з трьох — голос, два нижні — бандура. *(proposed)*
- **Запис гри (F15) — у вільному часі** (Q13b): `source: recording`, темп 60 (1 чверть = 1 с), старти — секунди з точністю до мс, без тактів, одна система на весь запис; нота — до наступного щипка струни, ≤ 2 с. Темп 25–150% і луп працюють; метроном вимикається при завантаженні. Калібрування (Гц + спектри, версіоване) — окремо від пресета, у бібліотеці; посилання на аудіофайл — у рядку композиції (D21). *(proposed)*
- **Доріжка запису** звучить лише на темпі 100%; на іншому темпі — тільки синтез (без зсуву висоти). *(proposed)*

## 4. Послідовності

### 4.1 Програвання і синхронізація

```mermaid
sequenceDiagram
  actor U as Користувач
  participant T as Transport
  participant W as AudioWorklet (планувальник + синтез)
  participant V as Підсвітка (rAF, поза Angular)
  U->>T: play(tempo 70%, loop = виділення)
  T->>W: події Timeline + темп + точка старту (postMessage)
  W->>W: щипки з точністю до семпла
  loop кожен кадр
    V->>T: now() = currentTime − outputLatency − калібрування
    V->>V: SVG: «зараз» / «наступна» (пряма зміна атрибутів)
  end
  U->>T: seek / pause / зміна темпу → нове повідомлення в W
```

Єдиний годинник — `AudioContext.currentTime`. Повзунок калібрування затримки (Bluetooth-навушники 150–250 мс). Критерій M1: перевірка slow-mo зйомкою екрана й звуку, розбіжність < 30 мс на дротовому виході.

### 4.2 Скан нот → композиція

```mermaid
sequenceDiagram
  actor U as Користувач
  participant UI as Імпорт сканів
  participant R as Рушій OMR (дочірній процес через main)
  participant P as core/score
  participant E as PianoRoll-редактор + ScanViewer
  participant L as Library
  U->>UI: фото сторінок у повній роздільності
  UI->>U: обрізка 4 кутами, порядок сторінок
  UI->>U: попередження, якщо між лініями < ~15 px
  UI->>U: мініатюри систем — підтвердити ролі станів (пара під дужкою = бандура)
  UI->>R: сторінки (зменшені до ≈ 8,5 Мпікс; голос не маскується, D13)
  R-->>UI: MusicXML + аркуш .omr (межі голівок) + PNG на сторінку
  UI->>P: злиття по системах → Score, темп від користувача
  P->>P: рамки нот (scanBox) → вирівнювання станів у системі за x голівок (D20, правка з undo)
  UI->>E: Score + скани
  U->>E: правка (клік по ноті ↔ підсвітка на скані), руки, форшлаги
  opt складний ритм
    E->>U: експорт MusicXML → MuseScore → імпорт назад
  end
  E->>L: save(score)
```

Рушій OMR (homr / Audiveris / oemer) визначає S1; інтерфейс `recognizeScan` однаковий.

### 4.4 Запис гри → ноти (F15)

```mermaid
sequenceDiagram
  actor U as Користувач
  participant RC as core/recording (renderer)
  participant M as main (Electron)
  participant TR as Web Worker: core/recognition/recording
  participant L as Library
  participant T as Transport
  U->>RC: «Записати» (вибір мікрофона, рівень)
  RC->>RC: getUserMedia → AudioWorklet → PCM
  U->>RC: «Стоп»
  RC->>M: WAV → локальна тека (preload)
  opt один раз: «Калібрування» (струни 1 → 21)
    RC->>TR: PCM → calibrateStrings
    TR-->>RC: Гц + спектри (перевірки) → L: saveCalibration
  end
  U->>RC: «Розпізнати» / «Відкрити запис…» (main: діалог → байти + шлях)
  RC->>TR: PCM + активне калібрування
  TR-->>RC: Score (вільний час, source: recording)
  RC->>L: create(score, {recording: файл})
  RC->>T: load(Timeline) (MR.4: + setReference(запис))
  U->>T: play: синтез / запис / разом, підсвітка струн
```

Запис лишається локально (Q11d); у хмару — лише ноти, коли буде M2.

### 4.3 Збереження, синхронізація, бекапи

Спершу локально (D15, M2b-L): IndexedDB у renderer — `compositions` (doc = `scoreToJson`, schemaVersion 1; `rev` — локальний лічильник змін; `deletedAt` — кошик; `contentHash`), `versions` (лише додавання: при створенні, `save` — не частіше ніж раз на 5 хв, «Зберегти версію», перед правками, перед відновленням), `scanPages` (PNG, які бачив Audiveris). Хмара нижче — M2a/M2b поверх цих полів.

```mermaid
sequenceDiagram
  participant A as Застосунок
  participant I as IndexedDB
  participant Q as Outbox
  participant SB as Supabase
  participant GH as GitHub Actions
  A->>I: save(score)
  A->>Q: зміна (base_rev)
  Q->>SB: rpc save_score(id, base_rev, doc)
  alt base_rev = rev
    SB->>SB: update compositions, rev = nextval, insert score_versions
    SB-->>Q: новий rev
  else конфлікт
    SB-->>Q: conflict + серверна версія
    Q->>I: зберегти обидві (копія «конфлікт»)
  end
  A->>SB: pull: rev > lastRev (разом з deleted_at)
  GH->>SB: щоночі pg_dump через session pooler → приватний артефакт
```

- `compositions(id, title, doc jsonb, rev, updated_at = now(), deleted_at)`, `score_versions(id, composition_id, rev, doc, created_at)` — лише додавання рядків; RLS «лише власник».
- Відновлення: будь-яка версія з `score_versions` в UI; повне — з дампу. Тест відновлення — критерій приймання M2.

## 5. Технології

TypeScript · Angular (standalone, signals, zoneless) · Electron + electron-builder · Web Audio + AudioWorklet · Dexie (IndexedDB у renderer) · Supabase (Postgres, Auth, RLS, RPC) · GitHub Actions · рушії OMR як дочірні процеси (Python / Java, за S1) · модульні тести ядра — тест-раннер Angular CLI за замовчуванням.

## 6. Етапи

Див. [final-plan.md](final-plan.md).

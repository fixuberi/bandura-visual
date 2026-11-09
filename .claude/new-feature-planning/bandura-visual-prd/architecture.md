# Архітектура — Bandura Visual (v0.2)

Статус: **approved** · 2026-11-09 · Основа: [prd.md](prd.md) (approved) · Враховано: [critic-objections.md](critic-objections.md) через [objections-plan.md](objections-plan.md)

## 1. Перевірка PRD на здійсненність

| Частина MVP | Чим робимо | Здійсненність |
|---|---|---|
| Бандура, piano-roll, плеєр, синтез | SVG + Web Audio (AudioWorklet, Karplus-Strong) | ✅ |
| MusicXML / MIDI | власний парсер MusicXML (DOMParser), `@tonejs/midi` | ✅ |
| Збереження | IndexedDB (Dexie) + Supabase Free + версії + нічний дамп | ✅ |
| **OMR у браузері** | кандидати: oemer, homr (у Pyodide + onnxruntime-web), еталон якості — Audiveris | ⚠️ готового рішення немає; oemer не знає форшлагів, тріолей і тексту; ваги ≈110 MB; на GPU 3–5 хв/стор → **спайк S1 з порогом go/no-go** |
| Аудіо (v1) | Basic Pitch TS; HTDemucs через onnxruntime-web / WebGPU | ✅ складники існують, швидкість — S2 |

**Gate S1:** ≤ 3 хв на сторінку на десктоп-браузері і ≥ 70% нот з правильною висотою та порядком старту в системі (порівняння з еталоном). Якщо поріг не взято → десктоп-оболонка Tauri + Audiveris як sidecar; ядро не змінюється.

## 2. Модулі

Ядро — чистий TypeScript без фреймворку (`src/core/`), Angular — лише шар відображення (`src/app/`). Кожен модуль — глибокий: мала поверхня, багато поведінки всередині.

| Модуль | Питання | Публічна поверхня |
|---|---|---|
| `core/instrument/` | Які струни є і яка струна грає цю ноту / частоту? | `Instrument`, `mapPitch(midi)`, `mapFrequency(hz)` |
| `core/score/` | Що таке композиція і звідки вона береться? | `Score`, `importMusicXml`, `importMidi`, `exportMusicXml`, `exportMidi` |
| `core/timeline/` | Коли і яку струну защипнути? | `buildTimeline(score, instrument) → Timeline` |
| `core/playback/` | Як звучить і як іде час? | `Transport` (play/pause/seek/tempo/loop, `now()`); синтез і планування — в AudioWorklet |
| `core/recognition/` | Як отримати ноти зі скану / аудіо? | `recognizeScan(pages) → {musicXml, noteBoxes}[]` (Web Worker); `transcribeAudio` — v1 |
| `core/library/` | Де лежать композиції і як вони не губляться? | `Library` (list/get/save/delete/history/restore); синхронізація всередині |
| `app/` (Angular) | Що бачить користувач? | `BanduraView`, `PianoRoll` (перегляд і редагування), `ScanViewer`, екрани імпорту |

Залежності йдуть в один бік: `recognition → score → timeline → playback → app`. `instrument` використовують `timeline` і `app`.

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
    source: musicxml|midi|omr|audio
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
  Instrument "1" *-- "N" StringDef
  Score "1" *-- "*" System
  Score "1" *-- "*" Part
  Score "1" *-- "*" Note
  Timeline "1" *-- "*" StringEvent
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
- **Дублікати:** `buildTimeline` зливає однакові (струна, tOn) і обрізає tOff попередньої події на тій самій струні (O9).
- **Голос** (`role: voice`) у Timeline не потрапляє.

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
  participant R as OMR Worker
  participant P as core/score
  participant E as PianoRoll-редактор + ScanViewer
  participant L as Library
  U->>UI: фото сторінок у повній роздільності
  UI->>U: обрізка 4 кутами, порядок сторінок
  UI->>U: попередження, якщо між лініями < ~15 px
  UI->>U: мініатюри систем — підтвердити ролі станів (пара під дужкою = бандура)
  UI->>R: сторінки з замаскованим станом голосу
  R-->>UI: MusicXML + noteBoxes (нота → page, bbox) на сторінку
  UI->>P: злиття по системах → Score, темп від користувача
  P->>P: вирівнювання станів у системі (x-координати голівок)
  UI->>E: Score + скани
  U->>E: правка (клік по ноті ↔ підсвітка на скані), руки, форшлаги
  opt складний ритм
    E->>U: експорт MusicXML → MuseScore → імпорт назад
  end
  E->>L: save(score)
```

Двигун OMR (oemer / homr / Audiveris-у-Tauri) визначає S1; інтерфейс `recognizeScan` однаковий.

### 4.3 Збереження, синхронізація, бекапи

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

TypeScript · Angular (standalone, signals, `@angular/service-worker` для PWA) · Web Audio + AudioWorklet · Dexie · Supabase (Postgres, Auth, RLS, RPC) · GitHub Actions · OMR у Web Worker (за S1) · модульні тести ядра — тест-раннер Angular CLI за замовчуванням.

## 6. Етапи

Див. [final-plan.md](final-plan.md).

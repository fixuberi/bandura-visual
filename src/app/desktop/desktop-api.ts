/**
 * Shape of the API the Electron preload exposes as `window.banduraDesktop`.
 * Renderer code imports only this file (types, no Electron). Undefined in a plain browser.
 * electron/preload.ts imports this type, so the two cannot drift.
 */
export interface RecognizeProgress {
  /** 1-based сторінка і їх кількість. */
  readonly page: number;
  readonly total: number;
  readonly fileName: string;
  readonly phase: 'prepare' | 'recognize';
}

export type RecognizeError =
  | { readonly kind: 'engine-missing' }
  | { readonly kind: 'busy' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'page-failed'; readonly page: number; readonly fileName: string; readonly message: string; readonly log: string };

/** Сторінка, як її побачив Audiveris (після зменшення до ≈ 8,5 Мпікс); координати нот (M3b) - у пікселях цього PNG. */
export interface ScanPageImage {
  readonly png: Uint8Array;
  readonly width: number;
  readonly height: number;
  /** Підготовлений розмір / оригінальний (1 = не зменшено). */
  readonly scale: number;
}

export interface RecognizedPage {
  readonly fileName: string;
  readonly musicXml: readonly string[];
  /** Аркуш проєкту Audiveris (sheet#1.xml з .omr): межі голівок -> рамки нот (M3b). null - проєкту немає. */
  readonly omrSheet: string | null;
  /** null - формат, який main не декодує (tif/bmp іде в Audiveris як є). */
  readonly image: ScanPageImage | null;
}

export type RecognizeResult =
  | { readonly ok: true; readonly pages: readonly RecognizedPage[] }
  | { readonly ok: false; readonly error: RecognizeError };

/** An audio file the user picked in main's dialog (F15): bytes + where it is (MR.4 plays it from there). */
export interface AudioFile {
  readonly fileName: string;
  readonly path: string;
  readonly bytes: Uint8Array;
}

export interface BanduraDesktopApi {
  readonly isDesktop: true;
  readonly versions: { readonly electron: string; readonly chrome: string; readonly node: string };
  /** Writes <Documents>/Bandura Visual/Записи/<fileName>.wav (name sanitized, never overwrites: adds " (2)"…). */
  saveRecording(fileName: string, wav: ArrayBuffer): Promise<{ path: string }>;
  /** Opens that folder in the system file manager. */
  showRecordingsFolder(): Promise<void>;
  /** Reveals one audio file (absolute path of an existing wav/flac/mp3/ogg/m4a) in the system file manager. false = refused or missing. */
  showRecordingFile(path: string): Promise<boolean>;
  /**
   * Dialog «open an audio file» (WAV, FLAC, MP3, OGG, M4A; starts in the recordings folder) → its bytes and path.
   * null = closed. `purpose` only changes the dialog title.
   */
  openAudioFile(purpose: 'calibration' | 'recording'): Promise<AudioFile | null>;
  /**
   * Скан -> MusicXML: main сам показує діалог вибору сторінок і запускає Audiveris (шляхів рендерер не знає).
   * null = користувач закрив діалог. Прогрес — через onRecognizeProgress.
   */
  recognizeScan(): Promise<RecognizeResult | null>;
  /** Зупиняє розпізнавання, що триває (поточний виклик recognizeScan поверне помилку 'cancelled'). */
  cancelRecognize(): Promise<void>;
  /** Повертає функцію відписки. */
  onRecognizeProgress(listener: (p: RecognizeProgress) => void): () => void;
}

declare global {
  interface Window {
    banduraDesktop?: BanduraDesktopApi;
  }
}

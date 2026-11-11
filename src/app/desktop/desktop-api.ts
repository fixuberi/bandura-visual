/**
 * Shape of the API the Electron preload exposes as `window.banduraDesktop`.
 * Renderer code imports only this file (types, no Electron). Undefined in a plain browser.
 * electron/preload.ts imports this type, so the two cannot drift.
 */
export interface BanduraDesktopApi {
  readonly isDesktop: true;
  readonly versions: { readonly electron: string; readonly chrome: string; readonly node: string };
  /** Writes <Documents>/Bandura Visual/Записи/<fileName>.wav (name sanitized, never overwrites: adds " (2)"…). */
  saveRecording(fileName: string, wav: ArrayBuffer): Promise<{ path: string }>;
  /** Opens that folder in the system file manager. */
  showRecordingsFolder(): Promise<void>;
}

declare global {
  interface Window {
    banduraDesktop?: BanduraDesktopApi;
  }
}

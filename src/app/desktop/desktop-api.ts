/**
 * Shape of the API the Electron preload exposes as `window.banduraDesktop`.
 * Renderer code imports only this file (types, no Electron). Undefined in a plain browser.
 * electron/preload.ts imports this type, so the two cannot drift.
 */
export interface BanduraDesktopApi {
  readonly isDesktop: true;
  readonly versions: { readonly electron: string; readonly chrome: string; readonly node: string };
}

declare global {
  interface Window {
    banduraDesktop?: BanduraDesktopApi;
  }
}

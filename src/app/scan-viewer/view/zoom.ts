/**
 * Zoom and scrolling of the scan panel (pure). Zoom 1 = pages fit the panel width; pages are drawn one under another
 * at `scale = panelWidth × zoom / pageWidth` screen px per page px.
 */

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 6;
const STEP = 1.25;

export function zoomIn(z: number): number {
  return Math.min(ZOOM_MAX, round(z * STEP));
}

export function zoomOut(z: number): number {
  return Math.max(ZOOM_MIN, round(z / STEP));
}

/** Ctrl + wheel: `deltaY` < 0 zooms in. */
export function zoomByWheel(z: number, deltaY: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, round(z * Math.exp(-deltaY * 0.0015))));
}

const round = (z: number) => Math.round(z * 1000) / 1000;

export interface Viewport {
  /** Scroll position and size of the scrolling panel, screen px. */
  top: number;
  left: number;
  width: number;
  height: number;
}

/** A box on the panel's content, screen px (page offset already added). */
export interface ScreenBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where to scroll so the box is comfortably visible: centred, if it is outside the inner `margin` of the viewport;
 * null if it already is (no jumping while the user reads).
 */
export function revealScroll(box: ScreenBox, view: Viewport, margin = 24): { top: number; left: number } | null {
  const inside =
    box.y >= view.top + margin &&
    box.y + box.h <= view.top + view.height - margin &&
    box.x >= view.left + margin &&
    box.x + box.w <= view.left + view.width - margin;
  if (inside) return null;
  return {
    top: Math.max(0, Math.round(box.y + box.h / 2 - view.height / 2)),
    left: Math.max(0, Math.round(box.x + box.w / 2 - view.width / 2)),
  };
}

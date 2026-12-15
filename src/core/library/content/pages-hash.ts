/**
 * L1 "same scan" = the same page images in the same order. SHA-256 (hex) over the joined per-page SHA-256 hex
 * (fixed width, so no separator is needed). null for no pages: a scan without pages never matches another.
 * T2: the bytes are the stored, prepared PNGs; another Electron may encode them differently → no match, a new scan.
 */
export async function pagesHash(pages: readonly (ArrayBuffer | Uint8Array)[]): Promise<string | null> {
  if (!pages.length) return null;
  const each = await Promise.all(pages.map((p) => sha256(ArrayBuffer.isView(p) ? new Uint8Array(p.buffer, p.byteOffset, p.byteLength) : new Uint8Array(p))));
  return sha256(new TextEncoder().encode(each.join('')));
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

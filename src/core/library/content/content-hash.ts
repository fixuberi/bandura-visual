import { scoreToJson, type Score } from '../../score';

/**
 * SHA-256 (hex) of what the music IS: the canonical JSON of the Score without `id`, `title` and `rev`.
 * Two imports of the same file hash equal (note ids are deterministic, the score id is not); a rename does not change it.
 */
export async function contentHash(score: Score): Promise<string> {
  const { id: _id, title: _title, rev: _rev, ...content } = scoreToJson(score);
  const bytes = new TextEncoder().encode(JSON.stringify(content));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

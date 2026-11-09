/**
 * Chord shapes for «моя бандура», as string numbers (StringDef.order) from bass to treble — the user's list.
 * The demo (public/demo/chords.musicxml) plays exactly these strings.
 */
export interface ChordShape {
  name: string;
  strings: readonly number[];
}

export const CHORDS: readonly ChordShape[] = [
  { name: 'ре мінор', strings: [1, 4, 6, 9, 11] },
  { name: 'соль мінор', strings: [2, 5, 7, 10, 12] },
  { name: 'ля мінор', strings: [3, 6, 8, 11, 13] },
  { name: 'ре мінор, від 4-го баса', strings: [4, 7, 9, 11, 14] },
];

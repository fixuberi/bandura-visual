import { importMidi, importMusicXml, type Score } from '../../core/score';

/** Opened file → Score, chosen by extension. Messages are for the user (Ukrainian). */
export function readScoreFile(name: string, bytes: ArrayBuffer): Score {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'mid' || ext === 'midi') return importMidi(bytes);
  if (ext === 'musicxml' || ext === 'xml') return importMusicXml(new TextDecoder().decode(bytes));
  if (ext === 'mxl') throw new Error('стиснений MusicXML (.mxl) поки не підтримується — збережіть файл як .musicxml');
  throw new Error('невідомий формат — потрібен .musicxml, .xml або .mid');
}

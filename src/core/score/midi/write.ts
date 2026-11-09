import { Midi } from '@tonejs/midi';
import { Fraction } from '../model/fraction';
import type { Note, Score } from '../model/score';

/**
 * Score → Standard MIDI file bytes. One track per part.
 * Grace notes (no duration in the Score) become 32nds right before their main note: k-th of n at (n−k)·32nd.
 */
export function writeMidi(score: Score): Uint8Array {
  const midi = new Midi();
  const ppq = midi.header.ppq;
  midi.header.name = toMidiText(score.title);
  midi.header.setTempo(score.tempoBpm);
  for (const ts of score.timeSigs ?? []) {
    midi.header.timeSignatures.push({
      ticks: Math.round(Fraction.toNumber(ts.start) * ppq),
      timeSignature: [ts.beats, ts.beatType],
    });
  }
  midi.header.update();

  const ticks = (f: Fraction) => Math.round(Fraction.toNumber(f) * ppq);
  const graceTicks = ppq / 8;
  const groupSize = new Map<string, number>();
  for (const n of score.notes) {
    if (n.grace) groupSize.set(n.grace.group, Math.max(groupSize.get(n.grace.group) ?? 0, n.grace.index + 1));
  }

  for (const part of score.parts) {
    const track = midi.addTrack();
    track.name = toMidiText(part.name ?? part.id);
    for (const n of score.notes.filter((x: Note) => x.partId === part.id)) {
      if (n.grace) {
        const size = groupSize.get(n.grace.group)!;
        const at = Math.max(0, ticks(n.start) - (size - n.grace.index) * graceTicks);
        track.addNote({ midi: n.pitchMidi, ticks: at, durationTicks: graceTicks, velocity: 0.8 });
      } else {
        track.addNote({
          midi: n.pitchMidi,
          ticks: ticks(n.start),
          durationTicks: Math.max(1, ticks(Fraction.add(n.start, n.duration)) - ticks(n.start)),
          velocity: 0.8,
        });
      }
    }
  }
  return midi.toArray();
}

/** MIDI text events are bytes; store UTF-8 so Cyrillic names survive (readMidi decodes). */
export function toMidiText(s: string): string {
  return String.fromCharCode(...new TextEncoder().encode(s));
}

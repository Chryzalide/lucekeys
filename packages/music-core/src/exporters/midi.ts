import { Midi } from '@tonejs/midi';
import type { SongDocument } from '@lucekeys/shared-protocol';

/**
 * Exporte un `SongDocument` canonique au format Standard MIDI File (SMF Type 1) propre :
 * - Piste 0 : Main Droite (Canal 0) + Tempo / Signatures
 * - Piste 1 : Main Gauche (Canal 1) + Pédale sustain CC64
 */
export function exportSongToMidiBytes(song: SongDocument): Uint8Array {
  const midi = new Midi();
  midi.name = song.metadata.title;

  const sourcePpq = song.metadata.ppq > 0 ? song.metadata.ppq : 480;
  const targetPpq = midi.header.ppq > 0 ? midi.header.ppq : 480;
  const scale = targetPpq / sourcePpq;

  for (const t of song.timing.tempos) {
    midi.header.tempos.push({
      ticks: Math.round(t.tick * scale),
      bpm: t.bpm,
    });
  }
  for (const ts of song.timing.timeSignatures) {
    midi.header.timeSignatures.push({
      ticks: Math.round(ts.tick * scale),
      timeSignature: [ts.numerator, ts.denominator],
    });
  }
  midi.header.update();

  const rightTrack = midi.addTrack();
  rightTrack.name = 'Main Droite';
  rightTrack.channel = 0;

  const leftTrack = midi.addTrack();
  leftTrack.name = 'Main Gauche';
  leftTrack.channel = 1;

  for (const note of song.notes) {
    const track = note.hand === 'L' ? leftTrack : rightTrack;
    track.addNote({
      midi: note.midi,
      ticks: Math.max(0, Math.round(note.startTick * scale)),
      durationTicks: Math.max(1, Math.round(note.durationTick * scale)),
      velocity: Math.max(0.01, Math.min(1, note.velocity / 127)),
    });
  }

  for (const cc of song.sustainEvents) {
    rightTrack.addCC({
      number: 64,
      value: Math.max(0, Math.min(1, cc.value / 127)),
      ticks: Math.max(0, Math.round(cc.tick * scale)),
    });
  }

  return midi.toArray();
}

export function exportSongToJsonString(song: SongDocument): string {
  return JSON.stringify(song, null, 2);
}

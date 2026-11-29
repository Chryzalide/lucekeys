import { Midi } from '@tonejs/midi';
import {
  SongDocumentSchema,
  type Hand,
  type SongDocument,
  type SongNote,
  type SustainEvent,
  type TempoEvent,
  type TimeSignatureEvent,
} from '@lucekeys/shared-protocol';
import { splitHands } from '../hand-split.js';
import {
  buildTickToMsConverter,
  computeMeasures,
  computeMidiRange,
} from '../utils/music-theory.js';

const CANONICAL_PPQ = 480;

function stripExtension(fileName: string): string {
  return fileName.replace(/\.(midi?|kar)$/i, '') || 'Morceau MIDI';
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `song-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Importe un fichier MIDI (.mid, .midi, .kar) Type 0 ou Type 1 en `SongDocument` canonique.
 */
export function parseMidiBytes(bytes: Uint8Array, fileName: string): SongDocument {
  const midi = new Midi(bytes);
  const sourcePpq = midi.header.ppq > 0 ? midi.header.ppq : CANONICAL_PPQ;
  const tickScale = CANONICAL_PPQ / sourcePpq;

  const tempos: TempoEvent[] = midi.header.tempos.map((t) => ({
    tick: Math.max(0, Math.round(t.ticks * tickScale)),
    timeMs: Math.max(0, (t.time ?? 0) * 1000),
    bpm: t.bpm > 0 ? Math.round(t.bpm * 100) / 100 : 120,
  }));
  if (tempos.length === 0) {
    tempos.push({ tick: 0, timeMs: 0, bpm: 120 });
  }
  const tickToMs = buildTickToMsConverter(tempos, CANONICAL_PPQ);
  for (const t of tempos) {
    t.timeMs = tickToMs(t.tick);
  }

  const timeSignatures: TimeSignatureEvent[] = midi.header.timeSignatures.map((ts) => {
    const tick = Math.max(0, Math.round(ts.ticks * tickScale));
    return {
      tick,
      timeMs: tickToMs(tick),
      numerator: ts.timeSignature[0] ?? 4,
      denominator: ts.timeSignature[1] ?? 4,
    };
  });
  if (timeSignatures.length === 0) {
    timeSignatures.push({ tick: 0, timeMs: 0, numerator: 4, denominator: 4 });
  }

  const nonPercussionTracks = midi.tracks.filter(
    (track) => track.notes.length > 0 && track.channel !== 9 && !track.instrument?.percussion,
  );

  // Détecte s'il y a exactement 2 pistes mélodiques distinctes (ex: piste haute = MD, piste basse = MG)
  const trackAvgPitch = nonPercussionTracks.map((track) => {
    const sum = track.notes.reduce((acc, n) => acc + n.midi, 0);
    return sum / Math.max(1, track.notes.length);
  });

  let twoTrackHands: [Hand, Hand] | null = null;
  if (nonPercussionTracks.length === 2) {
    twoTrackHands = trackAvgPitch[0]! >= trackAvgPitch[1]! ? ['R', 'L'] : ['L', 'R'];
  }

  const rawNotes: Array<Omit<SongNote, 'id' | 'hand'> & { explicitHand?: Hand }> = [];
  const sustainEvents: SustainEvent[] = [];

  nonPercussionTracks.forEach((track, trackIdx) => {
    const explicitHand = twoTrackHands ? twoTrackHands[trackIdx] : undefined;

    for (const n of track.notes) {
      const startTick = Math.max(0, Math.round(n.ticks * tickScale));
      const durationTick = Math.max(1, Math.round(n.durationTicks * tickScale));
      const startMs = tickToMs(startTick);
      const endMs = tickToMs(startTick + durationTick);
      const durationMs = Math.max(20, endMs - startMs);
      const velocity = Math.max(1, Math.min(127, Math.round((n.velocity ?? 0.75) * 127)));

      rawNotes.push({
        midi: Math.max(0, Math.min(127, n.midi)),
        startMs,
        durationMs,
        startTick,
        durationTick,
        velocity,
        explicitHand,
      });
    }

    const cc64 = track.controlChanges[64];
    if (Array.isArray(cc64)) {
      for (const ev of cc64) {
        const tick = Math.max(0, Math.round(ev.ticks * tickScale));
        sustainEvents.push({
          tick,
          timeMs: tickToMs(tick),
          value: Math.max(0, Math.min(127, Math.round((ev.value ?? 0) * 127))),
        });
      }
    }
  });

  rawNotes.sort((a, b) => a.startMs - b.startMs || a.midi - b.midi);

  let assignedNotes: SongNote[];
  if (twoTrackHands) {
    assignedNotes = rawNotes.map((n, id) => {
      const { explicitHand, ...rest } = n;
      return { ...rest, id, hand: explicitHand ?? 'R' };
    });
  } else {
    const split = splitHands(rawNotes);
    assignedNotes = split.map((n, id) => {
      const { explicitHand: _ignored, ...rest } = n;
      return { ...rest, id, hand: n.hand };
    });
  }

  const durationMs = assignedNotes.reduce(
    (max, n) => Math.max(max, n.startMs + n.durationMs),
    0,
  );
  const measures = computeMeasures(durationMs, tempos, timeSignatures, CANONICAL_PPQ);
  const isKar = /\.kar$/i.test(fileName);

  const doc: SongDocument = {
    schemaVersion: 1,
    id: generateId(),
    metadata: {
      title: midi.name?.trim() || stripExtension(fileName),
      sourceFormat: isKar ? 'kar' : 'midi',
      originalFileName: fileName,
      importedAtIso: new Date().toISOString(),
      durationMs,
      ppq: CANONICAL_PPQ,
      midiRange: computeMidiRange(assignedNotes),
    },
    timing: {
      tempos,
      timeSignatures,
      measures,
    },
    notes: assignedNotes,
    sustainEvents: sustainEvents.sort((a, b) => a.tick - b.tick),
  };

  return SongDocumentSchema.parse(doc);
}

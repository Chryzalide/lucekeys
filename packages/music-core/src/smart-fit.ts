import type { HardwareProfile, SongDocument, SongNote } from '@lucekeys/shared-protocol';

export type SmartFitMode = 'auto' | 'transpose' | 'fold' | 'strict';
export type SmartFitAppliedStrategy = 'native' | 'global-transpose' | 'octave-fold' | 'strict-clip';

export interface AdaptedNote extends SongNote {
  originalMidi: number;
  adapted: boolean;
  /** True si la note repliée tombe sur la même touche au même instant (±30 ms) qu'une autre note. */
  absorbed: boolean;
  outOfRange: boolean;
}

export interface SmartFitReport {
  strategy: SmartFitAppliedStrategy;
  globalShiftSemitones: number;
  totalNotes: number;
  outOfRangeSourceCount: number;
  adaptedCount: number;
  absorbedCount: number;
  unplayableCount: number;
  targetMinMidi: number;
  targetMaxMidi: number;
}

export interface AdaptedSongView {
  sourceSong: SongDocument;
  profileId: string;
  notes: AdaptedNote[];
  report: SmartFitReport;
}

const COLLISION_WINDOW_MS = 30;

function foldMidiIntoRange(midi: number, minMidi: number, maxMidi: number): number {
  let target = midi;
  while (target < minMidi) {
    target += 12;
  }
  while (target > maxMidi) {
    target -= 12;
  }
  return Math.max(minMidi, Math.min(maxMidi, target));
}

function findGlobalOctaveShift(
  songMin: number,
  songMax: number,
  targetMin: number,
  targetMax: number,
): number | null {
  if (songMax - songMin > targetMax - targetMin) {
    return null;
  }
  const candidates = [0, 12, -12, 24, -24, 36, -36];
  for (const shift of candidates) {
    if (songMin + shift >= targetMin && songMax + shift <= targetMax) {
      return shift;
    }
  }
  return null;
}

/**
 * Adapte de manière strictement NON-DESTRUCTIVE un `SongDocument` à la plage physique d'un profil
 * (ex. Startone MK-300 61 touches [36..96] vs Yamaha Arius 88 touches [21..108]).
 */
export function applySmartFit(
  song: SongDocument,
  profile: HardwareProfile,
  mode: SmartFitMode = 'auto',
): AdaptedSongView {
  const { midiMin: targetMin, midiMax: targetMax } = profile;
  const sourceNotes = song.notes;

  if (sourceNotes.length === 0) {
    return {
      sourceSong: song,
      profileId: profile.id,
      notes: [],
      report: {
        strategy: 'native',
        globalShiftSemitones: 0,
        totalNotes: 0,
        outOfRangeSourceCount: 0,
        adaptedCount: 0,
        absorbedCount: 0,
        unplayableCount: 0,
        targetMinMidi: targetMin,
        targetMaxMidi: targetMax,
      },
    };
  }

  let songMin = 127;
  let songMax = 0;
  let outOfRangeSourceCount = 0;

  for (const note of sourceNotes) {
    if (note.midi < songMin) songMin = note.midi;
    if (note.midi > songMax) songMax = note.midi;
    if (note.midi < targetMin || note.midi > targetMax) {
      outOfRangeSourceCount++;
    }
  }

  if (outOfRangeSourceCount === 0) {
    return {
      sourceSong: song,
      profileId: profile.id,
      notes: sourceNotes.map((note) => ({
        ...note,
        originalMidi: note.midi,
        adapted: false,
        absorbed: false,
        outOfRange: false,
      })),
      report: {
        strategy: 'native',
        globalShiftSemitones: 0,
        totalNotes: sourceNotes.length,
        outOfRangeSourceCount: 0,
        adaptedCount: 0,
        absorbedCount: 0,
        unplayableCount: 0,
        targetMinMidi: targetMin,
        targetMaxMidi: targetMax,
      },
    };
  }

  if (mode === 'strict') {
    let unplayableCount = 0;
    const notes: AdaptedNote[] = sourceNotes.map((note) => {
      const out = note.midi < targetMin || note.midi > targetMax;
      if (out) unplayableCount++;
      return {
        ...note,
        originalMidi: note.midi,
        adapted: false,
        absorbed: false,
        outOfRange: out,
      };
    });
    return {
      sourceSong: song,
      profileId: profile.id,
      notes,
      report: {
        strategy: 'strict-clip',
        globalShiftSemitones: 0,
        totalNotes: sourceNotes.length,
        outOfRangeSourceCount,
        adaptedCount: 0,
        absorbedCount: 0,
        unplayableCount,
        targetMinMidi: targetMin,
        targetMaxMidi: targetMax,
      },
    };
  }

  if (mode === 'auto' || mode === 'transpose') {
    const shift = findGlobalOctaveShift(songMin, songMax, targetMin, targetMax);
    if (shift !== null && shift !== 0) {
      const notes: AdaptedNote[] = sourceNotes.map((note) => ({
        ...note,
        midi: note.midi + shift,
        originalMidi: note.midi,
        adapted: true,
        absorbed: false,
        outOfRange: false,
      }));
      return {
        sourceSong: song,
        profileId: profile.id,
        notes,
        report: {
          strategy: 'global-transpose',
          globalShiftSemitones: shift,
          totalNotes: sourceNotes.length,
          outOfRangeSourceCount,
          adaptedCount: sourceNotes.length,
          absorbedCount: 0,
          unplayableCount: 0,
          targetMinMidi: targetMin,
          targetMaxMidi: targetMax,
        },
      };
    }
  }

  // Cas 3 : Repli intelligent à l'octave (Smart Octave Fold) avec anti-collision
  const sorted = [...sourceNotes].sort((a, b) => a.startMs - b.startMs || a.midi - b.midi);
  const adaptedMap = new Map<number, AdaptedNote>();
  const recentTargets = new Map<number, number>(); // midi -> lastStartMs
  let adaptedCount = 0;
  let absorbedCount = 0;

  // D'abord enregistrer les notes déjà natives dans la plage pour qu'elles aient la priorité
  for (const note of sorted) {
    if (note.midi >= targetMin && note.midi <= targetMax) {
      recentTargets.set(note.midi, note.startMs);
      adaptedMap.set(note.id, {
        ...note,
        originalMidi: note.midi,
        adapted: false,
        absorbed: false,
        outOfRange: false,
      });
    }
  }

  // Ensuite replier les notes hors plage et détecter les collisions simultanées
  for (const note of sorted) {
    if (note.midi >= targetMin && note.midi <= targetMax) {
      continue;
    }
    const foldedMidi = foldMidiIntoRange(note.midi, targetMin, targetMax);
    const prevStart = recentTargets.get(foldedMidi);
    const collides = prevStart !== undefined && Math.abs(note.startMs - prevStart) <= COLLISION_WINDOW_MS;

    adaptedCount++;
    if (collides) {
      absorbedCount++;
    } else {
      recentTargets.set(foldedMidi, note.startMs);
    }

    adaptedMap.set(note.id, {
      ...note,
      midi: foldedMidi,
      originalMidi: note.midi,
      adapted: true,
      absorbed: collides,
      outOfRange: false,
    });
  }

  const notes = sourceNotes.map((n) => adaptedMap.get(n.id)!);

  return {
    sourceSong: song,
    profileId: profile.id,
    notes,
    report: {
      strategy: 'octave-fold',
      globalShiftSemitones: 0,
      totalNotes: sourceNotes.length,
      outOfRangeSourceCount,
      adaptedCount,
      absorbedCount,
      unplayableCount: 0,
      targetMinMidi: targetMin,
      targetMaxMidi: targetMax,
    },
  };
}

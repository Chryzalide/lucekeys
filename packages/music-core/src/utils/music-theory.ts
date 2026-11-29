import type {
  MeasureBoundary,
  SongNote,
  TempoEvent,
  TimeSignatureEvent,
} from '@lucekeys/shared-protocol';

const BLACK_KEY_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

const EN_NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const FR_NOTE_NAMES = ['Do', 'Do#', 'Ré', 'Ré#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'] as const;

export function isBlackKey(midi: number): boolean {
  const pc = ((midi % 12) + 12) % 12;
  return BLACK_KEY_PITCH_CLASSES.has(pc);
}

export function midiToEnglishName(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  const pc = ((midi % 12) + 12) % 12;
  return `${EN_NOTE_NAMES[pc]!}${octave}`;
}

export function midiToFrenchName(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  const pc = ((midi % 12) + 12) % 12;
  return `${FR_NOTE_NAMES[pc]!}${octave}`;
}

export function computeMidiRange(notes: readonly Pick<SongNote, 'midi'>[]): { min: number; max: number } {
  if (notes.length === 0) {
    return { min: 60, max: 60 };
  }
  let min = 127;
  let max = 0;
  for (const n of notes) {
    if (n.midi < min) min = n.midi;
    if (n.midi > max) max = n.midi;
  }
  return { min, max };
}

/**
 * Calcule une table de conversion tick -> ms à partir de la liste des changements de tempo.
 */
export function buildTickToMsConverter(
  tempos: readonly TempoEvent[],
  ppq: number,
): (tick: number) => number {
  const sorted = [...tempos].sort((a, b) => a.tick - b.tick);
  if (sorted.length === 0) {
    sorted.push({ tick: 0, timeMs: 0, bpm: 120 });
  }

  // Assure la cohérence cumulative des timeMs de chaque changement de tempo
  const normalized: TempoEvent[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i]!;
    if (i === 0) {
      normalized.push({ tick: cur.tick, timeMs: cur.tick === 0 ? 0 : cur.timeMs, bpm: cur.bpm });
    } else {
      const prev = normalized[i - 1]!;
      const deltaTicks = Math.max(0, cur.tick - prev.tick);
      const msPerTick = 60000 / (prev.bpm * ppq);
      normalized.push({
        tick: cur.tick,
        timeMs: prev.timeMs + deltaTicks * msPerTick,
        bpm: cur.bpm,
      });
    }
  }

  return (tick: number): number => {
    let seg = normalized[0]!;
    for (let i = 1; i < normalized.length; i++) {
      if (normalized[i]!.tick <= tick) {
        seg = normalized[i]!;
      } else {
        break;
      }
    }
    const deltaTicks = Math.max(0, tick - seg.tick);
    return seg.timeMs + deltaTicks * (60000 / (seg.bpm * ppq));
  };
}

/**
 * Génère les limites de mesures pour caler la boucle A-B et les repères visuels sur la cascade.
 */
export function computeMeasures(
  durationMs: number,
  tempos: readonly TempoEvent[],
  timeSignatures: readonly TimeSignatureEvent[],
  ppq: number,
): MeasureBoundary[] {
  const tickToMs = buildTickToMsConverter(tempos, ppq);
  const sigs = [...timeSignatures].sort((a, b) => a.tick - b.tick);
  if (sigs.length === 0) {
    sigs.push({ tick: 0, timeMs: 0, numerator: 4, denominator: 4 });
  }

  const measures: MeasureBoundary[] = [];
  let currentTick = 0;
  let sigIdx = 0;
  let index = 1;
  const maxSafeMs = Math.max(durationMs, 1000);

  while (index <= 2000) {
    while (sigIdx + 1 < sigs.length && sigs[sigIdx + 1]!.tick <= currentTick) {
      sigIdx++;
    }
    const sig = sigs[sigIdx]!;
    const measureTicks = Math.max(1, Math.round(ppq * sig.numerator * (4 / sig.denominator)));
    const startMs = tickToMs(currentTick);
    const endTick = currentTick + measureTicks;
    const endMs = tickToMs(endTick);

    measures.push({
      index,
      startTick: currentTick,
      startMs,
      endMs,
    });

    currentTick = endTick;
    index++;
    if (endMs >= maxSafeMs) {
      break;
    }
  }

  return measures;
}

import {
  SongDocumentSchema,
  type Hand,
  type SongDocument,
  type SongNote,
} from '@lucekeys/shared-protocol';
import { computeMeasures, computeMidiRange } from './utils/music-theory.js';

const PPQ = 480;

interface SimpleStep {
  midi: number;
  beatStart: number;
  beatDur: number;
  hand: Hand;
  velocity?: number;
}

function buildDemoSong(params: {
  id: string;
  title: string;
  composer: string;
  bpm: number;
  numerator: number;
  denominator: number;
  steps: readonly SimpleStep[];
}): SongDocument {
  const msPerBeat = 60000 / params.bpm;
  const tempos = [{ tick: 0, timeMs: 0, bpm: params.bpm }];
  const timeSignatures = [
    { tick: 0, timeMs: 0, numerator: params.numerator, denominator: params.denominator },
  ];

  const notes: SongNote[] = params.steps
    .slice()
    .sort((a, b) => a.beatStart - b.beatStart || a.midi - b.midi)
    .map((s, idx) => ({
      id: idx,
      midi: s.midi,
      startMs: Math.round(s.beatStart * msPerBeat),
      durationMs: Math.max(40, Math.round(s.beatDur * msPerBeat)),
      startTick: Math.round(s.beatStart * PPQ),
      durationTick: Math.max(1, Math.round(s.beatDur * PPQ)),
      velocity: s.velocity ?? 84,
      hand: s.hand,
    }));

  const durationMs = notes.reduce((m, n) => Math.max(m, n.startMs + n.durationMs), 0);

  return SongDocumentSchema.parse({
    schemaVersion: 1,
    id: params.id,
    metadata: {
      title: params.title,
      composer: params.composer,
      sourceFormat: 'demo',
      originalFileName: `${params.id}.lucekeys.json`,
      importedAtIso: '2026-11-22T00:00:00.000Z',
      durationMs,
      ppq: PPQ,
      midiRange: computeMidiRange(notes),
    },
    timing: {
      tempos,
      timeSignatures,
      measures: computeMeasures(durationMs, tempos, timeSignatures, PPQ),
    },
    notes,
    sustainEvents: [],
  });
}

// 1. Exercice : Gamme de Do majeur + accords (mains séparées / 2 mains)
const scaleNotes: SimpleStep[] = [];
const cMajorUp = [60, 62, 64, 65, 67, 69, 71, 72];
cMajorUp.forEach((m, i) => {
  scaleNotes.push({ midi: m, beatStart: i, beatDur: 0.9, hand: 'R' });
  scaleNotes.push({ midi: m - 12, beatStart: i, beatDur: 0.9, hand: 'L' });
});
[71, 69, 67, 65, 64, 62, 60].forEach((m, i) => {
  const b = 8 + i;
  scaleNotes.push({ midi: m, beatStart: b, beatDur: 0.9, hand: 'R' });
  scaleNotes.push({ midi: m - 12, beatStart: b, beatDur: 0.9, hand: 'L' });
});
// Accord final Do majeur
[60, 64, 67, 72].forEach((m) =>
  scaleNotes.push({ midi: m, beatStart: 15, beatDur: 2, hand: 'R', velocity: 92 }),
);
[48, 55].forEach((m) =>
  scaleNotes.push({ midi: m, beatStart: 15, beatDur: 2, hand: 'L', velocity: 82 }),
);

// 2. Au Clair de la Lune (Traditionnel — idéal Mode Zen débutant)
const auClairSteps: SimpleStep[] = [
  // Mesures 1-4
  { midi: 60, beatStart: 0, beatDur: 0.9, hand: 'R' },
  { midi: 60, beatStart: 1, beatDur: 0.9, hand: 'R' },
  { midi: 60, beatStart: 2, beatDur: 0.9, hand: 'R' },
  { midi: 62, beatStart: 3, beatDur: 0.9, hand: 'R' },
  { midi: 64, beatStart: 4, beatDur: 1.8, hand: 'R' },
  { midi: 62, beatStart: 6, beatDur: 1.8, hand: 'R' },
  { midi: 60, beatStart: 8, beatDur: 0.9, hand: 'R' },
  { midi: 64, beatStart: 9, beatDur: 0.9, hand: 'R' },
  { midi: 62, beatStart: 10, beatDur: 0.9, hand: 'R' },
  { midi: 62, beatStart: 11, beatDur: 0.9, hand: 'R' },
  { midi: 60, beatStart: 12, beatDur: 3.5, hand: 'R' },
  // Accompagnement main gauche simple (Do / Sol)
  { midi: 48, beatStart: 0, beatDur: 3.8, hand: 'L', velocity: 70 },
  { midi: 55, beatStart: 0, beatDur: 3.8, hand: 'L', velocity: 65 },
  { midi: 48, beatStart: 4, beatDur: 1.8, hand: 'L', velocity: 70 },
  { midi: 55, beatStart: 6, beatDur: 1.8, hand: 'L', velocity: 68 },
  { midi: 48, beatStart: 8, beatDur: 1.8, hand: 'L', velocity: 70 },
  { midi: 55, beatStart: 10, beatDur: 1.8, hand: 'L', velocity: 68 },
  { midi: 48, beatStart: 12, beatDur: 3.5, hand: 'L', velocity: 74 },
];

// 3. Menuet en Sol Majeur (BWV Anh. 114 - Petzold/Bach, 8 premières mesures)
const menuetSteps: SimpleStep[] = [
  // M1: D5 | G4 A4 B4 C5 | G3-B4
  { midi: 74, beatStart: 0, beatDur: 0.9, hand: 'R' },
  { midi: 67, beatStart: 1, beatDur: 0.45, hand: 'R' },
  { midi: 69, beatStart: 1.5, beatDur: 0.45, hand: 'R' },
  { midi: 71, beatStart: 2, beatDur: 0.45, hand: 'R' },
  { midi: 72, beatStart: 2.5, beatDur: 0.45, hand: 'R' },
  { midi: 55, beatStart: 0, beatDur: 1.9, hand: 'L', velocity: 72 },
  { midi: 59, beatStart: 0, beatDur: 1.9, hand: 'L', velocity: 68 },
  { midi: 57, beatStart: 2, beatDur: 0.9, hand: 'L', velocity: 70 },
  // M2: D5 G4 G4 | B3
  { midi: 74, beatStart: 3, beatDur: 0.9, hand: 'R' },
  { midi: 67, beatStart: 4, beatDur: 0.9, hand: 'R' },
  { midi: 67, beatStart: 5, beatDur: 0.9, hand: 'R' },
  { midi: 59, beatStart: 3, beatDur: 2.8, hand: 'L', velocity: 72 },
  // M3: E5 | C5 D5 E5 F#5
  { midi: 76, beatStart: 6, beatDur: 0.9, hand: 'R' },
  { midi: 72, beatStart: 7, beatDur: 0.45, hand: 'R' },
  { midi: 74, beatStart: 7.5, beatDur: 0.45, hand: 'R' },
  { midi: 76, beatStart: 8, beatDur: 0.45, hand: 'R' },
  { midi: 78, beatStart: 8.5, beatDur: 0.45, hand: 'R' },
  { midi: 60, beatStart: 6, beatDur: 2.8, hand: 'L', velocity: 72 },
  // M4: G5 G4 G4 | B4
  { midi: 79, beatStart: 9, beatDur: 0.9, hand: 'R' },
  { midi: 67, beatStart: 10, beatDur: 0.9, hand: 'R' },
  { midi: 67, beatStart: 11, beatDur: 0.9, hand: 'R' },
  { midi: 59, beatStart: 9, beatDur: 2.8, hand: 'L', velocity: 72 },
  // M5: C5 | D5 C5 B4 A4
  { midi: 72, beatStart: 12, beatDur: 0.9, hand: 'R' },
  { midi: 74, beatStart: 13, beatDur: 0.45, hand: 'R' },
  { midi: 72, beatStart: 13.5, beatDur: 0.45, hand: 'R' },
  { midi: 71, beatStart: 14, beatDur: 0.45, hand: 'R' },
  { midi: 69, beatStart: 14.5, beatDur: 0.45, hand: 'R' },
  { midi: 57, beatStart: 12, beatDur: 2.8, hand: 'L', velocity: 72 },
  // M6: B4 | C5 B4 A4 G4
  { midi: 71, beatStart: 15, beatDur: 0.9, hand: 'R' },
  { midi: 72, beatStart: 16, beatDur: 0.45, hand: 'R' },
  { midi: 71, beatStart: 16.5, beatDur: 0.45, hand: 'R' },
  { midi: 69, beatStart: 17, beatDur: 0.45, hand: 'R' },
  { midi: 67, beatStart: 17.5, beatDur: 0.45, hand: 'R' },
  { midi: 55, beatStart: 15, beatDur: 2.8, hand: 'L', velocity: 72 },
  // M7: F#4 | G4 A4 B4 G4
  { midi: 66, beatStart: 18, beatDur: 0.9, hand: 'R' },
  { midi: 67, beatStart: 19, beatDur: 0.45, hand: 'R' },
  { midi: 69, beatStart: 19.5, beatDur: 0.45, hand: 'R' },
  { midi: 71, beatStart: 20, beatDur: 0.45, hand: 'R' },
  { midi: 67, beatStart: 20.5, beatDur: 0.45, hand: 'R' },
  { midi: 50, beatStart: 18, beatDur: 2.8, hand: 'L', velocity: 72 },
  // M8: A4 (blanche pointée)
  { midi: 69, beatStart: 21, beatDur: 2.8, hand: 'R' },
  { midi: 50, beatStart: 21, beatDur: 0.9, hand: 'L', velocity: 74 },
  { midi: 54, beatStart: 22, beatDur: 0.9, hand: 'L', velocity: 70 },
  { midi: 45, beatStart: 23, beatDur: 0.9, hand: 'L', velocity: 70 },
];

// 4. Prélude en Do Majeur (BWV 846 - arpèges emblématiques 4 mesures)
const preludeSteps: SimpleStep[] = [];
const preludeBars: Array<{ l: [number, number]; r: [number, number, number] }> = [
  { l: [60, 64], r: [67, 72, 76] }, // C maj
  { l: [60, 62], r: [69, 74, 77] }, // Dm7/C
  { l: [59, 62], r: [67, 74, 77] }, // G7/B
  { l: [60, 64], r: [67, 72, 76] }, // C maj
];
preludeBars.forEach((bar, barIdx) => {
  const baseBeat = barIdx * 4;
  for (let rep = 0; rep < 2; rep++) {
    const repOffset = baseBeat + rep * 2;
    preludeSteps.push({ midi: bar.l[0], beatStart: repOffset, beatDur: 1.9, hand: 'L', velocity: 72 });
    preludeSteps.push({ midi: bar.l[1], beatStart: repOffset + 0.25, beatDur: 1.65, hand: 'L', velocity: 74 });
    preludeSteps.push({ midi: bar.r[0], beatStart: repOffset + 0.5, beatDur: 0.25, hand: 'R', velocity: 78 });
    preludeSteps.push({ midi: bar.r[1], beatStart: repOffset + 0.75, beatDur: 0.25, hand: 'R', velocity: 80 });
    preludeSteps.push({ midi: bar.r[2], beatStart: repOffset + 1.0, beatDur: 0.25, hand: 'R', velocity: 84 });
    preludeSteps.push({ midi: bar.r[0], beatStart: repOffset + 1.25, beatDur: 0.25, hand: 'R', velocity: 76 });
    preludeSteps.push({ midi: bar.r[1], beatStart: repOffset + 1.5, beatDur: 0.25, hand: 'R', velocity: 78 });
    preludeSteps.push({ midi: bar.r[2], beatStart: repOffset + 1.75, beatDur: 0.25, hand: 'R', velocity: 82 });
  }
});

// 5. Étude Grand Clavier (A1=33 à E7=100 -> démontre Smart Fit sur Startone 61 vs 1:1 sur Yamaha 88)
const smartFitDemoSteps: SimpleStep[] = [
  { midi: 33, beatStart: 0, beatDur: 1.8, hand: 'L', velocity: 86 }, // A1 (hors Startone < 36)
  { midi: 45, beatStart: 0, beatDur: 1.8, hand: 'L', velocity: 78 },
  { midi: 64, beatStart: 0, beatDur: 0.9, hand: 'R' },
  { midi: 69, beatStart: 1, beatDur: 0.9, hand: 'R' },
  { midi: 76, beatStart: 2, beatDur: 0.9, hand: 'R' },
  { midi: 88, beatStart: 3, beatDur: 0.9, hand: 'R' },
  { midi: 100, beatStart: 4, beatDur: 1.8, hand: 'R', velocity: 92 }, // E7 (hors Startone > 96)
  { midi: 96, beatStart: 6, beatDur: 0.9, hand: 'R' },
  { midi: 84, beatStart: 7, beatDur: 0.9, hand: 'R' },
  { midi: 36, beatStart: 4, beatDur: 1.8, hand: 'L' },
  { midi: 48, beatStart: 6, beatDur: 1.8, hand: 'L' },
  // Accord final large
  { midi: 33, beatStart: 8, beatDur: 3.0, hand: 'L', velocity: 85 },
  { midi: 45, beatStart: 8, beatDur: 3.0, hand: 'L', velocity: 80 },
  { midi: 69, beatStart: 8, beatDur: 3.0, hand: 'R', velocity: 84 },
  { midi: 93, beatStart: 8, beatDur: 3.0, hand: 'R', velocity: 88 },
];

export const DEMO_SONGS: readonly SongDocument[] = [
  buildDemoSong({
    id: 'demo-au-clair-de-la-lune',
    title: 'Au Clair de la Lune',
    composer: 'Traditionnel français (Débutant)',
    bpm: 92,
    numerator: 4,
    denominator: 4,
    steps: auClairSteps,
  }),
  buildDemoSong({
    id: 'demo-scale-c-major',
    title: 'Gamme de Do Majeur (2 mains)',
    composer: 'Exercice fondamental',
    bpm: 88,
    numerator: 4,
    denominator: 4,
    steps: scaleNotes,
  }),
  buildDemoSong({
    id: 'demo-menuet-sol',
    title: 'Menuet en Sol Majeur (BWV Anh. 114)',
    composer: 'Christian Petzold / J.-S. Bach',
    bpm: 108,
    numerator: 3,
    denominator: 4,
    steps: menuetSteps,
  }),
  buildDemoSong({
    id: 'demo-prelude-c',
    title: 'Prélude en Do Majeur (BWV 846 — Intro)',
    composer: 'J.-S. Bach',
    bpm: 76,
    numerator: 4,
    denominator: 4,
    steps: preludeSteps,
  }),
  buildDemoSong({
    id: 'demo-smart-fit-88',
    title: 'Étude Grand Clavier (Démo Smart Fit 88t)',
    composer: 'LuceKeys (A1–E7)',
    bpm: 96,
    numerator: 4,
    denominator: 4,
    steps: smartFitDemoSteps,
  }),
];

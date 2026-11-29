import { describe, expect, it } from 'vitest';
import { splitHands } from '../hand-split.js';

describe('séparation automatique Main Droite / Main Gauche', () => {
  it('sépare un accord étendu autour du Do central (C4 = 60) en respectant l empan', () => {
    const notes = [
      { midi: 48, startMs: 0 }, // C3
      { midi: 55, startMs: 0 }, // G3
      { midi: 64, startMs: 0 }, // E4
      { midi: 72, startMs: 0 }, // C5
    ];

    const result = splitHands(notes, 60);
    expect(result.map((n) => n.hand)).toEqual(['L', 'L', 'R', 'R']);
  });

  it('maintient la continuité mélodique dans la zone centrale', () => {
    const notes = [
      { midi: 67, startMs: 0 },
      { midi: 62, startMs: 250 },
      { midi: 60, startMs: 500 }, // Do4 continué par la main droite
    ];

    const result = splitHands(notes, 60);
    expect(result.map((n) => n.hand)).toEqual(['R', 'R', 'R']);
  });
});

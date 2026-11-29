import {
  PRESET_STARTONE_MK300,
  PRESET_YAMAHA_ARIUS,
  type SongDocument,
} from '@lucekeys/shared-protocol';
import { describe, expect, it } from 'vitest';
import { DEMO_SONGS } from '../demo-songs.js';
import { applySmartFit } from '../smart-fit.js';

describe('algorithme Smart Fit 61 / 88 touches', () => {
  it('laisse intactes les notes sur le Yamaha Arius 88 touches', () => {
    const song88 = DEMO_SONGS.find((s) => s.id === 'demo-smart-fit-88')!;
    const view = applySmartFit(song88, PRESET_YAMAHA_ARIUS, 'auto');

    expect(view.report.strategy).toBe('native');
    expect(view.report.outOfRangeSourceCount).toBe(0);
    expect(view.notes.every((n) => !n.adapted && !n.outOfRange)).toBe(true);
  });

  it('applique une transposition globale si tout rentre dans 5 octaves sans écraser la source', () => {
    const base = DEMO_SONGS[0]!;
    const shiftedLowSong: SongDocument = {
      ...base,
      notes: [
        {
          id: 0,
          midi: 31, // G1 (5 demi-tons sous C2=36)
          startMs: 0,
          durationMs: 400,
          startTick: 0,
          durationTick: 480,
          velocity: 80,
          hand: 'L',
        },
        {
          id: 1,
          midi: 67, // G4
          startMs: 0,
          durationMs: 400,
          startTick: 0,
          durationTick: 480,
          velocity: 80,
          hand: 'R',
        },
      ],
    };

    const view = applySmartFit(shiftedLowSong, PRESET_STARTONE_MK300, 'auto');
    expect(view.report.strategy).toBe('global-transpose');
    expect(view.report.globalShiftSemitones).toBe(12);
    expect(view.notes.map((n) => n.midi)).toEqual([43, 79]);
    // Non-destructivité vérifiée sur le SongDocument source
    expect(shiftedLowSong.notes.map((n) => n.midi)).toEqual([31, 67]);
  });

  it('replie à l octave et absorbe les collisions simultanées quand l étendue dépasse 61 touches', () => {
    const base = DEMO_SONGS[0]!;
    const wideSong: SongDocument = {
      ...base,
      notes: [
        {
          id: 0,
          midi: 33, // A1 -> repli vers A2 (45)
          startMs: 0,
          durationMs: 500,
          startTick: 0,
          durationTick: 480,
          velocity: 80,
          hand: 'L',
        },
        {
          id: 1,
          midi: 45, // A2 déjà présente au même instant !
          startMs: 0,
          durationMs: 500,
          startTick: 0,
          durationTick: 480,
          velocity: 80,
          hand: 'L',
        },
        {
          id: 2,
          midi: 100, // E7 -> repli vers E6 (88)
          startMs: 500,
          durationMs: 500,
          startTick: 480,
          durationTick: 480,
          velocity: 80,
          hand: 'R',
        },
      ],
    };

    const view = applySmartFit(wideSong, PRESET_STARTONE_MK300, 'auto');
    expect(view.report.strategy).toBe('octave-fold');
    expect(view.notes[0]!.midi).toBe(45);
    expect(view.notes[0]!.adapted).toBe(true);
    expect(view.notes[0]!.absorbed).toBe(true); // Collision évitée en Wait-for-me
    expect(view.notes[1]!.midi).toBe(45);
    expect(view.notes[1]!.absorbed).toBe(false);
    expect(view.notes[2]!.midi).toBe(88);
    expect(view.notes[2]!.absorbed).toBe(false);
  });
});

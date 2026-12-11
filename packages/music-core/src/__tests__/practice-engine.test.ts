import { PRESET_STARTONE_MK300 } from '@lucekeys/shared-protocol';
import { describe, expect, it } from 'vitest';
import { DEMO_SONGS } from '../demo-songs.js';
import { PracticeEngine } from '../practice-engine.js';
import { applySmartFit } from '../smart-fit.js';

describe('PracticeEngine (Wait-for-me, Play-along, Mains séparées, Boucle A-B)', () => {
  it('bloque en Wait-for-me jusqu à ce que toutes les notes de l accord soient jouées', () => {
    const song = DEMO_SONGS.find((s) => s.id === 'demo-au-clair-de-la-lune')!;
    const view = applySmartFit(song, PRESET_STARTONE_MK300);

    const engine = new PracticeEngine();
    engine.loadSong(view);
    engine.updateConfig({ mode: 'wait-for-me', handFilter: 'both', tempoPct: 100 });
    engine.setPlaying(true);

    // À t=0 il y a C3 (48), G3 (55) [MG] et C4 (60) [MD]
    const s1 = engine.step(50);
    expect(s1.isWaiting).toBe(true);
    expect(s1.currentTimeMs).toBe(0);
    expect(s1.expectedNotes.map((n) => n.midi).sort((a, b) => a - b)).toEqual([48, 55, 60]);

    // Fausse note : incrémente misses mais ne débloque pas
    const wrongRes = engine.handleUserNoteOn(61, 90);
    expect(wrongRes.wrong).toBe(true);
    expect(engine.getStats().misses).toBe(1);

    // Joue 2 notes sur 3 -> reste en attente sur la 3e
    expect(engine.handleUserNoteOn(48, 90).matched).toBe(true);
    expect(engine.handleUserNoteOn(55, 90).matched).toBe(true);
    expect(engine.step(20).isWaiting).toBe(true);

    // Joue la 3e note (60) -> débloque et avance !
    expect(engine.handleUserNoteOn(60, 90).matched).toBe(true);
    const s2 = engine.step(100);
    expect(s2.isWaiting).toBe(false);
    expect(s2.currentTimeMs).toBeGreaterThan(0);
  });

  it('filtre uniquement la Main Droite lorsque handFilter = R', () => {
    const song = DEMO_SONGS.find((s) => s.id === 'demo-au-clair-de-la-lune')!;
    const view = applySmartFit(song, PRESET_STARTONE_MK300);

    const engine = new PracticeEngine();
    engine.loadSong(view);
    engine.updateConfig({ mode: 'wait-for-me', handFilter: 'R' });
    engine.setPlaying(true);

    const s1 = engine.step(50);
    expect(s1.isWaiting).toBe(true);
    expect(s1.expectedNotes.map((n) => n.midi)).toEqual([60]);
  });

  it('boucle automatiquement entre A et B en mode Play-along', () => {
    const song = DEMO_SONGS[0]!;
    const view = applySmartFit(song, PRESET_STARTONE_MK300);

    const engine = new PracticeEngine();
    engine.loadSong(view);
    engine.updateConfig({
      mode: 'play-along',
      loopEnabled: true,
      loopStartMs: 500,
      loopEndMs: 1200,
      tempoPct: 100,
    });
    engine.seek(500);
    engine.setPlaying(true);

    const res = engine.step(800); // 500 + 800 = 1300 >= 1200 -> retour à 500
    expect(res.loopWrapped).toBe(true);
    expect(res.currentTimeMs).toBe(500);
  });

  it('ne pénalise pas les notes parasites en acousticMode et expose expected + lookahead', () => {
    const song = DEMO_SONGS.find((s) => s.id === 'demo-au-clair-de-la-lune')!;
    const view = applySmartFit(song, PRESET_STARTONE_MK300);

    const engine = new PracticeEngine();
    engine.loadSong(view);
    engine.updateConfig({ mode: 'wait-for-me', handFilter: 'R', acousticMode: true });
    engine.setPlaying(true);

    engine.step(40);
    const mon1 = engine.getMonitoringNotes();
    expect(mon1.expected).toEqual([60]);
    expect(mon1.lookahead).toEqual([]); // C4 suivant est déjà égal à 60 (exclu de lookahead)

    // Bruit parasite (note hors partition) -> ignoré sans incrémenter misses
    const noiseRes = engine.handleUserNoteOn(61, 90);
    expect(noiseRes.wrong).toBe(false);
    expect(noiseRes.matched).toBe(false);
    expect(engine.getStats().misses).toBe(0);
    expect(engine.getStats().wrongNotesActive).toEqual([]);
  });
});

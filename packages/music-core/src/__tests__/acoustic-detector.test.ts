import { PRESET_STARTONE_MK300 } from '@lucekeys/shared-protocol';
import { describe, expect, it } from 'vitest';
import {
  AcousticNoteDetector,
  estimateA4FromDetectedNote,
  midiToFrequencyHz,
} from '../acoustic-detector.js';
import { DEMO_SONGS } from '../demo-songs.js';
import { PracticeEngine } from '../practice-engine.js';
import { applySmartFit } from '../smart-fit.js';

const SAMPLE_RATE = 48000;
const BLOCK_SIZE = 1024;

interface SynthNoteSpec {
  midi: number;
  startSec: number;
  durationSec: number;
  amplitude?: number;
  decayTauSec?: number;
  inharmonicity?: number;
}

/**
 * Synthétiseur de piano acoustique réaliste pour tests unitaires :
 * - 6 harmoniques avec décroissance naturelle et inharmonicité B
 * - Attaque 5 ms, décroissance exponentielle
 */
function synthesizePianoAudio(
  notes: readonly SynthNoteSpec[],
  totalSec: number,
  referenceA4Hz = 440,
  sampleRate = SAMPLE_RATE,
): Float32Array {
  const len = Math.floor(totalSec * sampleRate);
  const out = new Float32Array(len);
  const harmonicWeights = [1.0, 0.72, 0.48, 0.3, 0.18, 0.1] as const;

  for (const spec of notes) {
    const f0 = midiToFrequencyHz(spec.midi, referenceA4Hz);
    const amp = spec.amplitude ?? 0.25;
    const tau = spec.decayTauSec ?? 0.42;
    const B = spec.inharmonicity ?? 0.0002;
    const startIdx = Math.max(0, Math.floor(spec.startSec * sampleRate));
    const endIdx = Math.min(len, Math.floor((spec.startSec + spec.durationSec) * sampleRate));
    const attackSamples = Math.max(1, Math.floor(0.005 * sampleRate));

    for (let i = startIdx; i < endIdx; i++) {
      const localSample = i - startIdx;
      const tLocal = localSample / sampleRate;
      const attackEnv = localSample < attackSamples ? localSample / attackSamples : 1;
      const env = amp * attackEnv * Math.exp(-tLocal / tau);

      let val = 0;
      for (let hIdx = 0; hIdx < harmonicWeights.length; hIdx++) {
        const h = hIdx + 1;
        const fh = h * f0 * Math.sqrt(1 + B * h * h);
        if (fh > sampleRate * 0.42) break;
        val += harmonicWeights[hIdx]! * Math.sin(2 * Math.PI * fh * tLocal);
      }
      out[i] = (out[i] ?? 0) + env * val;
    }
  }

  return out;
}

/**
 * Simule la réponse passe-haut d'un micro de tablette (~120 Hz) sur les graves.
 */
function applyHighPass120Hz(samples: Float32Array, sampleRate = SAMPLE_RATE): Float32Array {
  const out = new Float32Array(samples.length);
  const rc = 1 / (2 * Math.PI * 120);
  const dt = 1 / sampleRate;
  const alpha = rc / (rc + dt);
  let prevY = 0;
  let prevX = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i] ?? 0;
    const y = alpha * (prevY + x - prevX);
    out[i] = y;
    prevY = y;
    prevX = x;
  }
  return out;
}

function feedAudioBlocks(
  detector: AcousticNoteDetector,
  samples: Float32Array,
  startMs = 0,
): Array<{ type: 'noteOn' | 'noteOff'; midi: number; timestampMs: number }> {
  const events: Array<{ type: 'noteOn' | 'noteOff'; midi: number; timestampMs: number }> = [];
  for (let offset = 0; offset + BLOCK_SIZE <= samples.length; offset += BLOCK_SIZE) {
    const block = samples.subarray(offset, offset + BLOCK_SIZE);
    const tsMs = startMs + ((offset + BLOCK_SIZE) / SAMPLE_RATE) * 1000;
    const res = detector.processBlock(block, tsMs);
    for (const ev of res.events) {
      events.push({ type: ev.type, midi: ev.midi, timestampMs: ev.timestampMs });
    }
  }
  return events;
}

describe('AcousticNoteDetector (Mode 3 DSP score-informed)', () => {
  it('détecte des notes isolées de C2 (avec filtre passe-haut micro 120 Hz) jusqu à C7', () => {
    const testMidis = [36, 48, 60, 72, 84, 96]; // C2 .. C7
    for (const midi of testMidis) {
      const detector = new AcousticNoteDetector({ sampleRate: SAMPLE_RATE });
      detector.setExpectedNotes([midi]);
      const raw = synthesizePianoAudio([{ midi, startSec: 0.1, durationSec: 0.35 }], 0.55);
      const micAudio = midi < 48 ? applyHighPass120Hz(raw) : raw;
      const events = feedAudioBlocks(detector, micAudio);
      const noteOns = events.filter((e) => e.type === 'noteOn').map((e) => e.midi);
      expect(noteOns, `Échec détection MIDI ${midi}`).toEqual([midi]);
    }
  });

  it('détecte des accords simultanés à 3 et 4 notes', () => {
    // Accord 3 notes : [C3, G3, C4] (Au Clair de la Lune)
    {
      const detector = new AcousticNoteDetector({ sampleRate: SAMPLE_RATE });
      detector.setExpectedNotes([48, 55, 60]);
      const audio = synthesizePianoAudio(
        [
          { midi: 48, startSec: 0.1, durationSec: 0.45, amplitude: 0.2 },
          { midi: 55, startSec: 0.1, durationSec: 0.45, amplitude: 0.2 },
          { midi: 60, startSec: 0.1, durationSec: 0.45, amplitude: 0.22 },
        ],
        0.65,
      );
      const events = feedAudioBlocks(detector, audio);
      const hitSet = new Set(events.filter((e) => e.type === 'noteOn').map((e) => e.midi));
      expect(Array.from(hitSet).sort((a, b) => a - b)).toEqual([48, 55, 60]);
    }

    // Accord 4 notes : Cmaj7 [C4, E4, G4, B4]
    {
      const detector = new AcousticNoteDetector({ sampleRate: SAMPLE_RATE });
      detector.setExpectedNotes([60, 64, 67, 71]);
      const audio = synthesizePianoAudio(
        [
          { midi: 60, startSec: 0.1, durationSec: 0.45, amplitude: 0.18 },
          { midi: 64, startSec: 0.1, durationSec: 0.45, amplitude: 0.18 },
          { midi: 67, startSec: 0.1, durationSec: 0.45, amplitude: 0.18 },
          { midi: 71, startSec: 0.1, durationSec: 0.45, amplitude: 0.18 },
        ],
        0.65,
      );
      const events = feedAudioBlocks(detector, audio);
      const hitSet = new Set(events.filter((e) => e.type === 'noteOn').map((e) => e.midi));
      expect(Array.from(hitSet).sort((a, b) => a - b)).toEqual([60, 64, 67, 71]);
    }
  });

  it('gère les notes répétées C4 -> C4 -> C4 avec résonance continue sans auto-validation', () => {
    const detector = new AcousticNoteDetector({ sampleRate: SAMPLE_RATE });
    detector.setExpectedNotes([60]);

    // 3 frappes espacées de 450 ms, chaque note résonne encore quand la suivante arrive
    const audio = synthesizePianoAudio(
      [
        { midi: 60, startSec: 0.1, durationSec: 0.46, amplitude: 0.28, decayTauSec: 0.25 },
        { midi: 60, startSec: 0.55, durationSec: 0.46, amplitude: 0.28, decayTauSec: 0.25 },
        { midi: 60, startSec: 1.0, durationSec: 0.46, amplitude: 0.28, decayTauSec: 0.25 },
      ],
      1.6,
    );

    const events = feedAudioBlocks(detector, audio);
    const noteOns = events.filter((e) => e.type === 'noteOn' && e.midi === 60);
    expect(noteOns.length).toBe(3);
  });

  it('rejette les fantômes d octave (C3 joué ne valide pas C4 attendu, et inversement)', () => {
    // Cas 1 : C4 attendu, C3 joué
    {
      const detector = new AcousticNoteDetector({ sampleRate: SAMPLE_RATE });
      detector.setExpectedNotes([60]);
      const audio = synthesizePianoAudio([{ midi: 48, startSec: 0.1, durationSec: 0.4 }], 0.6);
      const events = feedAudioBlocks(detector, audio);
      expect(events.filter((e) => e.type === 'noteOn')).toEqual([]);
    }

    // Cas 2 : C3 attendu, C4 joué
    {
      const detector = new AcousticNoteDetector({ sampleRate: SAMPLE_RATE });
      detector.setExpectedNotes([48]);
      const audio = synthesizePianoAudio([{ midi: 60, startSec: 0.1, durationSec: 0.4 }], 0.6);
      const events = feedAudioBlocks(detector, audio);
      expect(events.filter((e) => e.type === 'noteOn')).toEqual([]);
    }
  });

  it('rejette le bruit blanc et un claquement large bande (0 faux positif)', () => {
    const detector = new AcousticNoteDetector({ sampleRate: SAMPLE_RATE });
    detector.setExpectedNotes([60, 64, 67]);

    const len = Math.floor(0.7 * SAMPLE_RATE);
    const noise = new Float32Array(len);
    let seed = 1337;
    for (let i = 0; i < len; i++) {
      // PRNG déterministe LCG
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const r = (seed / 0xffffffff) * 2 - 1;
      const clap = i > 12000 && i < 12600 ? 0.6 : 0.04;
      noise[i] = r * clap;
    }

    const events = feedAudioBlocks(detector, noise);
    expect(events.filter((e) => e.type === 'noteOn')).toEqual([]);
  });

  it('détecte un piano accordé à A4 = 442 Hz et estime le diapason à ±1 Hz près', () => {
    const detector = new AcousticNoteDetector({
      sampleRate: SAMPLE_RATE,
      referenceA4Hz: 440,
      toleranceCents: 35,
    });
    detector.setExpectedNotes([69]); // A4 à 442 Hz (+7.8 cents)
    detector.setTunerActive(true);

    const audio = synthesizePianoAudio(
      [{ midi: 69, startSec: 0.1, durationSec: 0.45, amplitude: 0.3 }],
      0.55,
      442,
    );

    let lastDominantFreq: number | null = null;
    const noteOns: number[] = [];

    for (let offset = 0; offset + BLOCK_SIZE <= audio.length; offset += BLOCK_SIZE) {
      const res = detector.processBlock(
        audio.subarray(offset, offset + BLOCK_SIZE),
        ((offset + BLOCK_SIZE) / SAMPLE_RATE) * 1000,
      );
      for (const ev of res.events) {
        if (ev.type === 'noteOn') noteOns.push(ev.midi);
      }
      if (res.dominantPitch && res.dominantPitch.midi === 69) {
        lastDominantFreq = res.dominantPitch.frequencyHz;
      }
    }

    expect(noteOns).toEqual([69]);
    expect(lastDominantFreq).not.toBeNull();
    expect(Math.abs(lastDominantFreq! - 442)).toBeLessThanOrEqual(1);
    expect(estimateA4FromDetectedNote(69, lastDominantFreq!)).toBe(442);
  });

  it('s intègre avec PracticeEngine(acousticMode: true) sur le début d Au Clair de la Lune', () => {
    const song = DEMO_SONGS.find((s) => s.id === 'demo-au-clair-de-la-lune')!;
    const view = applySmartFit(song, PRESET_STARTONE_MK300);

    const engine = new PracticeEngine();
    engine.loadSong(view);
    engine.updateConfig({
      mode: 'wait-for-me',
      handFilter: 'both',
      tempoPct: 100,
      acousticMode: true,
    });
    engine.setPlaying(true);

    const detector = new AcousticNoteDetector({ sampleRate: SAMPLE_RATE });

    // Au Clair de la Lune est à 92 BPM (1 temps = 652 ms).
    // Séquence synthétisée calée sur le tempo : t=0.10s accord [C3, G3, C4], t=0.72s C4, t=1.36s C4
    const audio = synthesizePianoAudio(
      [
        { midi: 48, startSec: 0.1, durationSec: 0.5, amplitude: 0.2, decayTauSec: 0.22 },
        { midi: 55, startSec: 0.1, durationSec: 0.5, amplitude: 0.2, decayTauSec: 0.22 },
        { midi: 60, startSec: 0.1, durationSec: 0.5, amplitude: 0.22, decayTauSec: 0.22 },
        { midi: 60, startSec: 0.72, durationSec: 0.5, amplitude: 0.28, decayTauSec: 0.22 },
        { midi: 60, startSec: 1.36, durationSec: 0.5, amplitude: 0.28, decayTauSec: 0.22 },
      ],
      1.95,
    );

    const dtBlockMs = (BLOCK_SIZE / SAMPLE_RATE) * 1000;
    for (let offset = 0; offset + BLOCK_SIZE <= audio.length; offset += BLOCK_SIZE) {
      engine.step(dtBlockMs);
      const mon = engine.getMonitoringNotes();
      detector.setExpectedNotes(mon.expected, mon.lookahead);

      const res = detector.processBlock(
        audio.subarray(offset, offset + BLOCK_SIZE),
        ((offset + BLOCK_SIZE) / SAMPLE_RATE) * 1000,
      );
      for (const ev of res.events) {
        if (ev.type === 'noteOn') {
          engine.handleUserNoteOn(ev.midi, ev.velocity);
        } else {
          engine.handleUserNoteOff(ev.midi);
        }
      }
    }

    const stats = engine.getStats();
    // Au moins les 5 notes ([48, 55, 60] + 60 + 60) validées et 0 fausse note comptabilisée
    expect(stats.hits).toBeGreaterThanOrEqual(5);
    expect(stats.misses).toBe(0);
  });
});

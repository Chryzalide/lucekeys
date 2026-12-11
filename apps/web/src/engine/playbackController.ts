import { PracticeEngine, isBlackKey, type PracticeStepResult } from '@lucekeys/music-core';
import {
  COLOR_PALETTES,
  applySafetyPowerLimit,
  buildNoteToLedLookup,
  type HardwareProfile,
  type ILedSink,
  type RgbColor,
} from '@lucekeys/shared-protocol';
import { sharedAudioEngine } from '../audio/pianoAudio.js';
import { sharedAcousticMicTransport } from '../midi/acousticMicTransport.js';
import { sharedWebMidiTransport } from '../midi/webMidiTransport.js';
import type { FreeEffectMode } from '../store/useAppStore.js';
import {
  computeAdaptedSongView,
  selectActiveProfile,
  selectActiveSong,
  useAppStore,
} from '../store/useAppStore.js';

const MAX_SUPPORTED_LEDS = 300;

interface TrailEntry {
  midi: number;
  intensity: number; // 0..1
  color: RgbColor;
}

/**
 * Contrôleur temps réel découplé de React (piloté à 60 FPS par requestAnimationFrame).
 * Pré-alloue les buffers LED Uint8Array (zéro allocation GC dans la boucle).
 */
export class PlaybackController {
  public readonly engine = new PracticeEngine();

  private profile: HardwareProfile;
  private noteToLeds: Map<number, number[]>;
  private ledRawRgb = new Uint8Array(MAX_SUPPORTED_LEDS * 3);
  public readonly ledSafeRgb = new Uint8Array(MAX_SUPPORTED_LEDS * 3);

  private activeSinks = new Set<ILedSink>();
  private lastSongKey = '';
  private lastProfileKey = '';
  private lastMeasureIndex = -1;
  private lastUiSyncMs = 0;

  private activeTrails = new Map<number, TrailEntry>();
  private lastStepResult: PracticeStepResult = {
    currentTimeMs: 0,
    isPlaying: false,
    isWaiting: false,
    finished: false,
    loopWrapped: false,
    expectedNotes: [],
    activeSongNotes: [],
    playbackTriggers: [],
  };

  constructor() {
    const state = useAppStore.getState();
    this.profile = selectActiveProfile(state);
    this.noteToLeds = buildNoteToLedLookup(this.profile);
    this.syncSongAndProfile();
  }

  public registerSink(sink: ILedSink): () => void {
    this.activeSinks.add(sink);
    return () => {
      this.activeSinks.delete(sink);
    };
  }

  public syncSongAndProfile(): void {
    const state = useAppStore.getState();
    const profile = selectActiveProfile(state);
    const song = selectActiveSong(state);

    const profKey = `${profile.id}:${profile.calibration.ledCount}:${profile.calibration.ledStart}:${profile.calibration.ledEnd}:${profile.calibration.reversed}:${profile.calibration.ledsPerKey}:${JSON.stringify(profile.calibration.noteOffsets)}`;
    if (profKey !== this.lastProfileKey) {
      this.profile = profile;
      this.noteToLeds = buildNoteToLedLookup(profile);
      this.lastProfileKey = profKey;
    }

    const songKey = `${song.id}:${profile.id}:${state.smartFitMode}`;
    if (songKey !== this.lastSongKey) {
      const view = computeAdaptedSongView(song, profile, state.smartFitMode);
      this.engine.loadSong(view);
      this.lastSongKey = songKey;
      this.lastMeasureIndex = -1;
      useAppStore.getState().setPlaybackSnapshot({
        currentTimeMs: 0,
        totalDurationMs: this.engine.getTotalDurationMs(),
        isWaiting: false,
        stats: this.engine.getStats(),
      });
    }

    this.engine.updateConfig({
      mode: state.practiceMode,
      handFilter: state.handFilter,
      tempoPct: state.tempoPct,
      acousticMode: state.micState === 'active',
      loopEnabled: state.loopEnabled,
      loopStartMs: state.loopStartMs,
      loopEndMs: state.loopEndMs,
    });

    if (this.engine.getIsPlaying() !== state.isPlaying) {
      this.engine.setPlaying(state.isPlaying);
    }
  }

  public seek(timeMs: number): void {
    this.engine.seek(timeMs);
    this.lastMeasureIndex = -1;
    useAppStore.getState().setPlaybackSnapshot({
      currentTimeMs: this.engine.getCurrentTimeMs(),
      isWaiting: false,
    });
  }

  public resetSong(): void {
    this.engine.reset();
    sharedAudioEngine.stopAll();
    this.lastMeasureIndex = -1;
    useAppStore.getState().setPlaybackSnapshot({
      isPlaying: false,
      isWaiting: false,
      currentTimeMs: 0,
      stats: this.engine.getStats(),
    });
  }

  public handleNoteOn(midi: number, velocity = 90, playLocalAudio = true): void {
    const state = useAppStore.getState();
    void sharedAudioEngine.ensureReady();

    if (playLocalAudio) {
      const hand = midi >= 60 ? 'R' : 'L';
      sharedAudioEngine.playNote(midi, velocity, undefined, hand);
    }

    if (state.midiOutEnabled) {
      sharedWebMidiTransport.sendNoteOn(midi, velocity, 0);
    }

    const res = this.engine.handleUserNoteOn(midi, velocity);
    if (state.practiceMode === 'free') {
      const color = this.computeFreeNoteColor(midi, velocity, state.freeEffect);
      this.activeTrails.set(midi, { midi, intensity: 1, color });
    } else if (res.matched) {
      this.activeTrails.set(midi, {
        midi,
        intensity: 1,
        color: COLOR_PALETTES[state.paletteId].hit,
      });
    } else if (res.wrong) {
      this.activeTrails.set(midi, {
        midi,
        intensity: 1,
        color: COLOR_PALETTES[state.paletteId].wrong,
      });
    }
  }

  public handleNoteOff(midi: number, stopLocalAudio = true): void {
    const state = useAppStore.getState();
    if (stopLocalAudio) {
      sharedAudioEngine.stopNote(midi);
    }
    if (state.midiOutEnabled) {
      sharedWebMidiTransport.sendNoteOff(midi, 0);
    }
    this.engine.handleUserNoteOff(midi);
  }

  public handleControlChange(controller: number, value: number): void {
    if (controller === 64) {
      sharedAudioEngine.setSustain(value >= 64);
    }
  }

  private computeFreeNoteColor(midi: number, velocity: number, effect: FreeEffectMode): RgbColor {
    const palette = COLOR_PALETTES[useAppStore.getState().paletteId];
    if (effect === 'hand') {
      const black = isBlackKey(midi);
      return midi >= 60
        ? (black ? palette.rightBlack : palette.rightWhite)
        : (black ? palette.leftBlack : palette.leftWhite);
    }
    if (effect === 'velocity') {
      const t = Math.max(0.1, Math.min(1, velocity / 127));
      return {
        r: Math.round(40 + t * 215),
        g: Math.round(220 - t * 140),
        b: Math.round(255 - t * 210),
      };
    }
    if (effect === 'rainbow') {
      const hue = ((midi - 21) * 14) % 360;
      return hslToRgb(hue, 0.9, 0.55);
    }
    // trail
    return isBlackKey(midi) ? palette.rightBlack : palette.rightWhite;
  }

  /**
   * Avance le moteur d'une frame (~16 ms) et met à jour le buffer LED protégé.
   */
  public tickFrame(dtMs: number, nowPerfMs: number): PracticeStepResult {
    this.syncSongAndProfile();

    const state = useAppStore.getState();
    sharedAudioEngine.rightVolume = state.rightVolume;
    sharedAudioEngine.leftVolume = state.leftVolume;
    sharedAudioEngine.muted = state.audioMuted;

    const step = this.engine.step(dtMs);
    this.lastStepResult = step;

    if (state.micState === 'active') {
      const monitoring = this.engine.getMonitoringNotes();
      sharedAcousticMicTransport.setExpectedNotes(monitoring.expected, monitoring.lookahead);
      sharedAcousticMicTransport.setFreeMode(state.practiceMode === 'free');
    }

    // Déclenchement audio des notes de la partition (ou de l'autre main en Wait-for-me)
    for (const trig of step.playbackTriggers) {
      const shouldPlayAudio =
        state.practiceMode === 'play-along' || !trig.isTargetHand;

      if (shouldPlayAudio) {
        const scaledDur = trig.note.durationMs / (state.tempoPct / 100);
        sharedAudioEngine.playNote(trig.note.midi, trig.note.velocity, scaledDur, trig.note.hand);

        if (state.midiOutEnabled) {
          sharedWebMidiTransport.sendNoteOn(trig.note.midi, trig.note.velocity, trig.note.hand === 'L' ? 1 : 0);
          window.setTimeout(() => {
            sharedWebMidiTransport.sendNoteOff(trig.note.midi, trig.note.hand === 'L' ? 1 : 0);
          }, Math.max(60, scaledDur));
        }
      }
    }

    // Métronome sur changement de temps
    if (state.metronomeEnabled && step.isPlaying && !step.isWaiting && state.practiceMode !== 'free') {
      const view = this.engine.getView();
      const firstTempo = view?.sourceSong.timing.tempos[0]?.bpm ?? 120;
      const sigNum = view?.sourceSong.timing.timeSignatures[0]?.numerator ?? 4;
      const beatMs = 60000 / firstTempo;
      const beatIndex = Math.floor(step.currentTimeMs / beatMs);
      if (beatIndex !== this.lastMeasureIndex) {
        this.lastMeasureIndex = beatIndex;
        sharedAudioEngine.playMetronomeClick(beatIndex % sigNum === 0);
      }
    }

    // Fin du morceau
    if (step.finished) {
      const finalStats = this.engine.getStats();
      void state.recordSessionStats(finalStats.accuracyPct);
      state.setPlaybackSnapshot({
        isPlaying: false,
        isWaiting: false,
        currentTimeMs: step.currentTimeMs,
        stats: finalStats,
      });
    }

    // Mise à jour du buffer LED (zéro allocation)
    const ledCount = this.profile.calibration.ledCount;
    this.ledRawRgb.fill(0, 0, ledCount * 3);

    const palette = COLOR_PALETTES[state.paletteId];

    // 1) Notes guidées (attendues ou en cours dans le morceau selon filtre main)
    if (state.practiceMode !== 'free') {
      const notesToLight =
        state.practiceMode === 'wait-for-me' ? step.expectedNotes : step.activeSongNotes;
      for (const n of notesToLight) {
        if (state.handFilter !== 'both' && n.hand !== state.handFilter) continue;
        const black = isBlackKey(n.midi);
        const col =
          n.hand === 'R'
            ? (black ? palette.rightBlack : palette.rightWhite)
            : (black ? palette.leftBlack : palette.leftWhite);
        this.paintNoteLeds(n.midi, col.r, col.g, col.b);
      }
    }

    // 2) Touches pressées / traînées utilisateur (surimposées avec priorité visuelle)
    const pressed = this.engine.getUserPressedNotes();
    const fadeRate = state.freeEffect === 'trail' ? dtMs / 650 : dtMs / 240;

    for (const [midi, trail] of this.activeTrails) {
      if (pressed.has(midi)) {
        trail.intensity = 1;
      } else {
        trail.intensity = Math.max(0, trail.intensity - fadeRate);
      }
      if (trail.intensity <= 0.02) {
        this.activeTrails.delete(midi);
      } else {
        this.paintNoteLeds(
          midi,
          Math.round(trail.color.r * trail.intensity),
          Math.round(trail.color.g * trail.intensity),
          Math.round(trail.color.b * trail.intensity),
        );
      }
    }

    // 3) Limiteur de puissance 5V strict (Invariant H2) pour le simulateur et l'affichage mA
    const powerResult = applySafetyPowerLimit(
      this.ledRawRgb,
      this.ledSafeRgb,
      ledCount,
      state.simulatedBrightnessPct,
      this.profile.maxCurrentMa,
    );

    for (const sink of this.activeSinks) {
      if (sink.isConnected()) {
        // L'ESP32 applique son propre LedPowerLimiter matériel : on lui envoie les couleurs brutes
        // pour éviter une double atténuation (double dimming).
        const payload = sink.kind === 'esp32-ws' ? this.ledRawRgb : this.ledSafeRgb;
        sink.sendFullFrame(payload, ledCount);
      }
    }

    // Synchronise l'UI React au maximum 15 fois/sec pour éviter les re-rendus 60 FPS sur les boutons
    if (nowPerfMs - this.lastUiSyncMs >= 66 || step.finished || step.loopWrapped) {
      this.lastUiSyncMs = nowPerfMs;
      state.setPlaybackSnapshot({
        currentTimeMs: step.currentTimeMs,
        isWaiting: step.isWaiting,
        isPlaying: step.isPlaying,
        stats: this.engine.getStats(),
        estimatedCurrentMa: powerResult.estimatedCurrentMa,
      });
    }

    return step;
  }

  public getLastStepResult(): PracticeStepResult {
    return this.lastStepResult;
  }

  public getProfile(): HardwareProfile {
    return this.profile;
  }

  private paintNoteLeds(midi: number, r: number, g: number, b: number): void {
    const indices = this.noteToLeds.get(midi);
    if (!indices) return;
    for (const idx of indices) {
      const off = idx * 3;
      this.ledRawRgb[off] = Math.max(this.ledRawRgb[off] ?? 0, r);
      this.ledRawRgb[off + 1] = Math.max(this.ledRawRgb[off + 1] ?? 0, g);
      this.ledRawRgb[off + 2] = Math.max(this.ledRawRgb[off + 2] ?? 0, b);
    }
  }
}

function hslToRgb(h: number, s: number, l: number): RgbColor {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r1 = 0, g1 = 0, b1 = 0;
  if (h < 60) { r1 = c; g1 = x; }
  else if (h < 120) { r1 = x; g1 = c; }
  else if (h < 180) { g1 = c; b1 = x; }
  else if (h < 240) { g1 = x; b1 = c; }
  else if (h < 300) { r1 = x; b1 = c; }
  else { r1 = c; b1 = x; }
  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

export const sharedPlaybackController = new PlaybackController();

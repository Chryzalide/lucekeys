import { SplendidGrandPiano } from 'smplr';

export type SoundFontStatus = 'uninitialized' | 'loading' | 'ready' | 'fallback';

interface ActiveVoice {
  stop: () => void;
}

/**
 * Synthétiseur piano WebAudio :
 * - Charge SplendidGrandPiano (smplr) de façon non-bloquante pour un rendu acoustique riche.
 * - Fournit en parallèle un synthétiseur polyphonique WebAudio local 100 % hors-ligne
 *   garantissant zéro latence et un fonctionnement immédiat sans Internet.
 */
export class PianoAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private piano: SplendidGrandPiano | null = null;
  private status: SoundFontStatus = 'uninitialized';
  private activeVoices = new Map<number, ActiveVoice>();
  private sustainPedal = false;
  private sustainedNotes = new Set<number>();

  public rightVolume = 0.85;
  public leftVolume = 0.85;
  public muted = false;

  private statusListeners = new Set<(status: SoundFontStatus) => void>();

  public getStatus(): SoundFontStatus {
    return this.status;
  }

  public onStatusChange(listener: (status: SoundFontStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private setStatus(next: SoundFontStatus): void {
    if (this.status !== next) {
      this.status = next;
      for (const l of this.statusListeners) l(next);
    }
  }

  public async ensureReady(): Promise<void> {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.7;
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => undefined);
    }

    if (this.status === 'uninitialized') {
      this.setStatus('loading');
      try {
        const piano = new SplendidGrandPiano(this.ctx, { volume: 100 });
        await piano.load;
        this.piano = piano;
        this.setStatus('ready');
      } catch {
        // Hors-ligne ou CDN indisponible : bascule transparente sur le synthé WebAudio interne
        this.piano = null;
        this.setStatus('fallback');
      }
    }
  }

  public getCurrentTimeSec(): number {
    return this.ctx ? this.ctx.currentTime : performance.now() / 1000;
  }

  public playNote(
    midi: number,
    velocity = 90,
    durationMs?: number,
    hand: 'R' | 'L' = 'R',
  ): void {
    if (this.muted) return;
    const handGain = hand === 'R' ? this.rightVolume : this.leftVolume;
    if (handGain <= 0.01) return;

    if (!this.ctx || !this.masterGain) {
      void this.ensureReady();
      return;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    const scaledVel = Math.max(1, Math.min(127, Math.round(velocity * handGain)));

    if (this.piano && this.status === 'ready') {
      try {
        const stopFn = this.piano.start({
          note: midi,
          velocity: scaledVel,
          duration: durationMs ? durationMs / 1000 : undefined,
        });
        if (!durationMs) {
          this.activeVoices.get(midi)?.stop();
          this.activeVoices.set(midi, { stop: () => stopFn() });
        }
        return;
      } catch {
        // Fallback WebAudio en cas d'erreur ponctuelle
      }
    }

    this.playFallbackSynthNote(midi, scaledVel, durationMs);
  }

  public stopNote(midi: number): void {
    if (this.sustainPedal) {
      this.sustainedNotes.add(midi);
      return;
    }
    const voice = this.activeVoices.get(midi);
    if (voice) {
      voice.stop();
      this.activeVoices.delete(midi);
    }
  }

  public setSustain(active: boolean): void {
    this.sustainPedal = active;
    if (!active) {
      for (const midi of this.sustainedNotes) {
        const voice = this.activeVoices.get(midi);
        if (voice) {
          voice.stop();
          this.activeVoices.delete(midi);
        }
      }
      this.sustainedNotes.clear();
    }
  }

  public stopAll(): void {
    this.sustainPedal = false;
    this.sustainedNotes.clear();
    for (const [, v] of this.activeVoices) {
      v.stop();
    }
    this.activeVoices.clear();
  }

  public playMetronomeClick(accent: boolean): void {
    if (this.muted) return;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(accent ? 1200 : 880, now);
    gain.gain.setValueAtTime(accent ? 0.16 : 0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  private playFallbackSynthNote(midi: number, velocity: number, durationMs?: number): void {
    if (!this.ctx || !this.masterGain) return;

    this.activeVoices.get(midi)?.stop();

    const now = this.ctx.currentTime;
    const freq = 440 * 2 ** ((midi - 69) / 12);
    const velNorm = Math.max(0.08, Math.min(1, velocity / 127));

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(7500, freq * (3.5 + velNorm * 4)), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(400, freq * 1.6), now + 0.9);

    const osc2Gain = this.ctx.createGain();
    osc2Gain.gain.value = 0.25;

    const peak = 0.28 * velNorm;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.008);
    env.gain.exponentialRampToValueAtTime(peak * 0.45, now + 0.18);
    env.gain.exponentialRampToValueAtTime(0.0008, now + 2.4);

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    osc1.start(now);
    osc2.start(now);

    let stopped = false;
    const stop = () => {
      if (stopped || !this.ctx) return;
      stopped = true;
      const t = this.ctx.currentTime;
      env.gain.cancelScheduledValues(t);
      env.gain.setValueAtTime(Math.max(0.001, env.gain.value), t);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      try {
        osc1.stop(t + 0.14);
        osc2.stop(t + 0.14);
      } catch {
        // Déjà arrêté
      }
    };

    if (durationMs && durationMs > 0) {
      const stopAt = now + durationMs / 1000;
      env.gain.setValueAtTime(peak * 0.35, stopAt);
      env.gain.exponentialRampToValueAtTime(0.0001, stopAt + 0.12);
      osc1.stop(stopAt + 0.14);
      osc2.stop(stopAt + 0.14);
    } else {
      this.activeVoices.set(midi, { stop });
    }
  }
}

export const sharedAudioEngine = new PianoAudioEngine();

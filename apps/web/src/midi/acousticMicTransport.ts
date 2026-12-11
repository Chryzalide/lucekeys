import {
  AcousticNoteDetector,
  DEFAULT_ACOUSTIC_MIC_CONFIG,
} from '@lucekeys/music-core';
import type {
  AcousticMicConfig,
  AcousticMicState,
  AcousticMicTelemetry,
  IMidiTransport,
  MidiDeviceInfo,
  MidiEvent,
} from '@lucekeys/shared-protocol';
import { ScreenWakeLockController } from '../utils/wakeLock.js';

export interface AcousticMicStatusSnapshot {
  state: AcousticMicState;
  error: string | null;
  config: AcousticMicConfig;
}

const TELEMETRY_INTERVAL_MS = 66;

function arraysEqual(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function formatMicError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError' || err.name === 'SecurityError') {
      return 'Accès au micro refusé. Autorisez le microphone dans Chrome Android et vérifiez l’en-tête serveur Permissions-Policy: microphone=(self).';
    }
    if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      return 'Aucun microphone détecté sur cet appareil.';
    }
    if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
      return 'Le microphone est déjà utilisé par une autre application.';
    }
    if (err.name === 'OverconstrainedError') {
      return 'Le microphone sélectionné n’est plus disponible.';
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Impossible de démarrer le microphone.';
}

/**
 * Transport Mode 3 : capture micro navigateur brute (AudioWorklet + DSP score-informed).
 * Implémente `IMidiTransport` pour rester interchangeable avec WebMIDI et le clavier virtuel.
 */
export class AcousticMicTransport implements IMidiTransport {
  public readonly kind = 'audio-mic' as const;

  private state: AcousticMicState = 'idle';
  private error: string | null = null;
  private config: AcousticMicConfig = { ...DEFAULT_ACOUSTIC_MIC_CONFIG };

  private selectedInputId: string | null = null;
  private availableInputs: MidiDeviceInfo[] = [];

  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private silentGainNode: GainNode | null = null;
  private detector: AcousticNoteDetector | null = null;

  private expectedNotes: number[] = [];
  private lookaheadNotes: number[] = [];
  private freeMode = false;
  private tunerActive = false;

  private lastTelemetryEmitMs = 0;
  private wakeLock = new ScreenWakeLockController();

  private eventListeners = new Set<(event: MidiEvent) => void>();
  private deviceListeners = new Set<() => void>();
  private stateListeners = new Set<(snap: AcousticMicStatusSnapshot) => void>();
  private telemetryListeners = new Set<(telemetry: AcousticMicTelemetry) => void>();

  public isSupported(): boolean {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      return false;
    }
    const hasAudioCtx =
      typeof AudioContext !== 'undefined' ||
      typeof (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext !== 'undefined';
    return (
      Boolean(window.isSecureContext) &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      hasAudioCtx
    );
  }

  public async init(): Promise<void> {
    await this.refreshInputs();
  }

  public listInputs(): MidiDeviceInfo[] {
    return [...this.availableInputs];
  }

  public listOutputs(): MidiDeviceInfo[] {
    return [];
  }

  public selectInput(deviceId: string | null): void {
    this.selectedInputId = deviceId;
  }

  public selectOutput(_deviceId: string | null): void {
    // Le transport micro est une entrée seule
  }

  public onMidiEvent(listener: (event: MidiEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  public onDevicesChanged(listener: () => void): () => void {
    this.deviceListeners.add(listener);
    return () => {
      this.deviceListeners.delete(listener);
    };
  }

  public onStateChange(listener: (snap: AcousticMicStatusSnapshot) => void): () => void {
    this.stateListeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  public onTelemetry(listener: (telemetry: AcousticMicTelemetry) => void): () => void {
    this.telemetryListeners.add(listener);
    return () => {
      this.telemetryListeners.delete(listener);
    };
  }

  public sendNoteOn(_note: number, _velocity: number, _channel?: number): void {
    // Entrée seule
  }

  public sendNoteOff(_note: number, _channel?: number): void {
    // Entrée seule
  }

  public sendControlChange(_controller: number, _value: number, _channel?: number): void {
    // Entrée seule
  }

  public getState(): AcousticMicState {
    return this.state;
  }

  public getError(): string | null {
    return this.error;
  }

  public getConfig(): AcousticMicConfig {
    return { ...this.config };
  }

  public getSnapshot(): AcousticMicStatusSnapshot {
    return {
      state: this.state,
      error: this.error,
      config: { ...this.config },
    };
  }

  public updateConfig(patch: Partial<AcousticMicConfig>): void {
    this.config = {
      referenceA4Hz:
        patch.referenceA4Hz !== undefined
          ? Math.max(436, Math.min(446, patch.referenceA4Hz))
          : this.config.referenceA4Hz,
      toleranceCents:
        patch.toleranceCents !== undefined
          ? Math.max(10, Math.min(65, patch.toleranceCents))
          : this.config.toleranceCents,
      sensitivity:
        patch.sensitivity !== undefined
          ? Math.max(0, Math.min(1, patch.sensitivity))
          : this.config.sensitivity,
      refractoryMs:
        patch.refractoryMs !== undefined
          ? Math.max(50, Math.min(500, patch.refractoryMs))
          : this.config.refractoryMs,
    };
    this.detector?.updateOptions(this.config);
    this.notifyState();
  }

  public setExpectedNotes(expected: readonly number[], lookahead: readonly number[] = []): void {
    if (arraysEqual(this.expectedNotes, expected) && arraysEqual(this.lookaheadNotes, lookahead)) {
      return;
    }
    this.expectedNotes = [...expected];
    this.lookaheadNotes = [...lookahead];
    this.detector?.setExpectedNotes(this.expectedNotes, this.lookaheadNotes);
  }

  public setFreeMode(enabled: boolean): void {
    if (this.freeMode === enabled) return;
    this.freeMode = enabled;
    this.detector?.setFreeMode(enabled);
  }

  public setTunerActive(active: boolean): void {
    if (this.tunerActive === active) return;
    this.tunerActive = active;
    this.detector?.setTunerActive(active);
  }

  public async start(configPatch?: Partial<AcousticMicConfig>): Promise<void> {
    if (this.state === 'active' || this.state === 'starting') {
      if (configPatch) this.updateConfig(configPatch);
      return;
    }

    if (!this.isSupported()) {
      const msg =
        'Microphone indisponible : la page doit être servie en HTTPS (ou localhost) sur un navigateur compatible WebAudio.';
      this.state = 'error';
      this.error = msg;
      this.notifyState();
      throw new Error(msg);
    }

    if (configPatch) {
      this.updateConfig(configPatch);
    }

    this.state = 'starting';
    this.error = null;
    this.notifyState();

    try {
      const stream = await this.acquireRawMicStream();
      this.stream = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.audioCtx = ctx;

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      if (!ctx.audioWorklet) {
        throw new Error('AudioWorklet non pris en charge par ce navigateur.');
      }

      const baseUrl = import.meta.env.BASE_URL || '/';
      const workletUrl = `${baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`}worklets/mic-capture-processor.js`;
      await ctx.audioWorklet.addModule(workletUrl);

      if (this.state !== 'starting') {
        this.teardownAudioGraph();
        return;
      }

      const detector = new AcousticNoteDetector({
        ...this.config,
        sampleRate: ctx.sampleRate,
      });
      detector.setExpectedNotes(this.expectedNotes, this.lookaheadNotes);
      detector.setFreeMode(this.freeMode);
      detector.setTunerActive(this.tunerActive);
      this.detector = detector;

      const sourceNode = ctx.createMediaStreamSource(stream);
      const workletNode = new AudioWorkletNode(ctx, 'lucekeys-mic-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
      });
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      workletNode.port.onmessage = (ev: MessageEvent<Float32Array>) => {
        const samples = ev.data;
        if (!(samples instanceof Float32Array) || !this.detector) return;
        const now = performance.now();
        const res = this.detector.processBlock(samples, now);

        for (const noteEv of res.events) {
          this.emitMidiEvent({
            type: noteEv.type,
            note: noteEv.midi,
            velocity: noteEv.velocity,
            channel: 0,
            timestampMs: noteEv.timestampMs,
          });
        }

        if (
          this.telemetryListeners.size > 0 &&
          (now - this.lastTelemetryEmitMs >= TELEMETRY_INTERVAL_MS || res.events.length > 0)
        ) {
          this.lastTelemetryEmitMs = now;
          const telemetry: AcousticMicTelemetry = {
            inputLevel: res.inputLevel,
            rmsDb: res.rmsDb,
            dominantPitch: res.dominantPitch,
            activeNotes: res.activeNotes,
            sampleRate: ctx.sampleRate,
          };
          for (const listener of this.telemetryListeners) {
            listener(telemetry);
          }
        }
      };

      // Branchement vers destination à gain 0 pour empêcher Android/Safari de suspendre l'AudioWorklet
      sourceNode.connect(workletNode);
      workletNode.connect(silentGain);
      silentGain.connect(ctx.destination);

      this.sourceNode = sourceNode;
      this.workletNode = workletNode;
      this.silentGainNode = silentGain;

      for (const track of stream.getAudioTracks()) {
        track.onended = () => {
          if (this.state === 'active' || this.state === 'starting') {
            this.stop();
          }
        };
      }

      this.state = 'active';
      this.error = null;
      this.notifyState();

      void this.wakeLock.acquire();
      void this.refreshInputs();
    } catch (err) {
      const msg = formatMicError(err);
      this.teardownAudioGraph();
      this.state = 'error';
      this.error = msg;
      this.notifyState();
      throw new Error(msg, { cause: err });
    }
  }

  public stop(): void {
    const activeNotes = this.detector?.getActiveNotes() ?? [];
    const now = performance.now();
    for (const midi of activeNotes) {
      this.emitMidiEvent({
        type: 'noteOff',
        note: midi,
        velocity: 0,
        channel: 0,
        timestampMs: now,
      });
    }

    this.teardownAudioGraph();
    void this.wakeLock.release();

    if (this.state !== 'idle') {
      this.state = 'idle';
      this.error = null;
      this.notifyState();
    }
  }

  public dispose(): void {
    this.stop();
    this.eventListeners.clear();
    this.deviceListeners.clear();
    this.stateListeners.clear();
    this.telemetryListeners.clear();
  }

  private async acquireRawMicStream(): Promise<MediaStream> {
    const buildConstraints = (useDeviceId: boolean): MediaStreamConstraints => ({
      audio: {
        ...(useDeviceId && this.selectedInputId
          ? { deviceId: { exact: this.selectedInputId } }
          : {}),
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      },
      video: false,
    });

    try {
      return await navigator.mediaDevices.getUserMedia(buildConstraints(true));
    } catch (err) {
      if (err instanceof DOMException && err.name === 'OverconstrainedError' && this.selectedInputId) {
        this.selectedInputId = null;
        return await navigator.mediaDevices.getUserMedia(buildConstraints(false));
      }
      throw err;
    }
  }

  private teardownAudioGraph(): void {
    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      try {
        this.workletNode.disconnect();
      } catch {
        // Ignorer
      }
      this.workletNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignorer
      }
      this.sourceNode = null;
    }
    if (this.silentGainNode) {
      try {
        this.silentGainNode.disconnect();
      } catch {
        // Ignorer
      }
      this.silentGainNode = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.onended = null;
        track.stop();
      }
      this.stream = null;
    }
    if (this.audioCtx) {
      const ctx = this.audioCtx;
      this.audioCtx = null;
      void ctx.close().catch(() => undefined);
    }
    this.detector?.reset();
    this.detector = null;
  }

  private async refreshInputs(): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return;
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      this.availableInputs = devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          id: d.deviceId,
          name: d.label || `Microphone ${idx + 1}`,
          direction: 'input' as const,
          state: 'connected' as const,
        }));
      for (const l of this.deviceListeners) {
        l();
      }
    } catch {
      // Ignorer si enumerateDevices bloqué
    }
  }

  private emitMidiEvent(ev: MidiEvent): void {
    for (const listener of this.eventListeners) {
      listener(ev);
    }
  }

  private notifyState(): void {
    const snap = this.getSnapshot();
    for (const listener of this.stateListeners) {
      listener(snap);
    }
  }
}

export const sharedAcousticMicTransport = new AcousticMicTransport();

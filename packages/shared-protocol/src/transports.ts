import type { SongDocument } from './song-document.js';

export interface MidiEvent {
  type: 'noteOn' | 'noteOff' | 'cc';
  note: number;
  velocity: number;
  channel: number;
  controller?: number;
  value?: number;
  timestampMs: number;
}

export interface MidiDeviceInfo {
  id: string;
  name: string;
  manufacturer?: string;
  direction: 'input' | 'output';
  state: 'connected' | 'disconnected';
}

export type MidiTransportKind = 'webmidi' | 'esp32-ws' | 'virtual' | 'audio-mic';

export type AcousticMicState = 'idle' | 'starting' | 'active' | 'error';

export interface AcousticMicConfig {
  referenceA4Hz: number;
  toleranceCents: number;
  sensitivity: number;
  refractoryMs: number;
}

export interface AcousticDetectedPitch {
  midi: number;
  frequencyHz: number;
  centsOffset: number;
  confidence: number;
}

export interface AcousticMicTelemetry {
  inputLevel: number;
  rmsDb: number;
  dominantPitch: AcousticDetectedPitch | null;
  activeNotes: number[];
  sampleRate: number;
}

export interface IMidiTransport {
  readonly kind: MidiTransportKind;
  isSupported(): boolean;
  init(): Promise<void>;
  listInputs(): MidiDeviceInfo[];
  listOutputs(): MidiDeviceInfo[];
  selectInput(deviceId: string | null): void;
  selectOutput(deviceId: string | null): void;
  onMidiEvent(listener: (event: MidiEvent) => void): () => void;
  onDevicesChanged(listener: () => void): () => void;
  sendNoteOn(note: number, velocity: number, channel?: number): void;
  sendNoteOff(note: number, channel?: number): void;
  sendControlChange(controller: number, value: number, channel?: number): void;
  dispose(): void;
}

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export type NoteLedRole = 'expected_R' | 'expected_L' | 'user_hit' | 'user_wrong' | 'free' | 'guide';

export interface NoteLedState {
  midi: number;
  role: NoteLedRole;
  color: RgbColor;
  isBlackKey: boolean;
}

export interface ILedSink {
  readonly kind: 'simulator' | 'esp32-ws';
  isConnected(): boolean;
  sendFullFrame(rgbBuffer: Uint8Array, ledCount: number): void;
  sendNoteStates?(states: readonly NoteLedState[]): void;
  clear(): void;
}

export interface AudioTranscriptionOptions {
  quantizationGrid?: 'off' | '1/8' | '1/16' | '1/32';
  splitPivotMidi?: number;
  minDurationMs?: number;
  confidenceThreshold?: number;
  separatePianoStem?: boolean;
}

export interface IAudioTranscriber {
  readonly id: 'basic-pitch-web' | 'converter-service';
  isAvailable(): Promise<boolean>;
  transcribe(
    audioData: ArrayBuffer,
    fileName: string,
    options?: AudioTranscriptionOptions,
    onProgress?: (pct: number, stage: string) => void,
  ): Promise<SongDocument>;
}

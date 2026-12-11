import { midiToFrequencyHz } from '@lucekeys/music-core';
import type { MidiEvent } from '@lucekeys/shared-protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcousticMicTransport } from '../acousticMicTransport.js';

function makeSineBlock(freqHz: number, sampleRate: number, len = 1024, offsetSamples = 0): Float32Array {
  const buf = new Float32Array(len);
  const w = [1.0, 0.72, 0.48, 0.3];
  for (let i = 0; i < len; i++) {
    const t = (offsetSamples + i) / sampleRate;
    let val = 0;
    for (let h = 0; h < w.length; h++) {
      val += w[h]! * Math.sin(2 * Math.PI * (h + 1) * freqHz * t);
    }
    buf[i] = 0.22 * val;
  }
  return buf;
}

describe('AcousticMicTransport (Mode 3 navigateur)', () => {
  const origWindow = globalThis.window;
  const origNavigator = globalThis.navigator;
  const origAudioContext = globalThis.AudioContext;
  const origAudioWorkletNode = globalThis.AudioWorkletNode;

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true });
    Object.defineProperty(globalThis, 'navigator', { value: origNavigator, configurable: true });
    Object.defineProperty(globalThis, 'AudioContext', { value: origAudioContext, configurable: true });
    Object.defineProperty(globalThis, 'AudioWorkletNode', {
      value: origAudioWorkletNode,
      configurable: true,
    });
  });

  function setupBrowserMocks(getUserMediaImpl: (constraints: MediaStreamConstraints) => Promise<MediaStream>) {
    let capturedOnMessage: ((ev: MessageEvent<Float32Array>) => void) | null = null;
    const stopTrack = vi.fn();

    const fakeStream = {
      getAudioTracks: () => [{ onended: null, stop: stopTrack }],
      getTracks: () => [{ onended: null, stop: stopTrack }],
    } as unknown as MediaStream;

    const fakeGain = { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() };
    const fakeSource = { connect: vi.fn(), disconnect: vi.fn() };

    class FakeAudioContext {
      public readonly sampleRate = 48000;
      public state: AudioContextState = 'running';
      public destination = {};
      public audioWorklet = {
        addModule: vi.fn(async () => undefined),
      };
      public resume = vi.fn(async () => undefined);
      public close = vi.fn(async () => undefined);
      public createMediaStreamSource = vi.fn(() => fakeSource);
      public createGain = vi.fn(() => fakeGain);
    }

    class FakeAudioWorkletNode {
      public port = {
        set onmessage(fn: ((ev: MessageEvent<Float32Array>) => void) | null) {
          capturedOnMessage = fn;
        },
        get onmessage() {
          return capturedOnMessage;
        },
      };
      public connect = vi.fn();
      public disconnect = vi.fn();
    }

    Object.defineProperty(globalThis, 'window', {
      value: { isSecureContext: true, AudioContext: FakeAudioContext },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        mediaDevices: {
          getUserMedia: vi.fn(getUserMediaImpl),
          enumerateDevices: vi.fn(async () => [
            { kind: 'audioinput', deviceId: 'mic-1', label: 'Micro Tablette' },
          ]),
        },
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'AudioContext', {
      value: FakeAudioContext,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'AudioWorkletNode', {
      value: FakeAudioWorkletNode,
      configurable: true,
    });

    return {
      fakeStream,
      stopTrack,
      emitAudioChunk: (chunk: Float32Array) => {
        capturedOnMessage?.({ data: chunk } as MessageEvent<Float32Array>);
      },
    };
  }

  it('demande getUserMedia avec traitements DSP navigateur désactivés et relaie noteOn / noteOff', async () => {
    const getUserMediaSpy = vi.fn(async (_constraints: MediaStreamConstraints) => mocks.fakeStream);
    const mocks = setupBrowserMocks(getUserMediaSpy);

    const transport = new AcousticMicTransport();
    const events: MidiEvent[] = [];
    transport.onMidiEvent((ev) => events.push(ev));
    transport.setExpectedNotes([60]);

    await transport.start({ referenceA4Hz: 440 });

    expect(getUserMediaSpy).toHaveBeenCalledTimes(1);
    const callArg = getUserMediaSpy.mock.calls[0]?.[0];
    expect(callArg?.audio).toMatchObject({
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 1,
    });
    expect(transport.getState()).toBe('active');

    // Injecte ~130 ms de C4 (MIDI 60) via le port du AudioWorklet
    const f0 = midiToFrequencyHz(60, 440);
    for (let b = 0; b < 7; b++) {
      mocks.emitAudioChunk(makeSineBlock(f0, 48000, 1024, b * 1024));
    }

    expect(events.some((e) => e.type === 'noteOn' && e.note === 60)).toBe(true);

    // À l'arrêt, émet noteOff pour les notes actives et ferme les pistes
    transport.stop();
    expect(events.some((e) => e.type === 'noteOff' && e.note === 60)).toBe(true);
    expect(mocks.stopTrack).toHaveBeenCalledTimes(1);
    expect(transport.getState()).toBe('idle');
  });

  it('remonte un message français explicite si l accès micro est refusé (NotAllowedError)', async () => {
    setupBrowserMocks(async () => {
      throw new DOMException('Permission denied', 'NotAllowedError');
    });

    const transport = new AcousticMicTransport();
    await expect(transport.start()).rejects.toThrow(/Permissions-Policy: microphone=\(self\)/);
    expect(transport.getState()).toBe('error');
    expect(transport.getError()).toContain('Accès au micro refusé');
  });
});

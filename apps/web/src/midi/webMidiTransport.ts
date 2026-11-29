import type {
  IMidiTransport,
  MidiDeviceInfo,
  MidiEvent,
} from '@lucekeys/shared-protocol';

/**
 * Transport WebMIDI API natif (Chrome Desktop & Chrome Android).
 * Implémente `IMidiTransport` pour rester interchangeable avec le futur transport Mode 2 (ESP32 WS).
 */
export class WebMidiTransport implements IMidiTransport {
  public readonly kind = 'webmidi' as const;

  private midiAccess: MIDIAccess | null = null;
  private selectedInputId: string | null = null;
  private selectedOutputId: string | null = null;
  private eventListeners = new Set<(event: MidiEvent) => void>();
  private deviceListeners = new Set<() => void>();
  private boundInputs = new Map<string, MIDIInput>();

  public isSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
  }

  public async init(): Promise<void> {
    if (!this.isSupported()) {
      throw new Error("WebMIDI n'est pas disponible sur ce navigateur (utilisez Chrome/Edge).");
    }
    this.midiAccess = await navigator.requestMIDIAccess({ sysex: false });
    this.midiAccess.onstatechange = () => {
      this.rebindInputs();
      this.notifyDevicesChanged();
    };

    this.rebindInputs();
    this.notifyDevicesChanged();
  }

  public listInputs(): MidiDeviceInfo[] {
    if (!this.midiAccess) return [];
    const out: MidiDeviceInfo[] = [];
    for (const input of this.midiAccess.inputs.values()) {
      out.push({
        id: input.id,
        name: input.name || 'Clavier MIDI sans nom',
        manufacturer: input.manufacturer || undefined,
        direction: 'input',
        state: input.state === 'connected' ? 'connected' : 'disconnected',
      });
    }
    return out;
  }

  public listOutputs(): MidiDeviceInfo[] {
    if (!this.midiAccess) return [];
    const out: MidiDeviceInfo[] = [];
    for (const output of this.midiAccess.outputs.values()) {
      out.push({
        id: output.id,
        name: output.name || 'Sortie MIDI sans nom',
        manufacturer: output.manufacturer || undefined,
        direction: 'output',
        state: output.state === 'connected' ? 'connected' : 'disconnected',
      });
    }
    return out;
  }

  public selectInput(deviceId: string | null): void {
    this.selectedInputId = deviceId;
    this.rebindInputs();
  }

  public getSelectedInputId(): string | null {
    return this.selectedInputId;
  }

  public selectOutput(deviceId: string | null): void {
    this.selectedOutputId = deviceId;
  }

  public getSelectedOutputId(): string | null {
    return this.selectedOutputId;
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

  public sendNoteOn(note: number, velocity: number, channel = 0): void {
    const out = this.getActiveOutput();
    if (!out) return;
    out.send([0x90 | (channel & 0x0f), note & 0x7f, Math.max(1, Math.min(127, velocity))]);
  }

  public sendNoteOff(note: number, channel = 0): void {
    const out = this.getActiveOutput();
    if (!out) return;
    out.send([0x80 | (channel & 0x0f), note & 0x7f, 0]);
  }

  public sendControlChange(controller: number, value: number, channel = 0): void {
    const out = this.getActiveOutput();
    if (!out) return;
    out.send([0xb0 | (channel & 0x0f), controller & 0x7f, value & 0x7f]);
  }

  public dispose(): void {
    for (const input of this.boundInputs.values()) {
      input.onmidimessage = null;
    }
    this.boundInputs.clear();
    if (this.midiAccess) {
      this.midiAccess.onstatechange = null;
    }
    this.midiAccess = null;
  }

  private getActiveOutput(): MIDIOutput | null {
    if (!this.midiAccess || !this.selectedOutputId) return null;
    return this.midiAccess.outputs.get(this.selectedOutputId) ?? null;
  }

  private rebindInputs(): void {
    if (!this.midiAccess) return;
    for (const input of this.boundInputs.values()) {
      input.onmidimessage = null;
    }
    this.boundInputs.clear();

    // Par défaut (selectedInputId === null), écoute toutes les entrées MIDI connectées ("Auto")
    for (const input of this.midiAccess.inputs.values()) {
      if (this.selectedInputId === null || input.id === this.selectedInputId) {
        input.onmidimessage = (msg) => this.handleRawMessage(msg);
        this.boundInputs.set(input.id, input);
      }
    }
  }

  private handleRawMessage(msg: MIDIMessageEvent): void {
    const data = msg.data;
    if (!data || data.length < 2) return;

    const status = data[0]!;
    const command = status & 0xf0;
    const channel = status & 0x0f;
    const data1 = data[1]!;
    const data2 = data[2] ?? 0;
    const timestampMs = msg.timeStamp || performance.now();

    let event: MidiEvent | null = null;
    if (command === 0x90 && data2 > 0) {
      event = { type: 'noteOn', note: data1, velocity: data2, channel, timestampMs };
    } else if (command === 0x80 || (command === 0x90 && data2 === 0)) {
      event = { type: 'noteOff', note: data1, velocity: 0, channel, timestampMs };
    } else if (command === 0xb0) {
      event = {
        type: 'cc',
        note: 0,
        velocity: 0,
        channel,
        controller: data1,
        value: data2,
        timestampMs,
      };
    }

    if (event) {
      for (const listener of this.eventListeners) {
        listener(event);
      }
    }
  }

  private notifyDevicesChanged(): void {
    for (const l of this.deviceListeners) l();
  }
}

export const sharedWebMidiTransport = new WebMidiTransport();

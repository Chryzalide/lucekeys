/* global AudioWorkletProcessor, registerProcessor */

const CHUNK_SIZE = 1024;

class LuceKeysMicCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(CHUNK_SIZE);
    this.offset = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }
    const channel = input[0];
    if (!channel || channel.length === 0) {
      return true;
    }

    for (let i = 0; i < channel.length; i++) {
      this.buffer[this.offset++] = channel[i];
      if (this.offset >= CHUNK_SIZE) {
        const out = new Float32Array(this.buffer);
        this.port.postMessage(out, [out.buffer]);
        this.offset = 0;
      }
    }

    return true;
  }
}

registerProcessor('lucekeys-mic-capture', LuceKeysMicCaptureProcessor);

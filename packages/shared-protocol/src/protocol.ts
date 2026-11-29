import type { NoteLedRole, NoteLedState } from './transports.js';

export const WS_OPCODE = {
  FRAME_RGB_FULL: 0x01,
  FRAME_RGB_SPARSE: 0x02,
  NOTE_STATE_EVENT: 0x03,
  MIDI_UPSTREAM: 0x04,
  MIDI_DOWNSTREAM: 0x05,
  HEARTBEAT_SYNC: 0x06,
} as const;

export type WsOpcode = (typeof WS_OPCODE)[keyof typeof WS_OPCODE];

export const WS_HEADER_SIZE = 4;

export interface FrameHeader {
  opcode: number;
  seq: number;
  payloadLength: number;
}

const ROLE_TO_CODE: Record<NoteLedRole, number> = {
  expected_R: 1,
  expected_L: 2,
  user_hit: 3,
  user_wrong: 4,
  free: 5,
  guide: 6,
};

function writeHeader(view: DataView, opcode: number, seq: number, payloadLength: number): void {
  view.setUint8(0, opcode & 0xff);
  view.setUint8(1, seq & 0xff);
  view.setUint16(2, payloadLength & 0xffff, true);
}

export function decodeFrameHeader(packet: Uint8Array): FrameHeader {
  if (packet.byteLength < WS_HEADER_SIZE) {
    throw new Error(`Trame WS trop courte (${packet.byteLength} octets)`);
  }
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  return {
    opcode: view.getUint8(0),
    seq: view.getUint8(1),
    payloadLength: view.getUint16(2, true),
  };
}

/**
 * Opcode 0x01 : Trame complète RGB [4 + 3*N octets].
 * Pour 176 LEDs -> 532 octets (< 1 MTU Wi-Fi).
 */
export function encodeFullRgbFrame(
  rgbBuffer: Uint8Array,
  ledCount: number,
  seq = 0,
  targetBuffer?: Uint8Array,
): Uint8Array {
  const payloadLen = ledCount * 3;
  if (rgbBuffer.length < payloadLen) {
    throw new Error(`Buffer RGB insuffisant (${rgbBuffer.length} < ${payloadLen})`);
  }
  const out = targetBuffer && targetBuffer.length >= WS_HEADER_SIZE + payloadLen
    ? targetBuffer.subarray(0, WS_HEADER_SIZE + payloadLen)
    : new Uint8Array(WS_HEADER_SIZE + payloadLen);

  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  writeHeader(view, WS_OPCODE.FRAME_RGB_FULL, seq, payloadLen);
  out.set(rgbBuffer.subarray(0, payloadLen), WS_HEADER_SIZE);
  return out;
}

export interface SparseLedPixel {
  index: number;
  r: number;
  g: number;
  b: number;
}

/**
 * Opcode 0x02 : Mise à jour différentielle des LEDs modifiées [4 + 1 + 4*K octets].
 */
export function encodeSparseRgbFrame(pixels: readonly SparseLedPixel[], seq = 0): Uint8Array {
  const count = Math.min(255, pixels.length);
  const payloadLen = 1 + count * 4;
  const out = new Uint8Array(WS_HEADER_SIZE + payloadLen);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  writeHeader(view, WS_OPCODE.FRAME_RGB_SPARSE, seq, payloadLen);
  out[WS_HEADER_SIZE] = count;

  for (let i = 0; i < count; i++) {
    const p = pixels[i]!;
    const offset = WS_HEADER_SIZE + 1 + i * 4;
    out[offset] = p.index & 0xff;
    out[offset + 1] = p.r & 0xff;
    out[offset + 2] = p.g & 0xff;
    out[offset + 3] = p.b & 0xff;
  }
  return out;
}

/**
 * Opcode 0x03 : État sémantique des notes actives pour rendu 120 Hz sur ESP32 [4 + 6*M octets].
 */
export function encodeNoteStateFrame(states: readonly NoteLedState[], seq = 0): Uint8Array {
  const payloadLen = states.length * 6;
  const out = new Uint8Array(WS_HEADER_SIZE + payloadLen);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  writeHeader(view, WS_OPCODE.NOTE_STATE_EVENT, seq, payloadLen);

  for (let i = 0; i < states.length; i++) {
    const st = states[i]!;
    const offset = WS_HEADER_SIZE + i * 6;
    out[offset] = st.midi & 0x7f;
    out[offset + 1] = ROLE_TO_CODE[st.role];
    out[offset + 2] = st.color.r & 0xff;
    out[offset + 3] = st.color.g & 0xff;
    out[offset + 4] = st.color.b & 0xff;
    out[offset + 5] = st.isBlackKey ? 1 : 0;
  }
  return out;
}

/**
 * Opcode 0x05 : Commande MIDI envoyée vers l'ESP32 pour sortie USB-OTG (Mode 2).
 */
export function encodeMidiDownstreamFrame(
  status: number,
  data1: number,
  data2: number,
  seq = 0,
): Uint8Array {
  const out = new Uint8Array(WS_HEADER_SIZE + 3);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  writeHeader(view, WS_OPCODE.MIDI_DOWNSTREAM, seq, 3);
  out[4] = status & 0xff;
  out[5] = data1 & 0x7f;
  out[6] = data2 & 0x7f;
  return out;
}

export interface MidiUpstreamPacket {
  relTimeMs: number;
  status: number;
  data1: number;
  data2: number;
}

/**
 * Opcode 0x04 : Décodage d'un événement MIDI capté sur l'USB OTG de l'ESP32.
 */
export function decodeMidiUpstreamFrame(packet: Uint8Array): MidiUpstreamPacket {
  const header = decodeFrameHeader(packet);
  if (header.opcode !== WS_OPCODE.MIDI_UPSTREAM || header.payloadLength < 7) {
    throw new Error('Trame MIDI_UPSTREAM invalide');
  }
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  return {
    relTimeMs: view.getUint32(WS_HEADER_SIZE, true),
    status: view.getUint8(WS_HEADER_SIZE + 4),
    data1: view.getUint8(WS_HEADER_SIZE + 5),
    data2: view.getUint8(WS_HEADER_SIZE + 6),
  };
}

/**
 * Opcode 0x06 : Keepalive watchdog & mesure RTT [4 + 8 octets].
 */
export function encodeHeartbeatFrame(clientTsMs: number, serverTsMs = 0, seq = 0): Uint8Array {
  const out = new Uint8Array(WS_HEADER_SIZE + 8);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  writeHeader(view, WS_OPCODE.HEARTBEAT_SYNC, seq, 8);
  view.setUint32(WS_HEADER_SIZE, clientTsMs >>> 0, true);
  view.setUint32(WS_HEADER_SIZE + 4, serverTsMs >>> 0, true);
  return out;
}

export interface HeartbeatPacket {
  seq: number;
  clientTsMs: number;
  serverTsMs: number;
}

/**
 * Opcode 0x06 : Décodage de l'écho HEARTBEAT_SYNC pour mesure RTT.
 */
export function decodeHeartbeatFrame(packet: Uint8Array): HeartbeatPacket {
  const header = decodeFrameHeader(packet);
  if (
    header.opcode !== WS_OPCODE.HEARTBEAT_SYNC ||
    header.payloadLength < 8 ||
    packet.byteLength < WS_HEADER_SIZE + 8
  ) {
    throw new Error('Trame HEARTBEAT_SYNC invalide');
  }
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  return {
    seq: header.seq,
    clientTsMs: view.getUint32(WS_HEADER_SIZE, true),
    serverTsMs: view.getUint32(WS_HEADER_SIZE + 4, true),
  };
}

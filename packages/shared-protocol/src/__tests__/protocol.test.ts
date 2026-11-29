import { describe, expect, it } from 'vitest';
import {
  parseEsp32Status,
} from '../hardware-profile.js';
import {
  WS_OPCODE,
  decodeFrameHeader,
  decodeHeartbeatFrame,
  decodeMidiUpstreamFrame,
  encodeFullRgbFrame,
  encodeHeartbeatFrame,
  encodeMidiDownstreamFrame,
  encodeNoteStateFrame,
  encodeSparseRgbFrame,
} from '../protocol.js';

describe('protocole binaire WebSocket App <-> ESP32-S3', () => {
  it('encode FRAME_RGB_FULL pour 176 LEDs sous 1 MTU Wi-Fi', () => {
    const rgb = new Uint8Array(176 * 3);
    rgb[0] = 34;
    rgb[1] = 211;
    rgb[2] = 238;

    const packet = encodeFullRgbFrame(rgb, 176, 42);
    expect(packet.byteLength).toBe(4 + 176 * 3);
    expect(packet.byteLength).toBeLessThanOrEqual(1460);

    const header = decodeFrameHeader(packet);
    expect(header).toEqual({
      opcode: WS_OPCODE.FRAME_RGB_FULL,
      seq: 42,
      payloadLength: 528,
    });
    expect(packet[4]).toBe(34);
    expect(packet[5]).toBe(211);
    expect(packet[6]).toBe(238);
  });

  it('encode FRAME_RGB_SPARSE correctement', () => {
    const packet = encodeSparseRgbFrame(
      [
        { index: 12, r: 255, g: 0, b: 128 },
        { index: 13, r: 10, g: 20, b: 30 },
      ],
      7,
    );
    const header = decodeFrameHeader(packet);
    expect(header.opcode).toBe(WS_OPCODE.FRAME_RGB_SPARSE);
    expect(header.seq).toBe(7);
    expect(header.payloadLength).toBe(9);
    expect(packet[4]).toBe(2);
    expect(packet[5]).toBe(12);
    expect(packet[9]).toBe(13);
  });

  it('encode NOTE_STATE_EVENT et HEARTBEAT_SYNC et MIDI_DOWNSTREAM', () => {
    const noteFrame = encodeNoteStateFrame(
      [{ midi: 60, role: 'expected_R', color: { r: 34, g: 211, b: 238 }, isBlackKey: false }],
      3,
    );
    const noteHeader = decodeFrameHeader(noteFrame);
    expect(noteHeader.opcode).toBe(WS_OPCODE.NOTE_STATE_EVENT);
    expect(noteHeader.payloadLength).toBe(6);
    expect(noteFrame[4]).toBe(60);

    const hb = encodeHeartbeatFrame(123456, 789, 9);
    const hbHeader = decodeFrameHeader(hb);
    expect(hbHeader.opcode).toBe(WS_OPCODE.HEARTBEAT_SYNC);
    expect(hbHeader.payloadLength).toBe(8);

    const down = encodeMidiDownstreamFrame(0x90, 60, 100, 1);
    expect(decodeFrameHeader(down).opcode).toBe(WS_OPCODE.MIDI_DOWNSTREAM);
    expect(down[4]).toBe(0x90);
    expect(down[5]).toBe(60);
    expect(down[6]).toBe(100);
  });

  it('décode MIDI_UPSTREAM émis par ESP32 USB-OTG', () => {
    const packet = new Uint8Array(4 + 7);
    const view = new DataView(packet.buffer);
    view.setUint8(0, WS_OPCODE.MIDI_UPSTREAM);
    view.setUint8(1, 5);
    view.setUint16(2, 7, true);
    view.setUint32(4, 98765, true);
    view.setUint8(8, 0x90);
    view.setUint8(9, 64);
    view.setUint8(10, 95);

    const decoded = decodeMidiUpstreamFrame(packet);
    expect(decoded).toEqual({
      relTimeMs: 98765,
      status: 0x90,
      data1: 64,
      data2: 95,
    });
  });

  it('décode HEARTBEAT_SYNC et rejette les trames invalides', () => {
    const hb = encodeHeartbeatFrame(123456, 7890, 17);
    expect(decodeHeartbeatFrame(hb)).toEqual({
      seq: 17,
      clientTsMs: 123456,
      serverTsMs: 7890,
    });

    const wrongOpcode = encodeFullRgbFrame(new Uint8Array(12), 4, 1);
    expect(() => decodeHeartbeatFrame(wrongOpcode)).toThrow();
    expect(() => decodeHeartbeatFrame(hb.subarray(0, 8))).toThrow();
  });

  it('valide Esp32StatusSchema et rejette broche/courant hors bornes', () => {
    const valid = parseEsp32Status({
      firmwareVersion: '0.2.0',
      boardModel: 'ESP32-S3-DevKitC-1 N16R8',
      ip: '192.168.1.42',
      mdnsHost: 'piano-startone.local',
      rssi: -58,
      uptimeMs: 12000,
      freeHeapBytes: 180000,
      freePsramBytes: 8100000,
      activePartition: 'ota_0',
      otaRollbackPending: false,
      mode: 'bridge',
      wsClients: 1,
      estimatedCurrentMa: 310.5,
      maxCurrentMa: 850,
      maxBrightnessPct: 35,
      watchdogActive: false,
      dataPin: 4,
    });
    expect(valid.dataPin).toBe(4);

    expect(() =>
      parseEsp32Status({
        ...valid,
        dataPin: 35,
      }),
    ).toThrow();

    expect(() =>
      parseEsp32Status({
        ...valid,
        maxCurrentMa: 1500,
      }),
    ).toThrow();
  });
});

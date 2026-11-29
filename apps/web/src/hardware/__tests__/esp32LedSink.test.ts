import {
  WS_OPCODE,
  decodeFrameHeader,
  encodeHeartbeatFrame,
} from '@lucekeys/shared-protocol';
import { describe, expect, it, vi } from 'vitest';
import { buildEsp32HttpUrl, buildEsp32WsUrl, normalizeEsp32Host } from '../esp32Client.js';
import { Esp32LedSink, type WebSocketLike } from '../esp32LedSink.js';

class MockWebSocket implements WebSocketLike {
  public readyState = 0;
  public bufferedAmount = 0;
  public binaryType: BinaryType = 'arraybuffer';
  public onopen: ((ev: Event) => void) | null = null;
  public onclose: ((ev: CloseEvent) => void) | null = null;
  public onerror: ((ev: Event) => void) | null = null;
  public onmessage: ((ev: MessageEvent) => void) | null = null;
  public sent: Uint8Array[] = [];

  public send(data: ArrayBufferLike | ArrayBufferView | Blob | string): void {
    if (ArrayBuffer.isView(data)) {
      this.sent.push(new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)));
    }
  }

  public close(): void {
    this.readyState = 3;
    this.onclose?.({} as CloseEvent);
  }

  public triggerOpen(): void {
    this.readyState = 1;
    this.onopen?.({} as Event);
  }

  public triggerMessage(bytes: Uint8Array): void {
    this.onmessage?.({ data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) } as MessageEvent);
  }
}

describe('Esp32Client URL helpers', () => {
  it('normalise hôtes mDNS et IP locales', () => {
    expect(normalizeEsp32Host('http://piano-startone.local/')).toBe('piano-startone.local');
    expect(normalizeEsp32Host('ws://192.168.1.42/ws')).toBe('192.168.1.42');
    expect(buildEsp32HttpUrl('192.168.1.42', '/api/status')).toBe('http://192.168.1.42/api/status');
    expect(buildEsp32WsUrl('piano-yamaha.local')).toBe('ws://piano-yamaha.local/ws');
  });
});

describe('Esp32LedSink WebSocket binaire', () => {
  it('envoie FRAME_RGB_FULL puis FRAME_RGB_SPARSE et ignore les frames identiques', () => {
    vi.useFakeTimers();
    let mockWs: MockWebSocket | null = null;
    const sink = new Esp32LedSink(() => {
      mockWs = new MockWebSocket();
      return mockWs;
    });

    sink.connect('piano-startone.local', false);
    expect(mockWs).not.toBeNull();
    mockWs!.triggerOpen();

    // 1 paquet initial = HEARTBEAT_SYNC
    expect(mockWs!.sent.length).toBe(1);
    expect(decodeFrameHeader(mockWs!.sent[0]!).opcode).toBe(WS_OPCODE.HEARTBEAT_SYNC);

    const rgb = new Uint8Array(122 * 3);
    rgb[0] = 34;
    rgb[1] = 211;
    rgb[2] = 238;

    // 1re trame LED => FRAME_RGB_FULL (0x01)
    sink.sendFullFrame(rgb, 122);
    expect(mockWs!.sent.length).toBe(2);
    expect(decodeFrameHeader(mockWs!.sent[1]!).opcode).toBe(WS_OPCODE.FRAME_RGB_FULL);

    // Trame identique => ignorée
    vi.advanceTimersByTime(20);
    sink.sendFullFrame(rgb, 122);
    expect(mockWs!.sent.length).toBe(2);

    // Changement de 2 LEDs => FRAME_RGB_SPARSE (0x02)
    vi.advanceTimersByTime(20);
    rgb[30] = 250;
    rgb[31] = 100;
    rgb[32] = 10;
    sink.sendFullFrame(rgb, 122);
    expect(mockWs!.sent.length).toBe(3);
    expect(decodeFrameHeader(mockWs!.sent[2]!).opcode).toBe(WS_OPCODE.FRAME_RGB_SPARSE);

    // Pause pendant calibration => aucun envoi
    sink.setStreamingPaused(true);
    vi.advanceTimersByTime(20);
    rgb[60] = 255;
    sink.sendFullFrame(rgb, 122);
    expect(mockWs!.sent.length).toBe(3);

    sink.disconnect();
    vi.useRealTimers();
  });

  it('calcule le RTT sur écho HEARTBEAT_SYNC', () => {
    vi.useFakeTimers();
    let mockWs: MockWebSocket | null = null;
    const sink = new Esp32LedSink(() => {
      mockWs = new MockWebSocket();
      return mockWs;
    });

    sink.connect('192.168.1.50', false);
    mockWs!.triggerOpen();

    const sentHb = mockWs!.sent[0]!;
    const view = new DataView(sentHb.buffer, sentHb.byteOffset, sentHb.byteLength);
    const clientTs = view.getUint32(4, true);

    vi.advanceTimersByTime(14);
    mockWs!.triggerMessage(encodeHeartbeatFrame(clientTs, 500, 1));

    expect(sink.getSnapshot().rttMs).toBe(14);
    sink.disconnect();
    vi.useRealTimers();
  });
});

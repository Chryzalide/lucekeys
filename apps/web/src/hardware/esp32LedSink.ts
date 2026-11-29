import {
  WS_HEADER_SIZE,
  decodeHeartbeatFrame,
  encodeFullRgbFrame,
  encodeHeartbeatFrame,
  encodeSparseRgbFrame,
  type ILedSink,
  type SparseLedPixel,
} from '@lucekeys/shared-protocol';
import { buildEsp32WsUrl, normalizeEsp32Host } from './esp32Client.js';

export type Esp32ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface Esp32SinkSnapshot {
  connectionState: Esp32ConnectionState;
  rttMs: number | null;
  error: string | null;
  host: string | null;
}

export interface WebSocketLike {
  readonly readyState: number;
  readonly bufferedAmount: number;
  binaryType: BinaryType;
  onopen: ((ev: Event) => void) | null;
  onclose: ((ev: CloseEvent) => void) | null;
  onerror: ((ev: Event) => void) | null;
  onmessage: ((ev: MessageEvent) => void) | null;
  send(data: ArrayBufferLike | ArrayBufferView | Blob | string): void;
  close(code?: number, reason?: string): void;
}

const WS_OPEN = 1;
const MAX_LEDS = 300;
const SPARSE_THRESHOLD = 24;
const MIN_FRAME_INTERVAL_MS = 15;
const HEARTBEAT_INTERVAL_MS = 1000;
const MAX_BUFFERED_BYTES = 4096;

export class Esp32LedSink implements ILedSink {
  public readonly kind = 'esp32-ws' as const;

  private readonly wsFactory: (url: string) => WebSocketLike;
  private ws: WebSocketLike | null = null;
  private host: string | null = null;
  private autoReconnect = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof globalThis.setInterval> | null = null;

  private connectionState: Esp32ConnectionState = 'disconnected';
  private rttMs: number | null = null;
  private lastError: string | null = null;
  private streamingPaused = false;

  private seq = 0;
  private lastSendPerfMs = 0;
  private hasSentInitialFrame = false;
  private lastLedCount = 0;

  private readonly txFullBuffer = new Uint8Array(WS_HEADER_SIZE + MAX_LEDS * 3);
  private readonly prevRgb = new Uint8Array(MAX_LEDS * 3);
  private readonly sparseScratch: SparseLedPixel[] = [];
  private readonly listeners = new Set<(snap: Esp32SinkSnapshot) => void>();

  constructor(wsFactory?: (url: string) => WebSocketLike) {
    this.wsFactory = wsFactory ?? ((url) => new WebSocket(url));
  }

  public onStateChange(listener: (snap: Esp32SinkSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): Esp32SinkSnapshot {
    return {
      connectionState: this.connectionState,
      rttMs: this.rttMs,
      error: this.lastError,
      host: this.host,
    };
  }

  public isConnected(): boolean {
    return this.connectionState === 'connected' && this.ws !== null && this.ws.readyState === WS_OPEN;
  }

  public setStreamingPaused(paused: boolean): void {
    this.streamingPaused = paused;
  }

  public connect(rawHost: string, autoReconnect = true): void {
    const cleanHost = normalizeEsp32Host(rawHost);
    if (!cleanHost) {
      this.connectionState = 'error';
      this.lastError = 'Adresse ESP32 invalide ou vide.';
      this.notify();
      return;
    }

    this.clearTimers();
    this.closeSocketOnly();

    this.host = cleanHost;
    this.autoReconnect = autoReconnect;
    this.reconnectAttempts = 0;
    this.lastError = null;
    this.openSocket();
  }

  public disconnect(): void {
    this.autoReconnect = false;
    this.clearTimers();
    if (this.isConnected()) {
      this.clear();
    }
    this.closeSocketOnly();
    this.connectionState = 'disconnected';
    this.rttMs = null;
    this.lastError = null;
    this.hasSentInitialFrame = false;
    this.notify();
  }

  public sendFullFrame(rgbBuffer: Uint8Array, ledCount: number): void {
    if (this.streamingPaused || !this.isConnected() || !this.ws) {
      return;
    }
    if (this.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      return;
    }

    const now = performance.now();
    if (this.hasSentInitialFrame && now - this.lastSendPerfMs < MIN_FRAME_INTERVAL_MS) {
      return;
    }

    const safeCount = Math.max(0, Math.min(MAX_LEDS, ledCount));
    if (safeCount === 0) return;

    if (!this.hasSentInitialFrame || safeCount !== this.lastLedCount) {
      const pkt = encodeFullRgbFrame(rgbBuffer, safeCount, this.nextSeq(), this.txFullBuffer);
      this.ws.send(pkt);
      this.prevRgb.set(rgbBuffer.subarray(0, safeCount * 3));
      this.hasSentInitialFrame = true;
      this.lastLedCount = safeCount;
      this.lastSendPerfMs = now;
      return;
    }

    // Détection différentielle pour basculer sur FRAME_RGB_SPARSE (0x02)
    this.sparseScratch.length = 0;
    let canUseSparse = true;

    for (let i = 0; i < safeCount; i++) {
      const off = i * 3;
      const r = rgbBuffer[off] ?? 0;
      const g = rgbBuffer[off + 1] ?? 0;
      const b = rgbBuffer[off + 2] ?? 0;
      if (
        r !== this.prevRgb[off] ||
        g !== this.prevRgb[off + 1] ||
        b !== this.prevRgb[off + 2]
      ) {
        if (i > 255 || this.sparseScratch.length >= SPARSE_THRESHOLD) {
          canUseSparse = false;
          break;
        }
        this.sparseScratch.push({ index: i, r, g, b });
      }
    }

    if (canUseSparse && this.sparseScratch.length === 0) {
      return;
    }

    if (canUseSparse && this.sparseScratch.length > 0) {
      const pkt = encodeSparseRgbFrame(this.sparseScratch, this.nextSeq());
      this.ws.send(pkt);
    } else {
      const pkt = encodeFullRgbFrame(rgbBuffer, safeCount, this.nextSeq(), this.txFullBuffer);
      this.ws.send(pkt);
    }

    this.prevRgb.set(rgbBuffer.subarray(0, safeCount * 3));
    this.lastSendPerfMs = now;
  }

  public clear(): void {
    if (!this.ws || this.ws.readyState !== WS_OPEN) {
      return;
    }
    const count = this.lastLedCount > 0 ? this.lastLedCount : 176;
    this.prevRgb.fill(0, 0, count * 3);
    const pkt = encodeFullRgbFrame(this.prevRgb, count, this.nextSeq(), this.txFullBuffer);
    this.ws.send(pkt);
    this.hasSentInitialFrame = true;
  }

  private openSocket(): void {
    if (!this.host) return;
    this.connectionState = 'connecting';
    this.hasSentInitialFrame = false;
    this.notify();

    let socket: WebSocketLike;
    try {
      socket = this.wsFactory(buildEsp32WsUrl(this.host));
    } catch (err) {
      this.connectionState = 'error';
      this.lastError = err instanceof Error ? err.message : 'Impossible d’ouvrir le WebSocket ESP32';
      this.notify();
      this.scheduleReconnect();
      return;
    }

    socket.binaryType = 'arraybuffer';
    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket) return;
      this.connectionState = 'connected';
      this.reconnectAttempts = 0;
      this.lastError = null;
      this.startHeartbeat();
      this.sendHeartbeatNow();
      this.notify();
    };

    socket.onmessage = (ev) => {
      if (this.ws !== socket) return;
      this.handleMessage(ev.data);
    };

    socket.onerror = () => {
      if (this.ws !== socket) return;
      this.lastError = `Connexion WebSocket impossible vers ${this.host}`;
      if (this.connectionState !== 'connected') {
        this.connectionState = 'error';
        this.notify();
      }
    };

    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.stopHeartbeat();
      if (this.autoReconnect) {
        this.connectionState = 'connecting';
        this.notify();
        this.scheduleReconnect();
      } else {
        this.connectionState = 'disconnected';
        this.notify();
      }
    };
  }

  private handleMessage(data: unknown): void {
    let bytes: Uint8Array | null = null;
    if (data instanceof ArrayBuffer) {
      bytes = new Uint8Array(data);
    } else if (ArrayBuffer.isView(data)) {
      bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    }
    if (!bytes || bytes.byteLength < WS_HEADER_SIZE) {
      return;
    }

    try {
      const hb = decodeHeartbeatFrame(bytes);
      const now = Math.floor(performance.now());
      const sampleRtt = Math.max(0, now - hb.clientTsMs);
      if (sampleRtt < 5000) {
        this.rttMs =
          this.rttMs === null ? sampleRtt : Math.round(this.rttMs * 0.7 + sampleRtt * 0.3);
        this.notify();
      }
    } catch {
      // Ignore d'autres opcodes pour le moment (Mode 2 Phase 4)
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = globalThis.setInterval(() => {
      this.sendHeartbeatNow();
    }, HEARTBEAT_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      globalThis.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private sendHeartbeatNow(): void {
    if (!this.isConnected() || !this.ws) return;
    const ts = Math.floor(performance.now()) >>> 0;
    this.ws.send(encodeHeartbeatFrame(ts, 0, this.nextSeq()));
  }

  private scheduleReconnect(): void {
    if (!this.autoReconnect || this.reconnectTimer !== null) return;
    const delayMs = Math.min(8000, 1000 * Math.pow(2, this.reconnectAttempts));
    this.reconnectAttempts++;
    this.reconnectTimer = globalThis.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.autoReconnect) {
        this.openSocket();
      }
    }, delayMs);
  }

  private clearTimers(): void {
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      globalThis.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private closeSocketOnly(): void {
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      old.onopen = null;
      old.onclose = null;
      old.onerror = null;
      old.onmessage = null;
      try {
        old.close();
      } catch {
        // Ignorer fermeture déjà fermée
      }
    }
  }

  private nextSeq(): number {
    const cur = this.seq;
    this.seq = (this.seq + 1) & 0xff;
    return cur;
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const l of this.listeners) {
      l(snap);
    }
  }
}

export const sharedEsp32LedSink = new Esp32LedSink();

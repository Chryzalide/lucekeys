import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  buildEsp32HttpUrl,
  buildEsp32WsUrl,
  fetchEsp32Status,
  normalizeEsp32Host,
} from '../esp32Client.js';

describe('esp32Client (LNA & URL helpers)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalise proprement les hôtes mDNS et IP locales', () => {
    expect(normalizeEsp32Host(' http://piano-startone.local/ ')).toBe('piano-startone.local');
    expect(normalizeEsp32Host('ws://192.168.1.42/ws')).toBe('192.168.1.42');
    expect(normalizeEsp32Host('https://piano-yamaha.local/api/status')).toBe('piano-yamaha.local');
    expect(buildEsp32HttpUrl('http://192.168.1.42/', 'api/status')).toBe(
      'http://192.168.1.42/api/status',
    );
    expect(buildEsp32WsUrl('piano-startone.local')).toBe('ws://piano-startone.local/ws');
  });

  it('passe targetAddressSpace: "local" lors des requêtes fetch vers l ESP32', async () => {
    const validStatus = {
      firmwareVersion: '0.2.0',
      boardModel: 'ESP32-S3-DevKitC-1 N16R8',
      ip: '192.168.1.42',
      mdnsHost: 'piano-startone.local',
      rssi: -52,
      uptimeMs: 12000,
      freeHeapBytes: 180000,
      freePsramBytes: 8000000,
      activePartition: 'ota_0',
      otaRollbackPending: false,
      mode: 'bridge',
      wsClients: 1,
      estimatedCurrentMa: 145,
      maxCurrentMa: 850,
      maxBrightnessPct: 35,
      watchdogActive: false,
      dataPin: 4,
    };

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify(validStatus), { status: 200 }));

    const result = await fetchEsp32Status('192.168.1.42');
    expect(result.ip).toBe('192.168.1.42');
    expect(result.dataPin).toBe(4);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0]!;
    expect(calledUrl).toBe('http://192.168.1.42/api/status');
    expect((calledInit as RequestInit & { targetAddressSpace?: string }).targetAddressSpace).toBe(
      'local',
    );
  });
});

import {
  parseEsp32Status,
  parseHardwareProfile,
  type CalibratePreviewRequest,
  type Esp32Status,
  type HardwareProfile,
} from '@lucekeys/shared-protocol';

/**
 * Normalise une saisie utilisateur ("http://piano-startone.local/", "ws://192.168.1.42/ws")
 * en hôte nu ("piano-startone.local" ou "192.168.1.42").
 */
export function normalizeEsp32Host(rawHost: string): string {
  return rawHost
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^wss?:\/\//i, '')
    .replace(/\/.*$/, '')
    .trim();
}

export function buildEsp32HttpUrl(host: string, path: string): string {
  const cleanHost = normalizeEsp32Host(host);
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `http://${cleanHost}${cleanPath}`;
}

export function buildEsp32WsUrl(host: string): string {
  const cleanHost = normalizeEsp32Host(host);
  return `ws://${cleanHost}/ws`;
}

type RequestInitWithLna = RequestInit & {
  targetAddressSpace?: 'local' | 'private' | 'public';
};

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  const requestInit: RequestInitWithLna = {
    ...init,
    signal: controller.signal,
    targetAddressSpace: 'local',
  };
  try {
    const res = await fetch(url, requestInit);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} (${res.statusText || 'Erreur ESP32'})`);
    }
    return await res.json();
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(
        `Délai dépassé (${timeoutMs} ms) — vérifiez le Wi-Fi et la permission réseau local.`,
        { cause: err },
      );
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function fetchEsp32Status(host: string, timeoutMs = 4000): Promise<Esp32Status> {
  const data = await fetchJsonWithTimeout(
    buildEsp32HttpUrl(host, '/api/status'),
    { method: 'GET' },
    timeoutMs,
  );
  return parseEsp32Status(data);
}

export async function fetchEsp32Profile(host: string, timeoutMs = 4000): Promise<HardwareProfile> {
  const data = await fetchJsonWithTimeout(
    buildEsp32HttpUrl(host, '/api/profile'),
    { method: 'GET' },
    timeoutMs,
  );
  return parseHardwareProfile(data);
}

export async function pushEsp32Profile(
  host: string,
  profile: HardwareProfile,
  timeoutMs = 5000,
): Promise<HardwareProfile> {
  const safe = parseHardwareProfile(profile);
  const data = await fetchJsonWithTimeout(
    buildEsp32HttpUrl(host, '/api/profile'),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(safe),
    },
    timeoutMs,
  );
  return parseHardwareProfile(data);
}

export async function sendCalibrationPreview(
  host: string,
  req: CalibratePreviewRequest,
  timeoutMs = 2500,
): Promise<void> {
  await fetchJsonWithTimeout(
    buildEsp32HttpUrl(host, '/api/calibrate/preview'),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    },
    timeoutMs,
  );
}

export function uploadEsp32Ota(
  host: string,
  firmware: File | Uint8Array,
  onProgress?: (pct: number) => void,
): Promise<{ ok: boolean; rebooting?: boolean }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', buildEsp32HttpUrl(host, '/api/ota'), true);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.timeout = 120000;

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0 && onProgress) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as {
          ok?: boolean;
          rebooting?: boolean;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.ok) {
          resolve({ ok: true, rebooting: parsed.rebooting });
        } else {
          reject(new Error(parsed.error || `Échec OTA HTTP ${xhr.status}`));
        }
      } catch {
        reject(new Error(`Réponse OTA invalide (HTTP ${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Connexion interrompue pendant le transfert OTA'));
    };

    xhr.ontimeout = () => {
      reject(new Error('Délai OTA dépassé (120 s)'));
    };

    if (firmware instanceof Uint8Array) {
      const copy = new Uint8Array(firmware);
      xhr.send(new Blob([copy], { type: 'application/octet-stream' }));
    } else {
      xhr.send(firmware);
    }
  });
}

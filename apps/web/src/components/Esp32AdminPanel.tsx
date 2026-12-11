import { useEffect, useState, type ChangeEvent } from 'react';
import {
  HARD_MAX_BRIGHTNESS_PCT,
  HARD_MAX_CURRENT_MA,
  type HardwareProfile,
} from '@lucekeys/shared-protocol';
import {
  Activity,
  Cpu,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  UploadCloud,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  fetchEsp32Status,
  normalizeEsp32Host,
  pushEsp32Profile,
  uploadEsp32Ota,
} from '../hardware/esp32Client.js';
import { sharedEsp32LedSink } from '../hardware/esp32LedSink.js';
import { selectActiveProfile, useAppStore } from '../store/useAppStore.js';
import { CalibrationWizard } from './CalibrationWizard.js';

export function Esp32AdminPanel() {
  const activeProfile = useAppStore(selectActiveProfile);
  const updateProfile = useAppStore((s) => s.updateProfile);

  const esp32ConnectionState = useAppStore((s) => s.esp32ConnectionState);
  const esp32RttMs = useAppStore((s) => s.esp32RttMs);
  const esp32Error = useAppStore((s) => s.esp32Error);
  const esp32Status = useAppStore((s) => s.esp32Status);
  const esp32AutoConnect = useAppStore((s) => s.esp32AutoConnect);
  const setEsp32State = useAppStore((s) => s.setEsp32State);

  const [mdnsHost, setMdnsHost] = useState(activeProfile.mdnsHost);
  const [fallbackIp, setFallbackIp] = useState(activeProfile.fallbackIp ?? '');
  const [maxCurrentMa, setMaxCurrentMa] = useState(activeProfile.maxCurrentMa);
  const [maxBrightnessPct, setMaxBrightnessPct] = useState(activeProfile.maxBrightnessPct);

  const [statusLoading, setStatusLoading] = useState(false);
  const [otaFile, setOtaFile] = useState<File | null>(null);
  const [otaProgress, setOtaProgress] = useState<number | null>(null);
  const [otaMessage, setOtaMessage] = useState<string | null>(null);
  const [otaError, setOtaError] = useState<string | null>(null);
  const [panelMsg, setPanelMsg] = useState<string | null>(null);

  useEffect(() => {
    setMdnsHost(activeProfile.mdnsHost);
    setFallbackIp(activeProfile.fallbackIp ?? '');
    setMaxCurrentMa(activeProfile.maxCurrentMa);
    setMaxBrightnessPct(activeProfile.maxBrightnessPct);
  }, [activeProfile]);

  const effectiveHost = normalizeEsp32Host(fallbackIp) || normalizeEsp32Host(mdnsHost);

  const saveAndBuildProfile = async (override?: HardwareProfile): Promise<HardwareProfile> => {
    const base = override ?? activeProfile;
    const next: HardwareProfile = {
      ...base,
      mdnsHost: normalizeEsp32Host(mdnsHost) || base.mdnsHost,
      fallbackIp: normalizeEsp32Host(fallbackIp) || undefined,
      maxCurrentMa: Math.max(200, Math.min(HARD_MAX_CURRENT_MA, maxCurrentMa)),
      maxBrightnessPct: Math.max(5, Math.min(HARD_MAX_BRIGHTNESS_PCT, maxBrightnessPct)),
    };
    await updateProfile(next);
    if (effectiveHost && (esp32ConnectionState === 'connected' || esp32Status !== null)) {
      await pushEsp32Profile(effectiveHost, next);
    }
    return next;
  };

  const handleConnect = async () => {
    setPanelMsg(null);
    const saved = await saveAndBuildProfile();
    const target = normalizeEsp32Host(saved.fallbackIp ?? '') || normalizeEsp32Host(saved.mdnsHost);
    sharedEsp32LedSink.connect(target, true);
    void refreshStatus(target);
  };

  const handleDisconnect = () => {
    sharedEsp32LedSink.disconnect();
    setEsp32State({ esp32Status: null });
  };

  const refreshStatus = async (hostOverride?: string) => {
    const target = hostOverride || effectiveHost;
    if (!target) return;
    setStatusLoading(true);
    try {
      const status = await fetchEsp32Status(target);
      setEsp32State({ esp32Status: status, esp32Error: null });
    } catch (err) {
      setEsp32State({
        esp32Error: err instanceof Error ? err.message : 'Statut ESP32 indisponible',
      });
    } finally {
      setStatusLoading(false);
    }
  };

  const handleSavePower = async () => {
    setPanelMsg(null);
    try {
      await saveAndBuildProfile();
      setPanelMsg('Paramètres réseau & sécurité 5V sauvegardés.');
    } catch (err) {
      setEsp32State({
        esp32Error: err instanceof Error ? err.message : 'Erreur synchronisation profil ESP32',
      });
    }
  };

  const handleOtaSelect = (e: ChangeEvent<HTMLInputElement>) => {
    setOtaMessage(null);
    setOtaError(null);
    setOtaFile(e.target.files?.[0] ?? null);
  };

  const handleOtaUpload = async () => {
    if (!otaFile || !effectiveHost) return;
    setOtaError(null);
    setOtaMessage(null);
    setOtaProgress(0);
    sharedEsp32LedSink.setStreamingPaused(true);
    try {
      await uploadEsp32Ota(effectiveHost, otaFile, (pct) => setOtaProgress(pct));
      setOtaMessage(
        'Firmware envoyé ! L’ESP32 redémarre et validera la partition automatiquement sous 15 s (rollback automatique sinon).',
      );
      setOtaFile(null);
    } catch (err) {
      setOtaError(err instanceof Error ? err.message : 'Échec du téléversement OTA');
    } finally {
      sharedEsp32LedSink.setStreamingPaused(false);
      setOtaProgress(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Connexion Wi-Fi LAN */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {esp32ConnectionState === 'connected' ? (
              <Wifi className="h-5 w-5 text-emerald-400" aria-hidden="true" />
            ) : (
              <WifiOff className="h-5 w-5 text-slate-400" aria-hidden="true" />
            )}
            <div>
              <p className="text-sm font-semibold text-slate-100">
                Boîtier ESP32-S3 ({activeProfile.name})
              </p>
              <p className="text-xs text-slate-400">
                État :{' '}
                <strong
                  className={
                    esp32ConnectionState === 'connected'
                      ? 'text-emerald-300'
                      : esp32ConnectionState === 'connecting'
                        ? 'text-amber-300'
                        : esp32ConnectionState === 'error'
                          ? 'text-rose-300'
                          : 'text-slate-300'
                  }
                >
                  {esp32ConnectionState === 'connected'
                    ? `Connecté (${esp32RttMs !== null ? `${esp32RttMs} ms RTT` : 'actif'})`
                    : esp32ConnectionState === 'connecting'
                      ? 'Connexion en cours…'
                      : esp32ConnectionState === 'error'
                        ? 'Erreur de connexion'
                        : 'Mode 0 Simulateur (non connecté)'}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {esp32ConnectionState === 'connected' || esp32ConnectionState === 'connecting' ? (
              <button
                type="button"
                onClick={handleDisconnect}
                className="min-h-[40px] rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 text-xs font-semibold text-rose-200 hover:bg-rose-900/50"
              >
                Déconnecter
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleConnect()}
                className="min-h-[40px] rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                Connecter LEDs
              </button>
            )}

            <button
              type="button"
              disabled={statusLoading || !effectiveHost}
              onClick={() => void refreshStatus()}
              aria-label="Tester le statut HTTP de l'ESP32"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${statusLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Statut</span>
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="esp32-mdns" className="mb-1 block text-xs font-medium text-slate-300">
              Nom mDNS (.local)
            </label>
            <input
              id="esp32-mdns"
              type="text"
              value={mdnsHost}
              onChange={(e) => setMdnsHost(e.target.value)}
              placeholder="piano-startone.local"
              className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100"
            />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor="esp32-ip" className="block text-xs font-medium text-slate-300">
                IP locale de secours (prioritaire si remplie)
              </label>
              <button
                type="button"
                onClick={() => setFallbackIp('192.168.4.1')}
                className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25"
              >
                Mode nomade (192.168.4.1)
              </button>
            </div>
            <input
              id="esp32-ip"
              type="text"
              value={fallbackIp}
              onChange={(e) => setFallbackIp(e.target.value)}
              placeholder="ex: 192.168.1.42"
              className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100"
            />
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={esp32AutoConnect}
            onChange={(e) => setEsp32State({ esp32AutoConnect: e.target.checked })}
            className="h-4 w-4"
          />
          <span>Reconnecter automatiquement ce boîtier au lancement de l’app</span>
        </label>

        {esp32Error && (
          <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/40 p-2.5 text-xs text-rose-200">
            {esp32Error}
          </div>
        )}
      </div>

      {/* 2. Télémétrie live ESP32 */}
      {esp32Status && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <Activity className="h-4 w-4 text-cyan-300" aria-hidden="true" />
            <span>Télémétrie matériel en direct ({esp32Status.boardModel})</span>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="rounded-lg bg-slate-950/70 p-2">
              <dt className="text-slate-500">IP / Wi-Fi</dt>
              <dd className="font-semibold text-slate-100">
                {esp32Status.ip} ({esp32Status.rssi} dBm)
              </dd>
            </div>
            <div className="rounded-lg bg-slate-950/70 p-2">
              <dt className="text-slate-500">Courant estimé</dt>
              <dd className="font-semibold text-emerald-300">
                {esp32Status.estimatedCurrentMa.toFixed(0)} / {esp32Status.maxCurrentMa} mA
              </dd>
            </div>
            <div className="rounded-lg bg-slate-950/70 p-2">
              <dt className="text-slate-500">Partition OTA</dt>
              <dd className="font-semibold text-cyan-300">
                {esp32Status.activePartition} (v{esp32Status.firmwareVersion})
              </dd>
            </div>
            <div className="rounded-lg bg-slate-950/70 p-2">
              <dt className="text-slate-500">PSRAM / GPIO</dt>
              <dd className="font-semibold text-slate-200">
                {Math.round(esp32Status.freePsramBytes / (1024 * 1024))} Mo / GPIO{' '}
                {esp32Status.dataPin}
              </dd>
            </div>
          </dl>
        </div>
      )}

      {/* 3. Sécurité 5V */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
          <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <span>Protection électrique 5V (Invariant H2 — anti-brownout)</span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="esp32-bright" className="mb-1 flex justify-between text-xs text-slate-300">
              <span>Luminosité max hardware</span>
              <span>{maxBrightnessPct} % (max {HARD_MAX_BRIGHTNESS_PCT} %)</span>
            </label>
            <input
              id="esp32-bright"
              type="range"
              min={5}
              max={HARD_MAX_BRIGHTNESS_PCT}
              step={5}
              value={maxBrightnessPct}
              onChange={(e) => setMaxBrightnessPct(Number(e.target.value))}
              className="w-full cursor-pointer"
            />
          </div>
          <div>
            <label htmlFor="esp32-ma" className="mb-1 flex justify-between text-xs text-slate-300">
              <span>Budget courant ruban</span>
              <span>{maxCurrentMa} mA (max {HARD_MAX_CURRENT_MA} mA)</span>
            </label>
            <input
              id="esp32-ma"
              type="range"
              min={300}
              max={HARD_MAX_CURRENT_MA}
              step={50}
              value={maxCurrentMa}
              onChange={(e) => setMaxCurrentMa(Number(e.target.value))}
              className="w-full cursor-pointer"
            />
          </div>
        </div>

        {panelMsg && (
          <p className="text-xs text-emerald-300">{panelMsg}</p>
        )}

        <button
          type="button"
          onClick={() => void handleSavePower()}
          className="min-h-[40px] rounded-xl border border-slate-700 bg-slate-800 px-3.5 text-xs font-semibold text-slate-100 hover:bg-slate-700"
        >
          Appliquer sécurité & hôte sur le profil
        </button>
      </div>

      {/* 4. Assistant Calibration 2 clics */}
      <CalibrationWizard
        profile={activeProfile}
        targetHost={effectiveHost}
        onSaveProfile={async (updated) => {
          await saveAndBuildProfile(updated);
        }}
      />

      {/* 5. Mise à jour OTA sans fil */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
          <Cpu className="h-4 w-4 text-violet-300" aria-hidden="true" />
          <span>Mise à jour sans fil Firmware (OTA Wi-Fi — double partition + rollback)</span>
        </div>
        <p className="text-xs text-slate-400">
          Sélectionnez le fichier <code>firmware/esp32s3/build/lucekeys.bin</code>. Si le nouveau
          firmware ne se reconnecte pas sous 15 s, la carte bascule automatiquement sur l’ancienne
          version.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="file"
            accept=".bin"
            onChange={handleOtaSelect}
            aria-label="Sélectionner un firmware .bin pour OTA"
            className="text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-slate-100 hover:file:bg-slate-700"
          />
          <button
            type="button"
            disabled={!otaFile || !effectiveHost || otaProgress !== null}
            onClick={() => void handleOtaUpload()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-violet-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-violet-400 disabled:opacity-50"
          >
            <UploadCloud className="h-4 w-4" aria-hidden="true" />
            <span>
              {otaProgress !== null ? `Transfert ${otaProgress} %…` : 'Téléverser OTA'}
            </span>
          </button>
        </div>

        {otaProgress !== null && (
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-violet-400 transition-all"
              style={{ width: `${otaProgress}%` }}
            />
          </div>
        )}
        {otaError && (
          <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/40 p-2.5 text-xs text-rose-200">
            {otaError}
          </div>
        )}
        {otaMessage && (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/40 p-2.5 text-xs text-emerald-200">
            {otaMessage}
          </div>
        )}
      </div>

      {/* 6. Aide Chrome Android LNA */}
      <div className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-400">
        <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" aria-hidden="true" />
        <span>
          <strong>Tablette Android Chrome :</strong> depuis une PWA en <code>https://</code>,
          acceptez l’accès au réseau local (permission <em>Appareils à proximité</em> dans les
          paramètres de Chrome Android). Si <code>.local</code> ne répond pas sur votre box,
          renseignez l’<strong>IP locale de secours</strong> ci-dessus.
        </span>
      </div>
    </div>
  );
}

import { useEffect, useRef } from 'react';
import { FileMusic, Lock, LockOpen, Mic, MicOff, Settings, Sparkles, Usb, Wifi, WifiOff } from 'lucide-react';
import { sharedAcousticMicTransport } from '../midi/acousticMicTransport.js';
import { toggleAcousticMicSession } from '../midi/micSession.js';
import { selectActiveProfile, selectActiveSong, useAppStore } from '../store/useAppStore.js';

interface TopBarProps {
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
  onOpenMicSettings: () => void;
  onOpenEsp32Settings: () => void;
}

export function TopBar({
  onOpenLibrary,
  onOpenSettings,
  onOpenMicSettings,
  onOpenEsp32Settings,
}: TopBarProps) {
  const profiles = useAppStore((s) => s.profiles);
  const activeProfile = useAppStore(selectActiveProfile);
  const activeSong = useAppStore(selectActiveSong);
  const uiMode = useAppStore((s) => s.uiMode);
  const zenLocked = useAppStore((s) => s.zenLocked);
  const midiConnected = useAppStore((s) => s.midiConnected);
  const midiInputs = useAppStore((s) => s.midiInputs);
  const esp32ConnectionState = useAppStore((s) => s.esp32ConnectionState);
  const esp32RttMs = useAppStore((s) => s.esp32RttMs);
  const micState = useAppStore((s) => s.micState);
  const micError = useAppStore((s) => s.micError);
  const micReferenceA4Hz = useAppStore((s) => s.micReferenceA4Hz);
  const selectProfile = useAppStore((s) => s.selectProfile);
  const setUiMode = useAppStore((s) => s.setUiMode);
  const setZenLocked = useAppStore((s) => s.setZenLocked);

  const vuBarRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (micState !== 'active') {
      if (vuBarRef.current) {
        vuBarRef.current.style.transform = 'scaleX(0)';
      }
      return;
    }
    return sharedAcousticMicTransport.onTelemetry((t) => {
      if (vuBarRef.current) {
        const clamped = Math.max(0.05, Math.min(1, t.inputLevel));
        vuBarRef.current.style.transform = `scaleX(${clamped.toFixed(3)})`;
      }
    });
  }, [micState]);

  const isZen = uiMode === 'zen';
  const isLockedZen = isZen && zenLocked;

  const handleMicButtonClick = () => {
    if (micState === 'error' && !isLockedZen) {
      onOpenMicSettings();
      return;
    }
    void toggleAcousticMicSession();
  };

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-[#0f1520] px-4 py-2.5">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-400/30">
          <Sparkles className="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-base font-bold tracking-tight text-white sm:text-lg">
            LuceKeys
          </h1>
          <p className="max-w-[230px] truncate text-xs text-slate-400 sm:max-w-xs">
            {activeSong.metadata.title}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* Sélecteur de piano (protégé si Mode Zen verrouillé) */}
        <div className="flex items-center gap-1.5">
          <label htmlFor="profile-select" className="visually-hidden">
            Profil de piano actif
          </label>
          <select
            id="profile-select"
            value={activeProfile.id}
            disabled={isLockedZen}
            onChange={(e) => selectProfile(e.target.value)}
            className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm font-medium text-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        {/* Bouton Bibliothèque / Import */}
        <button
          type="button"
          onClick={onOpenLibrary}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-cyan-500/20 px-4 py-2 text-sm font-semibold text-cyan-200 ring-1 ring-cyan-400/40 transition hover:bg-cyan-500/30"
        >
          <FileMusic className="h-4 w-4" aria-hidden="true" />
          <span>Morceaux</span>
        </button>

        {/* Bouton Mode 3 Micro Piano Acoustique (toujours accessible en Studio & Zen) */}
        <button
          type="button"
          aria-pressed={micState === 'active'}
          onClick={handleMicButtonClick}
          title={
            micState === 'error'
              ? micError ?? 'Erreur micro — ouvrir les réglages micro'
              : micState === 'active'
                ? 'Couper le micro piano acoustique'
                : 'Activer le micro pour jouer sur un piano acoustique'
          }
          className={`relative inline-flex min-h-[48px] items-center gap-2 overflow-hidden rounded-xl px-3.5 py-2 text-xs font-semibold ring-1 transition ${
            micState === 'active'
              ? 'bg-emerald-500/20 text-emerald-200 ring-emerald-400/50 hover:bg-emerald-500/30'
              : micState === 'starting'
                ? 'bg-amber-500/15 text-amber-200 ring-amber-400/40'
                : micState === 'error'
                  ? 'bg-rose-500/20 text-rose-200 ring-rose-400/50 hover:bg-rose-500/30'
                  : 'bg-slate-800/80 text-slate-200 ring-slate-700 hover:bg-slate-800'
          }`}
        >
          {micState === 'active' && (
            <span
              ref={vuBarRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-1 origin-left bg-emerald-400/80 transition-transform duration-75"
              style={{ transform: 'scaleX(0)' }}
            />
          )}
          {micState === 'error' ? (
            <MicOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>
            {micState === 'active'
              ? `Micro • ${micReferenceA4Hz} Hz`
              : micState === 'starting'
                ? 'Micro…'
                : micState === 'error'
                  ? 'Micro (erreur)'
                  : 'Micro piano'}
          </span>
        </button>

        {/* Pastille WebMIDI */}
        <button
          type="button"
          onClick={onOpenSettings}
          title="Configurer l'entrée MIDI"
          className={`inline-flex min-h-[48px] items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium ring-1 transition ${
            midiConnected
              ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/40 hover:bg-emerald-500/25'
              : 'bg-slate-800/80 text-slate-300 ring-slate-700 hover:bg-slate-800'
          }`}
        >
          <Usb className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">
            {midiConnected
              ? midiInputs[0]?.name ?? 'Clavier MIDI connecté'
              : 'Simulateur (sans MIDI)'}
          </span>
        </button>

        {/* Pastille ESP32 Wi-Fi (non cliquable en Mode Zen verrouillé) */}
        {isLockedZen ? (
          <div
            className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium ring-1 ${
              esp32ConnectionState === 'connected'
                ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/40'
                : esp32ConnectionState === 'connecting'
                  ? 'bg-amber-500/15 text-amber-200 ring-amber-400/40'
                  : 'bg-slate-800/70 text-slate-400 ring-slate-700'
            }`}
          >
            {esp32ConnectionState === 'connected' ? (
              <Wifi className="h-4 w-4" aria-hidden="true" />
            ) : (
              <WifiOff className="h-4 w-4" aria-hidden="true" />
            )}
            <span className="hidden md:inline">
              {esp32ConnectionState === 'connected'
                ? `LEDs ${esp32RttMs !== null ? `${esp32RttMs} ms` : 'OK'}`
                : esp32ConnectionState === 'connecting'
                  ? 'ESP32…'
                  : 'LEDs hors-ligne'}
            </span>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenEsp32Settings}
            title="Configurer la connexion Wi-Fi ESP32, calibration et OTA"
            className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium ring-1 transition ${
              esp32ConnectionState === 'connected'
                ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/40 hover:bg-emerald-500/25'
                : esp32ConnectionState === 'connecting'
                  ? 'bg-amber-500/15 text-amber-200 ring-amber-400/40 hover:bg-amber-500/25'
                  : 'bg-slate-800/80 text-slate-300 ring-slate-700 hover:bg-slate-800'
            }`}
          >
            {esp32ConnectionState === 'connected' ? (
              <Wifi className="h-4 w-4" aria-hidden="true" />
            ) : (
              <WifiOff className="h-4 w-4" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {esp32ConnectionState === 'connected'
                ? `ESP32 ${esp32RttMs !== null ? `${esp32RttMs} ms` : 'OK'}`
                : esp32ConnectionState === 'connecting'
                  ? 'ESP32…'
                  : 'ESP32'}
            </span>
          </button>
        )}

        {/* Verrouillage / Bascule Mode Zen <-> Studio */}
        {isZen ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setZenLocked(!zenLocked)}
              aria-pressed={zenLocked}
              title={
                zenLocked
                  ? 'Déverrouiller pour accéder aux réglages avancés'
                  : 'Verrouiller le Mode Zen'
              }
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
            >
              {zenLocked ? (
                <Lock className="h-4 w-4 text-amber-300" aria-hidden="true" />
              ) : (
                <LockOpen className="h-4 w-4 text-emerald-300" aria-hidden="true" />
              )}
              <span className="hidden md:inline">{zenLocked ? 'Mode Zen verrouillé' : 'Déverrouillé'}</span>
            </button>
            {!zenLocked && (
              <button
                type="button"
                onClick={() => setUiMode('studio')}
                className="inline-flex min-h-[48px] items-center rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                Passer en Studio
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setUiMode('zen')}
            className="inline-flex min-h-[48px] items-center rounded-xl border border-slate-700 bg-slate-800/80 px-3 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
          >
            Mode Zen
          </button>
        )}

        {/* Paramètres (masqués si Zen verrouillé pour éviter fausses manipulations) */}
        {!isLockedZen && (
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Ouvrir les réglages et Smart Fit"
            className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800/80 text-slate-200 transition hover:bg-slate-700"
          >
            <Settings className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>
    </header>
  );
}

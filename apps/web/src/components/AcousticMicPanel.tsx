import { useEffect, useRef, useState } from 'react';
import { estimateA4FromDetectedNote, midiToFrenchName } from '@lucekeys/music-core';
import type { AcousticMicTelemetry, MidiDeviceInfo } from '@lucekeys/shared-protocol';
import { CheckCircle2, Headphones, Mic, MicOff, Sparkles, Volume2 } from 'lucide-react';
import { sharedAcousticMicTransport } from '../midi/acousticMicTransport.js';
import { toggleAcousticMicSession } from '../midi/micSession.js';
import { useAppStore } from '../store/useAppStore.js';

export function AcousticMicPanel() {
  const micState = useAppStore((s) => s.micState);
  const micError = useAppStore((s) => s.micError);
  const micReferenceA4Hz = useAppStore((s) => s.micReferenceA4Hz);
  const micSensitivity = useAppStore((s) => s.micSensitivity);
  const micSelectedDeviceId = useAppStore((s) => s.micSelectedDeviceId);
  const audioMuted = useAppStore((s) => s.audioMuted);

  const setMicSettings = useAppStore((s) => s.setMicSettings);
  const setAudioSettings = useAppStore((s) => s.setAudioSettings);
  const setMicRuntimeState = useAppStore((s) => s.setMicRuntimeState);

  const [telemetry, setTelemetry] = useState<AcousticMicTelemetry | null>(null);
  const [micInputs, setMicInputs] = useState<MidiDeviceInfo[]>(() =>
    sharedAcousticMicTransport.listInputs(),
  );
  const vuBarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    sharedAcousticMicTransport.setTunerActive(true);
    void sharedAcousticMicTransport.init();

    const unsubDevices = sharedAcousticMicTransport.onDevicesChanged(() => {
      setMicInputs(sharedAcousticMicTransport.listInputs());
    });

    const unsubTelemetry = sharedAcousticMicTransport.onTelemetry((snap) => {
      setTelemetry(snap);
      if (vuBarRef.current) {
        vuBarRef.current.style.transform = `scaleX(${Math.max(0.02, Math.min(1, snap.inputLevel)).toFixed(3)})`;
      }
    });

    return () => {
      sharedAcousticMicTransport.setTunerActive(false);
      unsubDevices();
      unsubTelemetry();
    };
  }, []);

  useEffect(() => {
    if (micState !== 'active') {
      setTelemetry(null);
      if (vuBarRef.current) {
        vuBarRef.current.style.transform = 'scaleX(0)';
      }
    }
  }, [micState]);

  const updateReferenceA4 = (hz: number) => {
    const clamped = Math.max(436, Math.min(446, Math.round(hz * 2) / 2));
    setMicSettings({ micReferenceA4Hz: clamped });
    sharedAcousticMicTransport.updateConfig({ referenceA4Hz: clamped });
  };

  const updateSensitivity = (val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    setMicSettings({ micSensitivity: clamped });
    sharedAcousticMicTransport.updateConfig({ sensitivity: clamped });
  };

  const handleDeviceChange = async (deviceId: string) => {
    const nextId = deviceId || null;
    setMicSettings({ micSelectedDeviceId: nextId });
    sharedAcousticMicTransport.selectInput(nextId);
    if (micState === 'active') {
      sharedAcousticMicTransport.stop();
      await sharedAcousticMicTransport
        .start({ referenceA4Hz: micReferenceA4Hz, sensitivity: micSensitivity })
        .catch(() => undefined);
    }
  };

  const pitch = telemetry?.dominantPitch ?? null;
  const suggestedA4 = pitch ? estimateA4FromDetectedNote(pitch.midi, pitch.frequencyHz) : null;
  const canCalibrateA4 =
    pitch !== null &&
    suggestedA4 !== null &&
    Math.abs(pitch.centsOffset) >= 4 &&
    suggestedA4 >= 436 &&
    suggestedA4 <= 446 &&
    suggestedA4 !== micReferenceA4Hz;

  return (
    <div className="space-y-4">
      {/* 1. Activation & statut */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center gap-3">
          {micState === 'active' ? (
            <Mic className="h-5 w-5 text-emerald-400" aria-hidden="true" />
          ) : (
            <MicOff className="h-5 w-5 text-slate-400" aria-hidden="true" />
          )}
          <div>
            <p className="text-sm font-semibold text-slate-100">
              Mode 3 — Micro Piano Acoustique (DSP temps réel)
            </p>
            <p className="text-xs text-slate-400">
              {micState === 'active'
                ? `Actif (${telemetry?.sampleRate ?? 48000} Hz) • Capture brute sans filtrage navigateur`
                : micState === 'starting'
                  ? 'Demande d’accès au microphone…'
                  : 'Pour piano droit ou à queue sans câble MIDI (tablette Android / iPadOS)'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void toggleAcousticMicSession()}
          disabled={micState === 'starting'}
          className={`inline-flex min-h-[48px] items-center gap-2 rounded-xl px-4 text-sm font-bold transition disabled:opacity-60 ${
            micState === 'active'
              ? 'border border-rose-500/40 bg-rose-950/50 text-rose-200 hover:bg-rose-900/60'
              : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
          }`}
        >
          {micState === 'active' ? (
            <>
              <MicOff className="h-4 w-4" aria-hidden="true" />
              <span>Couper le micro</span>
            </>
          ) : (
            <>
              <Mic className="h-4 w-4" aria-hidden="true" />
              <span>Activer le micro piano</span>
            </>
          )}
        </button>
      </div>

      {micError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-rose-200"
        >
          {micError}
        </div>
      )}

      {/* 2. Vu-mètre & Accordeur rapide */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-200">
            Niveau micro & Testeur / Accordeur rapide
          </span>
          <span className="font-mono text-slate-400">
            {telemetry ? `${Math.round(telemetry.rmsDb)} dB` : 'Micro inactif'}
          </span>
        </div>

        <div className="h-3 w-full overflow-hidden rounded-full bg-slate-950 ring-1 ring-slate-800">
          <div
            ref={vuBarRef}
            className="h-full w-full origin-left bg-gradient-to-r from-emerald-400 via-cyan-400 to-amber-400 transition-transform duration-75"
            style={{ transform: 'scaleX(0)' }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-950/70 p-3">
          {micState !== 'active' ? (
            <p className="text-xs text-slate-400">
              Activez le micro puis jouez un <strong>La4</strong> ou une note simple sur le piano
              mécanique pour vérifier l’accordage.
            </p>
          ) : pitch ? (
            <>
              <div className="flex items-baseline gap-3">
                <span className="text-2xl font-bold text-cyan-300">
                  {midiToFrenchName(pitch.midi)}
                </span>
                <span className="font-mono text-xs text-slate-300">
                  {pitch.frequencyHz.toFixed(1)} Hz
                </span>
                <span
                  className={`rounded-lg px-2 py-0.5 font-mono text-xs font-semibold ${
                    Math.abs(pitch.centsOffset) <= 5
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : Math.abs(pitch.centsOffset) <= 20
                        ? 'bg-amber-500/20 text-amber-200'
                        : 'bg-rose-500/20 text-rose-200'
                  }`}
                >
                  {Math.abs(pitch.centsOffset) <= 5
                    ? 'Juste'
                    : `${pitch.centsOffset > 0 ? '+' : ''}${pitch.centsOffset} c`}
                </span>
              </div>

              {canCalibrateA4 && (
                <button
                  type="button"
                  onClick={() => updateReferenceA4(suggestedA4)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-cyan-500/20 px-3 text-xs font-semibold text-cyan-200 ring-1 ring-cyan-400/40 hover:bg-cyan-500/30"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Caler le diapason sur {suggestedA4} Hz</span>
                </button>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-400">
              À l’écoute… jouez une note claire sur le piano pour tester la détection.
            </p>
          )}
        </div>
      </div>

      {/* 3. Réglage Diapason A4 & Sensibilité */}
      <div className="grid gap-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:grid-cols-2">
        <div className="space-y-2">
          <label htmlFor="mic-a4-slider" className="flex justify-between text-xs font-medium text-slate-300">
            <span>Diapason piano (La4)</span>
            <span className="font-mono text-cyan-300">{micReferenceA4Hz} Hz</span>
          </label>
          <div className="flex gap-1.5">
            {[440, 442, 444].map((hz) => (
              <button
                key={hz}
                type="button"
                onClick={() => updateReferenceA4(hz)}
                className={`min-h-[44px] flex-1 rounded-xl text-xs font-semibold ring-1 transition ${
                  micReferenceA4Hz === hz
                    ? 'bg-cyan-500/25 text-cyan-200 ring-cyan-400/50'
                    : 'bg-slate-950 text-slate-300 ring-slate-800 hover:bg-slate-800'
                }`}
              >
                {hz} Hz
              </button>
            ))}
          </div>
          <input
            id="mic-a4-slider"
            type="range"
            min={436}
            max={446}
            step={0.5}
            value={micReferenceA4Hz}
            onChange={(e) => updateReferenceA4(Number(e.target.value))}
            className="w-full cursor-pointer"
          />
        </div>

        <div className="space-y-2">
          <label htmlFor="mic-sens-slider" className="flex justify-between text-xs font-medium text-slate-300">
            <span>Sensibilité microphone</span>
            <span className="font-mono text-emerald-300">{Math.round(micSensitivity * 100)} %</span>
          </label>
          <input
            id="mic-sens-slider"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={micSensitivity}
            onChange={(e) => updateSensitivity(Number(e.target.value))}
            className="w-full cursor-pointer"
          />
          <div className="flex justify-between text-[11px] text-slate-500">
            <span>Pièce bruyante</span>
            <span>Piano doux</span>
          </div>
        </div>
      </div>

      {/* 4. Sélecteur de micro (si plusieurs entrées) */}
      {micInputs.length > 1 && (
        <div>
          <label htmlFor="mic-device-select" className="mb-1 block text-xs font-medium text-slate-300">
            Entrée microphone
          </label>
          <select
            id="mic-device-select"
            value={micSelectedDeviceId ?? ''}
            onChange={(e) => void handleDeviceChange(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100"
          >
            <option value="">Microphone par défaut</option>
            {micInputs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* 5. Encart anti-écho / casque */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 text-xs text-slate-300">
        <div className="flex items-start gap-2.5">
          <Headphones className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" aria-hidden="true" />
          <span>
            <strong>Anti-écho automatique :</strong> lorsque le micro est actif, le synthétiseur de
            la tablette est coupé automatiquement pour que les haut-parleurs ne valident pas les
            notes.
          </span>
        </div>
        {micState === 'active' && audioMuted && (
          <button
            type="button"
            onClick={() => {
              setAudioSettings({ audioMuted: false });
              setMicRuntimeState({ micAutoMutedAudio: false });
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-100 hover:bg-slate-700"
          >
            <Volume2 className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
            <span>Réactiver l’audio (casque branché)</span>
          </button>
        )}
      </div>

      {/* 6. Mémo démo piano mécanique + ruban 61t */}
      <div className="rounded-xl border border-cyan-500/25 bg-cyan-950/20 p-4 text-xs text-slate-300 space-y-2">
        <div className="flex items-center gap-2 font-semibold text-cyan-200">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          <span>Mémo rapide — Démo sur piano mécanique (ruban 61 touches)</span>
        </div>
        <ul className="list-disc space-y-1 pl-5 text-slate-300">
          <li>
            <strong>Protection du vernis :</strong> posez le ruban de façon 100 % amovible (sans
            adhésif permanent sur le bois verni, devant le cylindre).
          </li>
          <li>
            <strong>Centrage 61 touches :</strong> gardez le profil <em>Startone MK-300 (61t)</em>{' '}
            aligné sur <strong>Do2–Do7</strong> avec <em>Smart Fit</em> actif.
          </li>
          <li>
            <strong>Batterie externe :</strong> hors Wi-Fi maison, connectez la tablette au Wi-Fi
            du boîtier ESP32 puis utilisez le bouton <em>Mode nomade (192.168.4.1)</em> dans
            l’onglet <em>ESP32 &amp; OTA</em>.
          </li>
        </ul>
      </div>
    </div>
  );
}

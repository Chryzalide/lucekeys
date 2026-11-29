import { useEffect, useState } from 'react';
import { midiToFrenchName } from '@lucekeys/music-core';
import type { HardwareProfile } from '@lucekeys/shared-protocol';
import { Check, Crosshair, RotateCcw } from 'lucide-react';
import { sendCalibrationPreview } from '../hardware/esp32Client.js';
import { sharedEsp32LedSink } from '../hardware/esp32LedSink.js';

interface CalibrationWizardProps {
  profile: HardwareProfile;
  targetHost: string;
  onSaveProfile: (updated: HardwareProfile) => Promise<void>;
}

export function CalibrationWizard({
  profile,
  targetHost,
  onSaveProfile,
}: CalibrationWizardProps) {
  const [ledCount, setLedCount] = useState(profile.calibration.ledCount);
  const [ledStart, setLedStart] = useState(profile.calibration.ledStart);
  const [ledEnd, setLedEnd] = useState(profile.calibration.ledEnd);
  const [reversed, setReversed] = useState(profile.calibration.reversed);
  const [ledsPerKey, setLedsPerKey] = useState<1 | 2>(profile.calibration.ledsPerKey);
  const [activeMarker, setActiveMarker] = useState<'start' | 'end' | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setLedCount(profile.calibration.ledCount);
    setLedStart(profile.calibration.ledStart);
    setLedEnd(profile.calibration.ledEnd);
    setReversed(profile.calibration.reversed);
    setLedsPerKey(profile.calibration.ledsPerKey);
  }, [profile]);

  useEffect(() => {
    return () => {
      sharedEsp32LedSink.setStreamingPaused(false);
    };
  }, []);

  const previewLed = async (index: number, marker: 'start' | 'end') => {
    const clamped = Math.max(0, Math.min(ledCount - 1, index));
    setActiveMarker(marker);
    setErrorMsg(null);
    sharedEsp32LedSink.setStreamingPaused(true);

    if (!targetHost) return;
    try {
      const color = marker === 'start' ? { r: 34, g: 211, b: 238 } : { r: 251, g: 191, b: 36 };
      await sendCalibrationPreview(targetHost, {
        ledIndex: clamped,
        ...color,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Impossible de prévisualiser la LED sur l’ESP32.',
      );
    }
  };

  const stopPreview = async () => {
    setActiveMarker(null);
    sharedEsp32LedSink.setStreamingPaused(false);
    if (!targetHost) return;
    try {
      await sendCalibrationPreview(targetHost, {
        ledIndex: 0,
        r: 0,
        g: 0,
        b: 0,
        clear: true,
      });
    } catch {
      // Ignorer erreur d'extinction si déconnecté
    }
  };

  const updateLedStart = (val: number) => {
    const clamped = Math.max(0, Math.min(ledCount - 1, val));
    setLedStart(clamped);
    void previewLed(clamped, 'start');
  };

  const updateLedEnd = (val: number) => {
    const clamped = Math.max(0, Math.min(ledCount - 1, val));
    setLedEnd(clamped);
    void previewLed(clamped, 'end');
  };

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const updated: HardwareProfile = {
        ...profile,
        calibration: {
          ...profile.calibration,
          ledCount,
          ledStart: Math.min(ledStart, ledCount - 1),
          ledEnd: Math.min(ledEnd, ledCount - 1),
          reversed,
          ledsPerKey,
        },
      };
      await onSaveProfile(updated);
      await stopPreview();
      setFeedback('Calibration enregistrée (tablette + ESP32 si connecté).');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde');
    } finally {
      setSaving(false);
    }
  };

  const firstNoteName = midiToFrenchName(profile.midiMin);
  const lastNoteName = midiToFrenchName(profile.midiMax);

  return (
    <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Crosshair className="h-4 w-4 text-cyan-300" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-slate-100">
            Assistant de calibration visuelle (2 clics)
          </h3>
        </div>
        {activeMarker && (
          <button
            type="button"
            onClick={() => void stopPreview()}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Fin repérage</span>
          </button>
        )}
      </div>

      <p className="text-xs text-slate-400">
        Déplacez chaque curseur jusqu’à ce que la LED repère se trouve exactement derrière le centre
        de la 1re touche (<strong>{firstNoteName}</strong>) puis de la dernière touche (
        <strong>{lastNoteName}</strong>).
      </p>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="cal-led-count" className="mb-1 block text-xs font-medium text-slate-300">
            Longueur ruban (LEDs)
          </label>
          <input
            id="cal-led-count"
            type="number"
            min={30}
            max={300}
            value={ledCount}
            onChange={(e) => setLedCount(Math.max(30, Math.min(300, Number(e.target.value) || 122)))}
            className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100"
          />
        </div>

        <div>
          <label htmlFor="cal-leds-per-key" className="mb-1 block text-xs font-medium text-slate-300">
            LEDs par touche
          </label>
          <select
            id="cal-leds-per-key"
            value={ledsPerKey}
            onChange={(e) => setLedsPerKey(Number(e.target.value) === 1 ? 1 : 2)}
            className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100"
          >
            <option value={2}>2 LEDs / touche (144 LEDs/m)</option>
            <option value={1}>1 LED / touche</option>
          </select>
        </div>

        <label className="flex min-h-[42px] cursor-pointer items-center gap-2.5 self-end rounded-xl border border-slate-800 bg-slate-950/60 px-3 text-xs text-slate-200">
          <input
            type="checkbox"
            checked={reversed}
            onChange={(e) => setReversed(e.target.checked)}
            className="h-4 w-4"
          />
          <span>Sens du ruban inversé</span>
        </label>
      </div>

      {/* Point 1 : led_start */}
      <div className="rounded-xl border border-cyan-500/30 bg-slate-950/60 p-3 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-cyan-200">
            1. 1re touche ({firstNoteName}) — Index LED : {ledStart}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => updateLedStart(ledStart - 1)}
              className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-700 bg-slate-800 font-bold text-slate-100 hover:bg-slate-700"
            >
              -1
            </button>
            <button
              type="button"
              onClick={() => updateLedStart(ledStart + 1)}
              className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-700 bg-slate-800 font-bold text-slate-100 hover:bg-slate-700"
            >
              +1
            </button>
          </div>
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(1, ledCount - 1)}
          value={ledStart}
          onChange={(e) => updateLedStart(Number(e.target.value))}
          aria-label={`Position LED de départ (${firstNoteName})`}
          className="w-full cursor-pointer"
        />
      </div>

      {/* Point 2 : led_end */}
      <div className="rounded-xl border border-amber-500/30 bg-slate-950/60 p-3 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-amber-200">
            2. Dernière touche ({lastNoteName}) — Index LED : {ledEnd}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => updateLedEnd(ledEnd - 1)}
              className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-700 bg-slate-800 font-bold text-slate-100 hover:bg-slate-700"
            >
              -1
            </button>
            <button
              type="button"
              onClick={() => updateLedEnd(ledEnd + 1)}
              className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-700 bg-slate-800 font-bold text-slate-100 hover:bg-slate-700"
            >
              +1
            </button>
          </div>
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(1, ledCount - 1)}
          value={ledEnd}
          onChange={(e) => updateLedEnd(Number(e.target.value))}
          aria-label={`Position LED d'arrivée (${lastNoteName})`}
          className="w-full cursor-pointer"
        />
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/40 p-2.5 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}
      {feedback && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/40 p-2.5 text-xs text-emerald-200">
          {feedback}
        </div>
      )}

      <button
        type="button"
        disabled={saving}
        onClick={() => void handleSave()}
        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-cyan-500 px-4 text-sm font-bold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-60"
      >
        <Check className="h-4 w-4" aria-hidden="true" />
        <span>{saving ? 'Sauvegarde…' : 'Sauvegarder la calibration'}</span>
      </button>
    </div>
  );
}

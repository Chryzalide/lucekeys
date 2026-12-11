import { useEffect, useState, type KeyboardEvent } from 'react';
import { midiToFrenchName, type SmartFitMode } from '@lucekeys/music-core';
import {
  COLOR_PALETTES,
  HARD_MAX_BRIGHTNESS_PCT,
  type ColorPaletteId,
} from '@lucekeys/shared-protocol';
import { RefreshCw, ShieldAlert, Smartphone, Usb } from 'lucide-react';
import { sharedWebMidiTransport } from '../midi/webMidiTransport.js';
import {
  computeAdaptedSongView,
  selectActiveProfile,
  selectActiveSong,
  useAppStore,
  type NoteLabelMode,
} from '../store/useAppStore.js';
import { AcousticMicPanel } from './AcousticMicPanel.js';
import { Esp32AdminPanel } from './Esp32AdminPanel.js';
import { ModalDialog } from './ModalDialog.js';

export type SettingsTab = 'midi' | 'mic' | 'esp32' | 'smartfit' | 'audio';

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  initialTab?: SettingsTab;
}

const TABS: readonly { id: SettingsTab; label: string }[] = [
  { id: 'midi', label: 'MIDI & Matériel' },
  { id: 'mic', label: 'Micro (Acoustique)' },
  { id: 'esp32', label: 'ESP32 & OTA' },
  { id: 'smartfit', label: 'Smart Fit (61t)' },
  { id: 'audio', label: 'Audio & LEDs' },
];

export function SettingsDialog({ open, onClose, initialTab = 'midi' }: SettingsDialogProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  const activeProfile = useAppStore(selectActiveProfile);
  const activeSong = useAppStore(selectActiveSong);
  const smartFitMode = useAppStore((s) => s.smartFitMode);
  const paletteId = useAppStore((s) => s.paletteId);
  const showNoteLabels = useAppStore((s) => s.showNoteLabels);
  const rightVolume = useAppStore((s) => s.rightVolume);
  const leftVolume = useAppStore((s) => s.leftVolume);
  const midiOutEnabled = useAppStore((s) => s.midiOutEnabled);
  const simulatedBrightnessPct = useAppStore((s) => s.simulatedBrightnessPct);
  const soundFontStatus = useAppStore((s) => s.soundFontStatus);

  const midiSupported = useAppStore((s) => s.midiSupported);
  const midiInputs = useAppStore((s) => s.midiInputs);
  const midiOutputs = useAppStore((s) => s.midiOutputs);
  const selectedMidiInputId = useAppStore((s) => s.selectedMidiInputId);
  const selectedMidiOutputId = useAppStore((s) => s.selectedMidiOutputId);
  const midiError = useAppStore((s) => s.midiError);

  const setSmartFitMode = useAppStore((s) => s.setSmartFitMode);
  const setPaletteId = useAppStore((s) => s.setPaletteId);
  const setShowNoteLabels = useAppStore((s) => s.setShowNoteLabels);
  const setAudioSettings = useAppStore((s) => s.setAudioSettings);
  const setMidiStatus = useAppStore((s) => s.setMidiStatus);

  const adaptedView = computeAdaptedSongView(activeSong, activeProfile, smartFitMode);

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const idx = TABS.findIndex((t) => t.id === activeTab);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveTab(TABS[(idx + 1) % TABS.length]!.id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveTab(TABS[(idx - 1 + TABS.length) % TABS.length]!.id);
    }
  };

  const refreshMidi = async () => {
    try {
      await sharedWebMidiTransport.init();
      const inputs = sharedWebMidiTransport.listInputs();
      const outputs = sharedWebMidiTransport.listOutputs();
      setMidiStatus({
        midiConnected: inputs.length > 0,
        midiInputs: inputs,
        midiOutputs: outputs,
        midiError: null,
      });
    } catch (err) {
      setMidiStatus({
        midiError: err instanceof Error ? err.message : 'Erreur d’accès WebMIDI',
      });
    }
  };

  return (
    <ModalDialog open={open} onClose={onClose} title="Réglages, MIDI & Smart Fit">
      <div className="space-y-5">
        {/* Onglets accessibles avec navigation flèches */}
        <div
          role="tablist"
          aria-label="Catégories de réglages"
          onKeyDown={handleTabKeyDown}
          className="flex flex-wrap gap-1.5 rounded-xl bg-slate-900 p-1 ring-1 ring-slate-800"
        >
          {TABS.map((tab) => {
            const selected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition sm:text-sm ${
                  selected
                    ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* ONGLET 1 : MIDI & MATÉRIEL */}
        {activeTab === 'midi' && (
          <div id="panel-midi" role="tabpanel" aria-labelledby="tab-midi" className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="flex items-center gap-3">
                <Usb className="h-5 w-5 text-cyan-300" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-slate-100">
                    WebMIDI (Startone USB-B / Yamaha DOREMiDi)
                  </p>
                  <p className="text-xs text-slate-400">
                    {midiSupported
                      ? `${midiInputs.length} entrée(s) MIDI détectée(s)`
                      : 'WebMIDI non supporté sur ce navigateur (utilisez Chrome Desktop ou Android)'}
                  </p>
                </div>
              </div>
              {midiSupported && (
                <button
                  type="button"
                  onClick={() => void refreshMidi()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Actualiser</span>
                </button>
              )}
            </div>

            {midiError && (
              <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-rose-200">
                {midiError}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="midi-input-select" className="mb-1 block text-xs font-medium text-slate-300">
                  Entrée clavier MIDI
                </label>
                <select
                  id="midi-input-select"
                  value={selectedMidiInputId ?? ''}
                  onChange={(e) => {
                    const id = e.target.value || null;
                    sharedWebMidiTransport.selectInput(id);
                    setMidiStatus({ selectedMidiInputId: id });
                  }}
                  className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100"
                >
                  <option value="">Auto (écouter tous les claviers)</option>
                  {midiInputs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="midi-output-select" className="mb-1 block text-xs font-medium text-slate-300">
                  Sortie MIDI vers haut-parleurs piano
                </label>
                <select
                  id="midi-output-select"
                  value={selectedMidiOutputId ?? ''}
                  onChange={(e) => {
                    const id = e.target.value || null;
                    sharedWebMidiTransport.selectOutput(id);
                    setMidiStatus({ selectedMidiOutputId: id });
                  }}
                  className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100"
                >
                  <option value="">Aucune sortie matérielle</option>
                  {midiOutputs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-3 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={midiOutEnabled}
                onChange={(e) => setAudioSettings({ midiOutEnabled: e.target.checked })}
                className="h-4 w-4"
              />
              <span>Envoyer l’accompagnement en MIDI Out vers les haut-parleurs du piano</span>
            </label>

            {/* Profil matériel actif & note Android LNA */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-xs text-slate-300 space-y-2">
              <p className="font-semibold text-slate-100">
                Profil actif : {activeProfile.name}
              </p>
              <p>
                Plage : MIDI {activeProfile.midiMin} ({midiToFrenchName(activeProfile.midiMin)}) →{' '}
                {activeProfile.midiMax} ({midiToFrenchName(activeProfile.midiMax)}) • Broche DATA :{' '}
                <code className="text-cyan-300">GPIO {activeProfile.dataPin}</code> • Budget 5V :{' '}
                <code className="text-emerald-300">{activeProfile.maxCurrentMa} mA max</code>
              </p>
              <div className="flex items-start gap-2 rounded-lg bg-slate-950/70 p-2.5 text-slate-400">
                <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" aria-hidden="true" />
                <span>
                  <strong>Android Chrome (Phase 2 Wi-Fi ESP32) :</strong> Pour connecter{' '}
                  <code>{activeProfile.mdnsHost}</code> depuis une PWA HTTPS, vérifiez que la permission{' '}
                  <em>Appareils à proximité</em> est autorisée dans les paramètres de Chrome Android.
                </span>
              </div>
            </div>
          </div>
        )}

        {/* ONGLET 2 : MICRO PIANO ACOUSTIQUE */}
        {activeTab === 'mic' && (
          <div id="panel-mic" role="tabpanel" aria-labelledby="tab-mic">
            <AcousticMicPanel />
          </div>
        )}

        {/* ONGLET 3 : ESP32 & OTA */}
        {activeTab === 'esp32' && (
          <div id="panel-esp32" role="tabpanel" aria-labelledby="tab-esp32">
            <Esp32AdminPanel />
          </div>
        )}

        {/* ONGLET 3 : SMART FIT */}
        {activeTab === 'smartfit' && (
          <div id="panel-smartfit" role="tabpanel" aria-labelledby="tab-smartfit" className="space-y-4">
            <div>
              <label htmlFor="smartfit-strategy" className="mb-1.5 block text-xs font-medium text-slate-300">
                Stratégie d’adaptation 61 touches (Startone MK-300 : Do2–Do7)
              </label>
              <select
                id="smartfit-strategy"
                value={smartFitMode}
                onChange={(e) => setSmartFitMode(e.target.value as SmartFitMode)}
                className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100"
              >
                <option value="auto">Automatique (Transposition globale si possible, sinon Repli d’octave)</option>
                <option value="transpose">Transposition d’octave globale prioritaire</option>
                <option value="fold">Repli d’octave localisé uniquement</option>
                <option value="strict">Strict (aucune adaptation — masquer notes hors clavier)</option>
              </select>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm space-y-2">
              <p className="font-semibold text-slate-100">
                Analyse sur « {activeSong.metadata.title} »
              </p>
              <dl className="grid grid-cols-2 gap-2 text-xs text-slate-300 sm:grid-cols-4">
                <div className="rounded-lg bg-slate-950/70 p-2.5">
                  <dt className="text-slate-500">Stratégie appliquée</dt>
                  <dd className="mt-0.5 font-semibold text-cyan-300">{adaptedView.report.strategy}</dd>
                </div>
                <div className="rounded-lg bg-slate-950/70 p-2.5">
                  <dt className="text-slate-500">Notes hors plage</dt>
                  <dd className="mt-0.5 font-semibold text-amber-300">
                    {adaptedView.report.outOfRangeSourceCount} / {adaptedView.report.totalNotes}
                  </dd>
                </div>
                <div className="rounded-lg bg-slate-950/70 p-2.5">
                  <dt className="text-slate-500">Notes adaptées</dt>
                  <dd className="mt-0.5 font-semibold text-emerald-300">
                    {adaptedView.report.adaptedCount}
                  </dd>
                </div>
                <div className="rounded-lg bg-slate-950/70 p-2.5">
                  <dt className="text-slate-500">Doublures absorbées</dt>
                  <dd className="mt-0.5 font-semibold text-slate-200">
                    {adaptedView.report.absorbedCount}
                  </dd>
                </div>
              </dl>
              <p className="text-xs text-slate-400">
                Les hauteurs d’origine restent intactes dans le <code>SongDocument</code> pour le Yamaha Arius 88 touches.
              </p>
            </div>
          </div>
        )}

        {/* ONGLET 3 : AUDIO & APPARENCE */}
        {activeTab === 'audio' && (
          <div id="panel-audio" role="tabpanel" aria-labelledby="tab-audio" className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="right-vol" className="mb-1 flex justify-between text-xs font-medium text-slate-300">
                  <span>Volume Main Droite</span>
                  <span>{Math.round(rightVolume * 100)} %</span>
                </label>
                <input
                  id="right-vol"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={rightVolume}
                  onChange={(e) => setAudioSettings({ rightVolume: Number(e.target.value) })}
                  className="w-full cursor-pointer"
                />
              </div>

              <div>
                <label htmlFor="left-vol" className="mb-1 flex justify-between text-xs font-medium text-slate-300">
                  <span>Volume Main Gauche</span>
                  <span>{Math.round(leftVolume * 100)} %</span>
                </label>
                <input
                  id="left-vol"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={leftVolume}
                  onChange={(e) => setAudioSettings({ leftVolume: Number(e.target.value) })}
                  className="w-full cursor-pointer"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="palette-select" className="mb-1 block text-xs font-medium text-slate-300">
                  Palette de couleurs (Cascade & LEDs)
                </label>
                <select
                  id="palette-select"
                  value={paletteId}
                  onChange={(e) => setPaletteId(e.target.value as ColorPaletteId)}
                  className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100"
                >
                  {Object.values(COLOR_PALETTES).map((pal) => (
                    <option key={pal.id} value={pal.id}>
                      {pal.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="note-labels-select" className="mb-1 block text-xs font-medium text-slate-300">
                  Noms de notes affichés
                </label>
                <select
                  id="note-labels-select"
                  value={showNoteLabels}
                  onChange={(e) => setShowNoteLabels(e.target.value as NoteLabelMode)}
                  className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100"
                >
                  <option value="fr">Français (Do / Ré / Mi…)</option>
                  <option value="en">Anglais (C / D / E…)</option>
                  <option value="off">Masqués</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="brightness-slider" className="mb-1 flex justify-between text-xs font-medium text-slate-300">
                <span>Luminosité maximale LED (plafond sécurité 5V : {HARD_MAX_BRIGHTNESS_PCT} %)</span>
                <span>{simulatedBrightnessPct} %</span>
              </label>
              <input
                id="brightness-slider"
                type="range"
                min={10}
                max={HARD_MAX_BRIGHTNESS_PCT}
                step={5}
                value={simulatedBrightnessPct}
                onChange={(e) =>
                  setAudioSettings({
                    simulatedBrightnessPct: Math.min(HARD_MAX_BRIGHTNESS_PCT, Number(e.target.value)),
                  })
                }
                className="w-full cursor-pointer"
              />
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/50 p-3 text-xs text-slate-400">
              <ShieldAlert className="h-4 w-4 shrink-0 text-cyan-300" aria-hidden="true" />
              <span>
                Moteur audio :{' '}
                <strong className="text-slate-200">
                  {soundFontStatus === 'ready'
                    ? 'SplendidGrandPiano (SoundFont acoustique chargé)'
                    : soundFontStatus === 'loading'
                      ? 'Chargement SoundFont… (synthé local actif en attendant)'
                      : 'Synthétiseur polyphonique WebAudio local (100 % hors-ligne)'}
                </strong>
              </span>
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}

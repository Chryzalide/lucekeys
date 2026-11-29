import {
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { sharedAudioEngine } from '../audio/pianoAudio.js';
import { sharedPlaybackController } from '../engine/playbackController.js';
import { useAppStore, type FreeEffectMode } from '../store/useAppStore.js';

function formatTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function TransportControls() {
  const uiMode = useAppStore((s) => s.uiMode);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const isWaiting = useAppStore((s) => s.isWaiting);
  const practiceMode = useAppStore((s) => s.practiceMode);
  const handFilter = useAppStore((s) => s.handFilter);
  const tempoPct = useAppStore((s) => s.tempoPct);
  const freeEffect = useAppStore((s) => s.freeEffect);
  const currentTimeMs = useAppStore((s) => s.currentTimeMs);
  const totalDurationMs = useAppStore((s) => s.totalDurationMs);
  const loopEnabled = useAppStore((s) => s.loopEnabled);
  const loopStartMs = useAppStore((s) => s.loopStartMs);
  const loopEndMs = useAppStore((s) => s.loopEndMs);
  const stats = useAppStore((s) => s.stats);
  const metronomeEnabled = useAppStore((s) => s.metronomeEnabled);
  const audioMuted = useAppStore((s) => s.audioMuted);

  const setPlaybackSnapshot = useAppStore((s) => s.setPlaybackSnapshot);
  const setPracticeMode = useAppStore((s) => s.setPracticeMode);
  const setHandFilter = useAppStore((s) => s.setHandFilter);
  const setTempoPct = useAppStore((s) => s.setTempoPct);
  const setFreeEffect = useAppStore((s) => s.setFreeEffect);
  const setLoopPoints = useAppStore((s) => s.setLoopPoints);
  const setAudioSettings = useAppStore((s) => s.setAudioSettings);

  const togglePlay = () => {
    void sharedAudioEngine.ensureReady();
    if (practiceMode === 'free') {
      setPracticeMode('wait-for-me');
      setPlaybackSnapshot({ isPlaying: true });
      return;
    }
    setPlaybackSnapshot({ isPlaying: !isPlaying });
  };

  if (uiMode === 'zen') {
    return (
      <section
        aria-label="Commandes de pratique simplifiées"
        className="border-t border-slate-800 bg-[#0f1520] px-4 py-3"
      >
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          {/* 1. Jouer / Pause & Début */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={togglePlay}
              className={`inline-flex min-h-[54px] min-w-[140px] items-center justify-center gap-2.5 rounded-2xl px-5 text-base font-bold shadow-lg transition ${
                isPlaying
                  ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  : 'bg-cyan-400 text-slate-950 hover:bg-cyan-300'
              }`}
            >
              {isPlaying ? (
                <>
                  <Pause className="h-5 w-5" aria-hidden="true" />
                  <span>{isWaiting ? 'En attente…' : 'Pause'}</span>
                </>
              ) : (
                <>
                  <Play className="h-5 w-5" aria-hidden="true" />
                  <span>Jouer</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => sharedPlaybackController.resetSong()}
              aria-label="Revenir au début du morceau"
              className="inline-flex min-h-[54px] min-w-[54px] items-center justify-center rounded-2xl border border-slate-700 bg-slate-800 text-slate-100 transition hover:bg-slate-700"
            >
              <RotateCcw className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          {/* 2. Attendre mes notes (Wait-for-me) */}
          <button
            type="button"
            aria-pressed={practiceMode === 'wait-for-me'}
            onClick={() =>
              setPracticeMode(practiceMode === 'wait-for-me' ? 'play-along' : 'wait-for-me')
            }
            className={`inline-flex min-h-[54px] items-center rounded-2xl px-4 text-sm font-semibold ring-1 transition ${
              practiceMode === 'wait-for-me'
                ? 'bg-emerald-500/20 text-emerald-200 ring-emerald-400/50'
                : 'bg-slate-800 text-slate-300 ring-slate-700'
            }`}
          >
            {practiceMode === 'wait-for-me' ? '✓ Attendre mes notes' : 'Rythme continu'}
          </button>

          {/* 3. Travail Mains séparées */}
          <div role="group" aria-label="Choix de la main" className="flex items-center gap-1.5">
            {([
              { id: 'L', label: 'Main G' },
              { id: 'R', label: 'Main D' },
              { id: 'both', label: '2 Mains' },
            ] as const).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={handFilter === item.id}
                onClick={() => setHandFilter(item.id)}
                className={`min-h-[54px] rounded-2xl px-4 text-sm font-semibold transition ${
                  handFilter === item.id
                    ? 'bg-cyan-500/25 text-cyan-100 ring-1 ring-cyan-400/50'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* 4. Vitesse simple */}
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-slate-300">Vitesse : {tempoPct} %</span>
            <button
              type="button"
              onClick={() => setTempoPct(65)}
              className={`min-h-[48px] rounded-xl px-3 text-sm font-semibold ${
                tempoPct === 65 ? 'bg-cyan-500/25 text-cyan-200 ring-1 ring-cyan-400/50' : 'bg-slate-800 text-slate-300'
              }`}
            >
              Lent
            </button>
            <button
              type="button"
              onClick={() => setTempoPct(100)}
              className={`min-h-[48px] rounded-xl px-3 text-sm font-semibold ${
                tempoPct === 100 ? 'bg-cyan-500/25 text-cyan-200 ring-1 ring-cyan-400/50' : 'bg-slate-800 text-slate-300'
              }`}
            >
              Normal
            </button>
          </div>
        </div>
      </section>
    );
  }

  // MODE STUDIO COMPLET
  return (
    <section
      aria-label="Barre de contrôle Studio"
      className="border-t border-slate-800 bg-[#0f1520] px-4 py-2.5"
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-2.5">
        {/* Timeline seek */}
        {practiceMode !== 'free' && (
          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span className="w-11 text-right font-mono">{formatTime(currentTimeMs)}</span>
            <label htmlFor="song-seek" className="visually-hidden">
              Position dans le morceau
            </label>
            <input
              id="song-seek"
              type="range"
              min={0}
              max={Math.max(100, totalDurationMs)}
              value={Math.min(currentTimeMs, Math.max(100, totalDurationMs))}
              onChange={(e) => sharedPlaybackController.seek(Number(e.target.value))}
              className="h-2 flex-1 cursor-pointer"
            />
            <span className="w-11 font-mono">{formatTime(totalDurationMs)}</span>
            <span className="hidden rounded-lg bg-slate-800 px-2 py-0.5 font-mono text-emerald-300 sm:inline">
              {stats.accuracyPct}% • Série {stats.streak}
            </span>
          </div>
        )}

        {/* Boutons Studio */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Play / Pause / Reset + Mode de jeu */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-sm font-bold transition ${
                isPlaying
                  ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  : 'bg-cyan-400 text-slate-950 hover:bg-cyan-300'
              }`}
            >
              {isPlaying ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
              <span>{isPlaying ? (isWaiting ? 'Attend note…' : 'Pause') : 'Jouer'}</span>
            </button>

            <button
              type="button"
              onClick={() => sharedPlaybackController.resetSong()}
              aria-label="Recommencer au début"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </button>

            <div role="group" aria-label="Mode de jeu" className="flex rounded-xl bg-slate-900 p-1 ring-1 ring-slate-800">
              {([
                { id: 'wait-for-me', label: 'Wait-for-me' },
                { id: 'play-along', label: 'Rythme' },
                { id: 'free', label: 'Libre' },
              ] as const).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={practiceMode === m.id}
                  onClick={() => setPracticeMode(m.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    practiceMode === m.id
                      ? 'bg-cyan-500/25 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {practiceMode === 'free' && (
              <div className="flex items-center gap-1.5">
                <label htmlFor="free-effect-select" className="text-xs text-slate-400">
                  Effet :
                </label>
                <select
                  id="free-effect-select"
                  value={freeEffect}
                  onChange={(e) => setFreeEffect(e.target.value as FreeEffectMode)}
                  className="min-h-[38px] rounded-xl border border-slate-700 bg-slate-900 px-2.5 text-xs text-slate-100"
                >
                  <option value="velocity">Vélocité dynamique</option>
                  <option value="hand">Couleur par main</option>
                  <option value="trail">Traînée de fondu</option>
                  <option value="rainbow">Arc-en-ciel</option>
                </select>
              </div>
            )}
          </div>

          {/* Mains + Boucle A-B + Tempo + Audio */}
          <div className="flex flex-wrap items-center gap-2">
            {practiceMode !== 'free' && (
              <>
                <div role="group" aria-label="Sélection des mains" className="flex rounded-xl bg-slate-900 p-1 ring-1 ring-slate-800">
                  {([
                    { id: 'L', label: 'MG' },
                    { id: 'R', label: 'MD' },
                    { id: 'both', label: 'MD+MG' },
                  ] as const).map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      aria-pressed={handFilter === h.id}
                      onClick={() => setHandFilter(h.id)}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                        handFilter === h.id
                          ? 'bg-cyan-500/25 text-cyan-200'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {h.label}
                    </button>
                  ))}
                </div>

                {/* Boucle A-B */}
                <div className="flex items-center gap-1 rounded-xl bg-slate-900 p-1 ring-1 ring-slate-800">
                  <button
                    type="button"
                    onClick={() => setLoopPoints({ loopStartMs: currentTimeMs })}
                    className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                    title="Définir point A ici"
                  >
                    A {loopStartMs > 0 ? formatTime(loopStartMs) : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLoopPoints({
                        loopEndMs: Math.max(loopStartMs + 500, currentTimeMs),
                        loopEnabled: true,
                      })
                    }
                    className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                    title="Définir point B ici et boucler"
                  >
                    B {loopEndMs > 0 ? formatTime(loopEndMs) : ''}
                  </button>
                  <button
                    type="button"
                    aria-pressed={loopEnabled}
                    onClick={() => setLoopPoints({ loopEnabled: !loopEnabled })}
                    aria-label="Activer ou couper la boucle A-B"
                    className={`rounded-lg p-1.5 ${
                      loopEnabled ? 'bg-cyan-500/25 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                {/* Tempo */}
                <div className="flex items-center gap-2 rounded-xl bg-slate-900 px-3 py-1.5 ring-1 ring-slate-800">
                  <label htmlFor="studio-tempo" className="text-xs font-medium text-slate-300">
                    Tempo {tempoPct}%
                  </label>
                  <input
                    id="studio-tempo"
                    type="range"
                    min={25}
                    max={200}
                    step={5}
                    value={tempoPct}
                    onChange={(e) => setTempoPct(Number(e.target.value))}
                    className="w-24 cursor-pointer"
                  />
                </div>
              </>
            )}

            <button
              type="button"
              aria-pressed={metronomeEnabled}
              onClick={() => setAudioSettings({ metronomeEnabled: !metronomeEnabled })}
              className={`min-h-[38px] rounded-xl px-2.5 text-xs font-semibold ring-1 ${
                metronomeEnabled
                  ? 'bg-cyan-500/20 text-cyan-200 ring-cyan-400/40'
                  : 'bg-slate-900 text-slate-400 ring-slate-800'
              }`}
            >
              Métronome
            </button>

            <button
              type="button"
              aria-pressed={audioMuted}
              onClick={() => setAudioSettings({ audioMuted: !audioMuted })}
              aria-label={audioMuted ? 'Réactiver le son' : 'Couper le son'}
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl bg-slate-900 text-slate-200 ring-1 ring-slate-800 hover:bg-slate-800"
            >
              {audioMuted ? (
                <VolumeX className="h-4 w-4 text-rose-400" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4 text-emerald-300" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

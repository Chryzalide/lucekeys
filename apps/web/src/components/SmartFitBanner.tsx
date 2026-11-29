import { ArrowLeftRight } from 'lucide-react';
import {
  computeAdaptedSongView,
  selectActiveProfile,
  selectActiveSong,
  useAppStore,
} from '../store/useAppStore.js';

interface SmartFitBannerProps {
  onOpenSettings: () => void;
}

export function SmartFitBanner({ onOpenSettings }: SmartFitBannerProps) {
  const uiMode = useAppStore((s) => s.uiMode);
  const profile = useAppStore(selectActiveProfile);
  const song = useAppStore(selectActiveSong);
  const smartFitMode = useAppStore((s) => s.smartFitMode);

  if (uiMode !== 'studio') return null;

  const view = computeAdaptedSongView(song, profile, smartFitMode);
  const { report } = view;
  if (report.outOfRangeSourceCount === 0) return null;

  let summary = '';
  if (report.strategy === 'global-transpose') {
    const oct = report.globalShiftSemitones / 12;
    summary = `Transposition globale appliquée (${oct > 0 ? `+${oct}` : oct} octave${Math.abs(oct) > 1 ? 's' : ''}) — 100 % jouable sur 61 touches.`;
  } else if (report.strategy === 'octave-fold') {
    summary = `${report.adaptedCount} notes hors plage repliées à l'octave (${report.absorbedCount} doublure${report.absorbedCount > 1 ? 's' : ''} absorbée${report.absorbedCount > 1 ? 's' : ''}) — fichier source préservé.`;
  } else if (report.strategy === 'strict-clip') {
    summary = `Mode strict : ${report.unplayableCount} notes hors clavier masquées.`;
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-950/35 px-4 py-1.5 text-xs text-amber-200">
      <div className="flex items-center gap-2">
        <ArrowLeftRight className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
        <span>
          <strong>Smart Fit ({profile.keyCount}t) :</strong> {summary}
        </span>
      </div>
      <button
        type="button"
        onClick={onOpenSettings}
        className="rounded-lg bg-amber-500/20 px-2.5 py-1 font-semibold text-amber-100 ring-1 ring-amber-400/40 hover:bg-amber-500/30"
      >
        Inspecter / Régler
      </button>
    </div>
  );
}

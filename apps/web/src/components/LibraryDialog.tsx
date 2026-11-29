import { useState, type DragEvent } from 'react';
import {
  exportSongToJsonString,
  exportSongToMidiBytes,
  importSongFromBytes,
  midiToFrenchName,
} from '@lucekeys/music-core';
import type { SongDocument } from '@lucekeys/shared-protocol';
import {
  Download,
  FileAudio,
  Music,
  Search,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore.js';
import { ModalDialog } from './ModalDialog.js';

interface LibraryDialogProps {
  open: boolean;
  onClose: () => void;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function LibraryDialog({ open, onClose }: LibraryDialogProps) {
  const songs = useAppStore((s) => s.songs);
  const activeSongId = useAppStore((s) => s.activeSongId);
  const progressMap = useAppStore((s) => s.progressMap);
  const uiMode = useAppStore((s) => s.uiMode);

  const selectSong = useAppStore((s) => s.selectSong);
  const addOrUpdateSong = useAppStore((s) => s.addOrUpdateSong);
  const removeSong = useAppStore((s) => s.removeSong);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);

  const [query, setQuery] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setImportError(null);
    setImportSuccess(null);

    for (const file of Array.from(files)) {
      if (/\.(mp3|wav|m4a|ogg|flac)$/i.test(file.name)) {
        setImportError(
          `Transcription IA Audio → MIDI (« ${file.name} ») prévue en Phase 3. En Phase 1, utilisez .mid, .kar, .musicxml, .mxl, .abc ou .lucekeys.json.`,
        );
        continue;
      }
      try {
        const buffer = await file.arrayBuffer();
        const song = importSongFromBytes(new Uint8Array(buffer), file.name);
        await addOrUpdateSong(song);
        setImportSuccess(
          `« ${song.metadata.title} » importé (${song.notes.length} notes, ${song.metadata.sourceFormat.toUpperCase()}).`,
        );
      } catch (err) {
        setImportError(err instanceof Error ? err.message : `Erreur import de ${file.name}`);
      }
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    void handleFiles(e.dataTransfer.files);
  };

  const filteredSongs = songs.filter((s) => {
    const prog = progressMap[s.id];
    if (onlyFavorites && !prog?.favorite) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      s.metadata.title.toLowerCase().includes(q) ||
      (s.metadata.composer?.toLowerCase().includes(q) ?? false)
    );
  });

  const handleExportMidi = (song: SongDocument) => {
    const bytes = exportSongToMidiBytes(song);
    const copy = new Uint8Array(bytes);
    triggerDownload(
      new Blob([copy], { type: 'audio/midi' }),
      `${song.metadata.title.replace(/[^\w\- ]+/g, '_')}.mid`,
    );
  };

  const handleExportJson = (song: SongDocument) => {
    const json = exportSongToJsonString(song);
    triggerDownload(
      new Blob([json], { type: 'application/json' }),
      `${song.metadata.title.replace(/[^\w\- ]+/g, '_')}.lucekeys.json`,
    );
  };

  return (
    <ModalDialog open={open} onClose={onClose} title="Bibliothèque & Import de partitions">
      <div className="space-y-4">
        {/* Zone d'import symbolique */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-2xl border-2 border-dashed p-5 text-center transition ${
            isDragging
              ? 'border-cyan-400 bg-cyan-950/30'
              : 'border-slate-700 bg-slate-900/60'
          }`}
        >
          <Upload className="mx-auto mb-2 h-7 w-7 text-cyan-300" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-100">
            Glissez une partition ou un fichier MIDI ici
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Formats Phase 1 supportés : <strong>.mid, .kar, .musicxml, .mxl (MuseScore), .abc, .lucekeys.json</strong>
          </p>
          <label className="mt-3 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl bg-cyan-500/20 px-4 py-2 text-sm font-semibold text-cyan-200 ring-1 ring-cyan-400/40 hover:bg-cyan-500/30">
            <span>Choisir un fichier…</span>
            <input
              type="file"
              multiple
              accept=".mid,.midi,.kar,.musicxml,.xml,.mxl,.abc,.json,.mp3,.wav,.m4a,.ogg,.flac"
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = '';
              }}
              className="visually-hidden"
            />
          </label>
          <p className="mt-2.5 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
            <FileAudio className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Import audio IA (.mp3 / .wav / .flac) activé en Phase 3.</span>
          </p>
        </div>

        {importError && (
          <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-rose-200">
            {importError}
          </div>
        )}
        {importSuccess && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/40 p-3 text-xs text-emerald-200">
            {importSuccess}
          </div>
        )}

        {/* Recherche & Favoris */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1">
            <label htmlFor="library-search" className="visually-hidden">
              Rechercher un morceau
            </label>
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="library-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher par titre ou compositeur…"
              className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 pr-3 pl-9 text-sm text-slate-100"
            />
          </div>
          <button
            type="button"
            aria-pressed={onlyFavorites}
            onClick={() => setOnlyFavorites(!onlyFavorites)}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-sm font-medium ring-1 ${
              onlyFavorites
                ? 'bg-amber-500/20 text-amber-200 ring-amber-400/50'
                : 'bg-slate-900 text-slate-300 ring-slate-700'
            }`}
          >
            <Star className="h-4 w-4" aria-hidden="true" />
            <span>Favoris</span>
          </button>
        </div>

        {/* Liste des morceaux */}
        <ul className="space-y-2">
          {filteredSongs.map((song) => {
            const isSelected = song.id === activeSongId;
            const prog = progressMap[song.id];
            const minName = midiToFrenchName(song.metadata.midiRange.min);
            const maxName = midiToFrenchName(song.metadata.midiRange.max);

            return (
              <li
                key={song.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 transition ${
                  isSelected
                    ? 'border-cyan-400/60 bg-cyan-950/30'
                    : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    selectSong(song.id);
                    onClose();
                  }}
                  className="flex min-w-[200px] flex-1 items-center gap-3 text-left"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-cyan-300">
                    <Music className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-100">{song.metadata.title}</p>
                    <p className="truncate text-xs text-slate-400">
                      {song.metadata.composer || 'Compositeur inconnu'} • {song.notes.length} notes ({minName}–{maxName}) •{' '}
                      <span className="uppercase">{song.metadata.sourceFormat}</span>
                      {prog && prog.playCount > 0 && ` • Record ${prog.bestAccuracyPct}%`}
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-pressed={Boolean(prog?.favorite)}
                    aria-label={prog?.favorite ? `Retirer ${song.metadata.title} des favoris` : `Ajouter ${song.metadata.title} aux favoris`}
                    onClick={() => void toggleFavorite(song.id)}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800"
                  >
                    <Star
                      className={`h-4 w-4 ${prog?.favorite ? 'fill-amber-400 text-amber-400' : ''}`}
                      aria-hidden="true"
                    />
                  </button>

                  {uiMode === 'studio' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleExportMidi(song)}
                        title="Exporter en MIDI Type 1 propre (.mid)"
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 px-2.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>.mid</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportJson(song)}
                        title="Exporter en SongDocument (.lucekeys.json)"
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 px-2.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>.json</span>
                      </button>
                    </>
                  )}

                  {song.metadata.sourceFormat !== 'demo' && (
                    <button
                      type="button"
                      onClick={() => void removeSong(song.id)}
                      aria-label={`Supprimer ${song.metadata.title}`}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-rose-400 hover:bg-rose-950/50"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </ModalDialog>
  );
}

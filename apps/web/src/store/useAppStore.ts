import {
  DEMO_SONGS,
  applySmartFit,
  type AdaptedSongView,
  type HandFilter,
  type PracticeMode,
  type PracticeStats,
  type SmartFitMode,
} from '@lucekeys/music-core';
import type {
  AcousticMicState,
  ColorPaletteId,
  Esp32Status,
  HardwareProfile,
  MidiDeviceInfo,
  SongDocument,
  UiMode,
} from '@lucekeys/shared-protocol';
import {
  DEFAULT_HARDWARE_PROFILES,
  HARD_MAX_BRIGHTNESS_PCT,
} from '@lucekeys/shared-protocol';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SoundFontStatus } from '../audio/pianoAudio.js';
import type { Esp32ConnectionState } from '../hardware/esp32LedSink.js';
import {
  deleteSongFromDb,
  initializeLibraryStore,
  saveProfileToDb,
  saveProgressToDb,
  saveSongToDb,
  type SongProgressRecord,
} from '../storage/libraryDb.js';

export type FreeEffectMode = 'hand' | 'velocity' | 'trail' | 'rainbow';
export type NoteLabelMode = 'fr' | 'en' | 'off';

export interface AppState {
  // Bibliothèque & profils (non persistés dans localStorage, stockés dans IndexedDB)
  initialized: boolean;
  songs: SongDocument[];
  progressMap: Record<string, SongProgressRecord>;
  profiles: HardwareProfile[];
  activeProfileId: string;
  activeSongId: string;

  // Préférences utilisateur (persistées localStorage)
  uiMode: UiMode;
  zenLocked: boolean;
  paletteId: ColorPaletteId;
  smartFitMode: SmartFitMode;
  practiceMode: PracticeMode;
  handFilter: HandFilter;
  tempoPct: number;
  freeEffect: FreeEffectMode;
  showNoteLabels: NoteLabelMode;
  rightVolume: number;
  leftVolume: number;
  metronomeEnabled: boolean;
  audioMuted: boolean;
  midiOutEnabled: boolean;
  simulatedBrightnessPct: number;
  micReferenceA4Hz: number;
  micSensitivity: number;
  micSelectedDeviceId: string | null;

  // État temps réel lecture / boucle A-B
  isPlaying: boolean;
  isWaiting: boolean;
  currentTimeMs: number;
  totalDurationMs: number;
  loopEnabled: boolean;
  loopStartMs: number;
  loopEndMs: number;
  stats: PracticeStats;
  estimatedCurrentMa: number;

  // État matériel WebMIDI & Audio
  midiSupported: boolean;
  midiConnected: boolean;
  midiInputs: MidiDeviceInfo[];
  midiOutputs: MidiDeviceInfo[];
  selectedMidiInputId: string | null;
  selectedMidiOutputId: string | null;
  midiError: string | null;
  soundFontStatus: SoundFontStatus;
  announcement: string;

  // État matériel ESP32-S3 Wi-Fi (Phase 2)
  esp32ConnectionState: Esp32ConnectionState;
  esp32RttMs: number | null;
  esp32Error: string | null;
  esp32Status: Esp32Status | null;
  esp32AutoConnect: boolean;

  // État Mode 3 Micro Piano Acoustique
  micState: AcousticMicState;
  micError: string | null;
  micAutoMutedAudio: boolean;

  // Actions
  bootstrap: () => Promise<void>;
  selectProfile: (profileId: string) => void;
  updateProfile: (profile: HardwareProfile) => Promise<void>;
  selectSong: (songId: string) => void;
  addOrUpdateSong: (song: SongDocument) => Promise<void>;
  removeSong: (songId: string) => Promise<void>;
  toggleFavorite: (songId: string) => Promise<void>;
  recordSessionStats: (accuracyPct: number) => Promise<void>;

  setUiMode: (mode: UiMode) => void;
  setZenLocked: (locked: boolean) => void;
  setPaletteId: (palette: ColorPaletteId) => void;
  setSmartFitMode: (mode: SmartFitMode) => void;
  setPracticeMode: (mode: PracticeMode) => void;
  setHandFilter: (filter: HandFilter) => void;
  setTempoPct: (pct: number) => void;
  setFreeEffect: (effect: FreeEffectMode) => void;
  setShowNoteLabels: (labels: NoteLabelMode) => void;
  setAudioSettings: (patch: Partial<{
    rightVolume: number;
    leftVolume: number;
    metronomeEnabled: boolean;
    audioMuted: boolean;
    midiOutEnabled: boolean;
    simulatedBrightnessPct: number;
  }>) => void;

  setPlaybackSnapshot: (patch: Partial<{
    isPlaying: boolean;
    isWaiting: boolean;
    currentTimeMs: number;
    totalDurationMs: number;
    stats: PracticeStats;
    estimatedCurrentMa: number;
  }>) => void;

  setLoopPoints: (patch: Partial<{ loopEnabled: boolean; loopStartMs: number; loopEndMs: number }>) => void;
  setMidiStatus: (patch: Partial<{
    midiSupported: boolean;
    midiConnected: boolean;
    midiInputs: MidiDeviceInfo[];
    midiOutputs: MidiDeviceInfo[];
    selectedMidiInputId: string | null;
    selectedMidiOutputId: string | null;
    midiError: string | null;
  }>) => void;
  setSoundFontStatus: (status: SoundFontStatus) => void;
  setEsp32State: (patch: Partial<{
    esp32ConnectionState: Esp32ConnectionState;
    esp32RttMs: number | null;
    esp32Error: string | null;
    esp32Status: Esp32Status | null;
    esp32AutoConnect: boolean;
  }>) => void;
  setMicSettings: (patch: Partial<{
    micReferenceA4Hz: number;
    micSensitivity: number;
    micSelectedDeviceId: string | null;
  }>) => void;
  setMicRuntimeState: (patch: Partial<{
    micState: AcousticMicState;
    micError: string | null;
    micAutoMutedAudio: boolean;
  }>) => void;
  announce: (msg: string) => void;
}

const EMPTY_STATS: PracticeStats = {
  hits: 0,
  misses: 0,
  accuracyPct: 100,
  streak: 0,
  bestStreak: 0,
  wrongNotesActive: [],
};

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      initialized: false,
      songs: [...DEMO_SONGS],
      progressMap: {},
      profiles: [...DEFAULT_HARDWARE_PROFILES],
      activeProfileId: 'startone-mk300',
      activeSongId: DEMO_SONGS[0]!.id,

      uiMode: 'studio',
      zenLocked: false,
      paletteId: 'studio',
      smartFitMode: 'auto',
      practiceMode: 'wait-for-me',
      handFilter: 'both',
      tempoPct: 100,
      freeEffect: 'velocity',
      showNoteLabels: 'fr',
      rightVolume: 0.9,
      leftVolume: 0.85,
      metronomeEnabled: false,
      audioMuted: false,
      midiOutEnabled: false,
      simulatedBrightnessPct: 35,
      micReferenceA4Hz: 440,
      micSensitivity: 0.55,
      micSelectedDeviceId: null,

      isPlaying: false,
      isWaiting: false,
      currentTimeMs: 0,
      totalDurationMs: DEMO_SONGS[0]!.metadata.durationMs,
      loopEnabled: false,
      loopStartMs: 0,
      loopEndMs: 0,
      stats: EMPTY_STATS,
      estimatedCurrentMa: 85.4,

      midiSupported: typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator,
      midiConnected: false,
      midiInputs: [],
      midiOutputs: [],
      selectedMidiInputId: null,
      selectedMidiOutputId: null,
      midiError: null,
      soundFontStatus: 'uninitialized',
      announcement: '',

      esp32ConnectionState: 'disconnected',
      esp32RttMs: null,
      esp32Error: null,
      esp32Status: null,
      esp32AutoConnect: false,

      micState: 'idle',
      micError: null,
      micAutoMutedAudio: false,

      bootstrap: async () => {
        try {
          const { songs, progressMap, profiles } = await initializeLibraryStore();
          const currentSongId = get().activeSongId;
          const hasCurrent = songs.some((s) => s.id === currentSongId);
          set({
            initialized: true,
            songs,
            progressMap,
            profiles,
            activeSongId: hasCurrent ? currentSongId : (songs[0]?.id ?? ''),
          });
        } catch {
          set({ initialized: true });
        }
      },

      selectProfile: (profileId) => {
        const profile = get().profiles.find((p) => p.id === profileId);
        if (!profile) return;
        set({
          activeProfileId: profile.id,
          uiMode: profile.defaultUiMode,
          zenLocked: profile.defaultUiMode === 'zen',
          simulatedBrightnessPct: profile.maxBrightnessPct,
          announcement: `Profil sélectionné : ${profile.name}`,
        });
      },

      updateProfile: async (profile) => {
        await saveProfileToDb(profile);
        set((state) => ({
          profiles: state.profiles.map((p) => (p.id === profile.id ? profile : p)),
          simulatedBrightnessPct:
            state.activeProfileId === profile.id
              ? profile.maxBrightnessPct
              : state.simulatedBrightnessPct,
        }));
      },

      selectSong: (songId) => {
        const song = get().songs.find((s) => s.id === songId);
        if (!song) return;
        set({
          activeSongId: song.id,
          isPlaying: false,
          isWaiting: false,
          currentTimeMs: 0,
          totalDurationMs: song.metadata.durationMs,
          loopEnabled: false,
          loopStartMs: 0,
          loopEndMs: 0,
          stats: EMPTY_STATS,
          announcement: `Morceau chargé : ${song.metadata.title}`,
        });
      },

      addOrUpdateSong: async (song) => {
        await saveSongToDb(song);
        set((state) => {
          const exists = state.songs.some((s) => s.id === song.id);
          const songs = exists
            ? state.songs.map((s) => (s.id === song.id ? song : s))
            : [song, ...state.songs];
          return {
            songs,
            activeSongId: song.id,
            isPlaying: false,
            currentTimeMs: 0,
            totalDurationMs: song.metadata.durationMs,
            loopEnabled: false,
            loopStartMs: 0,
            loopEndMs: 0,
            stats: EMPTY_STATS,
            announcement: `Morceau importé : ${song.metadata.title}`,
          };
        });
      },

      removeSong: async (songId) => {
        await deleteSongFromDb(songId);
        set((state) => {
          const remaining = state.songs.filter((s) => s.id !== songId);
          const nextActive =
            state.activeSongId === songId ? (remaining[0]?.id ?? '') : state.activeSongId;
          return {
            songs: remaining,
            activeSongId: nextActive,
            announcement: 'Morceau supprimé de la bibliothèque',
          };
        });
      },

      toggleFavorite: async (songId) => {
        const existing = get().progressMap[songId] ?? {
          songId,
          favorite: false,
          bestAccuracyPct: 0,
          bestTempoPct: 100,
          playCount: 0,
        };
        const updated: SongProgressRecord = { ...existing, favorite: !existing.favorite };
        await saveProgressToDb(updated);
        set((state) => ({
          progressMap: { ...state.progressMap, [songId]: updated },
        }));
      },

      recordSessionStats: async (accuracyPct) => {
        const { activeSongId, tempoPct, progressMap } = get();
        if (!activeSongId) return;
        const existing = progressMap[activeSongId] ?? {
          songId: activeSongId,
          favorite: false,
          bestAccuracyPct: 0,
          bestTempoPct: 100,
          playCount: 0,
        };
        const updated: SongProgressRecord = {
          ...existing,
          bestAccuracyPct: Math.max(existing.bestAccuracyPct, accuracyPct),
          bestTempoPct: Math.max(existing.bestTempoPct, tempoPct),
          playCount: existing.playCount + 1,
          lastPlayedAtIso: new Date().toISOString(),
        };
        await saveProgressToDb(updated);
        set((state) => ({
          progressMap: { ...state.progressMap, [activeSongId]: updated },
        }));
      },

      setUiMode: (uiMode) => set({ uiMode, zenLocked: uiMode === 'zen' }),
      setZenLocked: (zenLocked) => set({ zenLocked }),
      setPaletteId: (paletteId) => set({ paletteId }),
      setSmartFitMode: (smartFitMode) => set({ smartFitMode }),
      setPracticeMode: (practiceMode) =>
        set({
          practiceMode,
          isPlaying: practiceMode === 'free' ? false : get().isPlaying,
          announcement:
            practiceMode === 'wait-for-me'
              ? 'Mode Attendre mes notes activé'
              : practiceMode === 'play-along'
                ? 'Mode Rythme continu activé'
                : 'Mode Libre réactif activé',
        }),
      setHandFilter: (handFilter) => set({ handFilter }),
      setTempoPct: (tempoPct) => set({ tempoPct: Math.max(25, Math.min(200, tempoPct)) }),
      setFreeEffect: (freeEffect) => set({ freeEffect }),
      setShowNoteLabels: (showNoteLabels) => set({ showNoteLabels }),
      setAudioSettings: (patch) =>
        set((state) => ({
          ...state,
          ...patch,
          simulatedBrightnessPct:
            patch.simulatedBrightnessPct !== undefined
              ? Math.max(5, Math.min(HARD_MAX_BRIGHTNESS_PCT, patch.simulatedBrightnessPct))
              : state.simulatedBrightnessPct,
        })),
      setPlaybackSnapshot: (patch) => set((state) => ({ ...state, ...patch })),
      setLoopPoints: (patch) => set((state) => ({ ...state, ...patch })),
      setMidiStatus: (patch) => set((state) => ({ ...state, ...patch })),
      setSoundFontStatus: (soundFontStatus) => set({ soundFontStatus }),
      setEsp32State: (patch) => set((state) => ({ ...state, ...patch })),
      setMicSettings: (patch) =>
        set((state) => ({
          ...state,
          ...patch,
          micReferenceA4Hz:
            patch.micReferenceA4Hz !== undefined
              ? Math.max(436, Math.min(446, patch.micReferenceA4Hz))
              : state.micReferenceA4Hz,
          micSensitivity:
            patch.micSensitivity !== undefined
              ? Math.max(0, Math.min(1, patch.micSensitivity))
              : state.micSensitivity,
        })),
      setMicRuntimeState: (patch) => set((state) => ({ ...state, ...patch })),
      announce: (announcement) => set({ announcement }),
    }),
    {
      name: 'lucekeys-prefs-v1',
      partialize: (state) => ({
        activeProfileId: state.activeProfileId,
        activeSongId: state.activeSongId,
        uiMode: state.uiMode,
        zenLocked: state.zenLocked,
        paletteId: state.paletteId,
        smartFitMode: state.smartFitMode,
        practiceMode: state.practiceMode,
        handFilter: state.handFilter,
        tempoPct: state.tempoPct,
        freeEffect: state.freeEffect,
        showNoteLabels: state.showNoteLabels,
        rightVolume: state.rightVolume,
        leftVolume: state.leftVolume,
        metronomeEnabled: state.metronomeEnabled,
        audioMuted: state.audioMuted,
        midiOutEnabled: state.midiOutEnabled,
        simulatedBrightnessPct: state.simulatedBrightnessPct,
        esp32AutoConnect: state.esp32AutoConnect,
        micReferenceA4Hz: state.micReferenceA4Hz,
        micSensitivity: state.micSensitivity,
        micSelectedDeviceId: state.micSelectedDeviceId,
      }),
    },
  ),
);

export function selectActiveProfile(state: AppState): HardwareProfile {
  return (
    state.profiles.find((p) => p.id === state.activeProfileId) ?? DEFAULT_HARDWARE_PROFILES[0]!
  );
}

export function selectActiveSong(state: AppState): SongDocument {
  return state.songs.find((s) => s.id === state.activeSongId) ?? DEMO_SONGS[0]!;
}

export function computeAdaptedSongView(
  song: SongDocument,
  profile: HardwareProfile,
  mode: SmartFitMode,
): AdaptedSongView {
  return applySmartFit(song, profile, mode);
}

import type { HardwareProfile } from './hardware-profile.js';
import type { SongDocument } from './song-document.js';

export interface SongProgressRecord {
  songId: string;
  favorite: boolean;
  bestAccuracyPct: number;
  bestTempoPct: number;
  playCount: number;
  lastPlayedAtIso?: string;
  updatedAtIso?: string;
}

export type SyncStatus = 'local-only' | 'idle' | 'syncing' | 'offline' | 'error';

export interface LibrarySnapshot {
  songs: SongDocument[];
  progressMap: Record<string, SongProgressRecord>;
  profiles: HardwareProfile[];
}

/**
 * Abstraction de persistance locale-first (IndexedDB dans la PWA Open-Source).
 */
export interface ILibraryStorage {
  initialize(): Promise<LibrarySnapshot>;
  saveSong(song: SongDocument): Promise<void>;
  deleteSong(songId: string): Promise<void>;
  saveProgress(record: SongProgressRecord): Promise<void>;
  saveProfile(profile: HardwareProfile): Promise<void>;
}

/**
 * Point d'extension Open Core pour le futur backend cloud (sync PC <-> tablette Android).
 * Reste sans effet (`kind: 'none'`) dans la PWA autonome hors-ligne.
 */
export interface ISyncAdapter {
  readonly kind: 'none' | 'cloud';
  getStatus(): SyncStatus;
  onStatusChange(listener: (status: SyncStatus) => void): () => void;
  syncNow(): Promise<void>;
  pushSong(song: SongDocument): Promise<void>;
  deleteSong(songId: string): Promise<void>;
  pushProgress(record: SongProgressRecord): Promise<void>;
  pushProfile(profile: HardwareProfile): Promise<void>;
}

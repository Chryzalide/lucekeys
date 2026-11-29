import { DEMO_SONGS } from '@lucekeys/music-core';
import {
  DEFAULT_HARDWARE_PROFILES,
  parseHardwareProfile,
  parseSongDocument,
  type HardwareProfile,
  type ILibraryStorage,
  type ISyncAdapter,
  type LibrarySnapshot,
  type SongDocument,
  type SongProgressRecord,
} from '@lucekeys/shared-protocol';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export type { SongProgressRecord } from '@lucekeys/shared-protocol';

interface LuceKeysSchema extends DBSchema {
  songs: {
    key: string;
    value: SongDocument;
  };
  progress: {
    key: string;
    value: SongProgressRecord;
  };
  profiles: {
    key: string;
    value: HardwareProfile;
  };
}

const DB_NAME = 'lucekeys-db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<LuceKeysSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<LuceKeysSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<LuceKeysSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('songs')) {
          db.createObjectStore('songs', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('progress')) {
          db.createObjectStore('progress', { keyPath: 'songId' });
        }
        if (!db.objectStoreNames.contains('profiles')) {
          db.createObjectStore('profiles', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export async function initializeLibraryStore(): Promise<LibrarySnapshot> {
  const db = await getDb();

  // Pré-remplit les morceaux de démo manquants sans écraser les imports utilisateur
  const existingSongs = await db.getAll('songs');
  const existingIds = new Set(existingSongs.map((s) => s.id));
  for (const demo of DEMO_SONGS) {
    if (!existingIds.has(demo.id)) {
      await db.put('songs', demo);
    }
  }

  // Pré-remplit les profils par défaut (Startone MK-300 & Yamaha Arius)
  const existingProfiles = await db.getAll('profiles');
  const existingProfileIds = new Set(existingProfiles.map((p) => p.id));
  for (const preset of DEFAULT_HARDWARE_PROFILES) {
    if (!existingProfileIds.has(preset.id)) {
      await db.put('profiles', preset);
    }
  }

  const allSongsRaw = await db.getAll('songs');
  const validSongs: SongDocument[] = [];
  for (const s of allSongsRaw) {
    try {
      validSongs.push(parseSongDocument(s));
    } catch {
      // Ignore les entrées corrompues éventuelles
    }
  }
  validSongs.sort((a, b) =>
    a.metadata.sourceFormat === 'demo' && b.metadata.sourceFormat !== 'demo'
      ? -1
      : b.metadata.importedAtIso.localeCompare(a.metadata.importedAtIso),
  );

  const allProgress = await db.getAll('progress');
  const progressMap: Record<string, SongProgressRecord> = {};
  for (const p of allProgress) {
    progressMap[p.songId] = p;
  }

  const allProfilesRaw = await db.getAll('profiles');
  const profiles: HardwareProfile[] = [];
  for (const prof of allProfilesRaw) {
    try {
      profiles.push(parseHardwareProfile(prof));
    } catch {
      // Ignore profil invalide
    }
  }

  return {
    songs: validSongs,
    progressMap,
    profiles: profiles.length > 0 ? profiles : [...DEFAULT_HARDWARE_PROFILES],
  };
}

export async function saveSongToDb(song: SongDocument): Promise<void> {
  const db = await getDb();
  await db.put('songs', song);
}

export async function deleteSongFromDb(songId: string): Promise<void> {
  const db = await getDb();
  await db.delete('songs', songId);
  await db.delete('progress', songId);
}

export async function saveProgressToDb(record: SongProgressRecord): Promise<void> {
  const db = await getDb();
  await db.put('progress', record);
}

export async function saveProfileToDb(profile: HardwareProfile): Promise<void> {
  const db = await getDb();
  await db.put('profiles', parseHardwareProfile(profile));
}

export const localIndexedDbStorage: ILibraryStorage = {
  initialize: initializeLibraryStore,
  saveSong: saveSongToDb,
  deleteSong: deleteSongFromDb,
  saveProgress: saveProgressToDb,
  saveProfile: saveProfileToDb,
};

export const noopSyncAdapter: ISyncAdapter = {
  kind: 'none',
  getStatus: () => 'local-only',
  onStatusChange: (listener) => {
    listener('local-only');
    return () => undefined;
  },
  syncNow: async () => undefined,
  pushSong: async () => undefined,
  deleteSong: async () => undefined,
  pushProgress: async () => undefined,
  pushProfile: async () => undefined,
};

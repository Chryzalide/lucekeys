import type { Hand } from '@lucekeys/shared-protocol';
import type { AdaptedNote, AdaptedSongView } from './smart-fit.js';

export type PracticeMode = 'wait-for-me' | 'play-along' | 'free';
export type HandFilter = 'both' | Hand;

export interface PracticeEngineConfig {
  mode: PracticeMode;
  handFilter: HandFilter;
  tempoPct: number;
  chordWindowMs: number;
  earlyHitToleranceMs: number;
  acousticMode: boolean;
  loopEnabled: boolean;
  loopStartMs: number;
  loopEndMs: number;
}

export interface PlaybackTrigger {
  note: AdaptedNote;
  isTargetHand: boolean;
}

export interface PracticeStepResult {
  currentTimeMs: number;
  isPlaying: boolean;
  isWaiting: boolean;
  finished: boolean;
  loopWrapped: boolean;
  expectedNotes: AdaptedNote[];
  activeSongNotes: AdaptedNote[];
  playbackTriggers: PlaybackTrigger[];
}

export interface UserNoteResult {
  matched: boolean;
  wrong: boolean;
  matchedNote?: AdaptedNote;
}

export interface PracticeStats {
  hits: number;
  misses: number;
  accuracyPct: number;
  streak: number;
  bestStreak: number;
  wrongNotesActive: number[];
}

export class PracticeEngine {
  private view: AdaptedSongView | null = null;
  private allPlayableNotes: AdaptedNote[] = [];
  private targetNotes: AdaptedNote[] = [];
  private totalDurationMs = 0;

  private config: PracticeEngineConfig = {
    mode: 'wait-for-me',
    handFilter: 'both',
    tempoPct: 100,
    chordWindowMs: 60,
    earlyHitToleranceMs: 150,
    acousticMode: false,
    loopEnabled: false,
    loopStartMs: 0,
    loopEndMs: 0,
  };

  private currentTimeMs = 0;
  private isPlaying = false;
  private isWaiting = false;
  private cursorIndex = 0;

  private acknowledgedNoteIds = new Set<number>();
  private triggeredPlaybackIds = new Set<number>();
  private userPressedNotes = new Map<number, number>();
  private wrongNotesActive = new Set<number>();

  private hits = 0;
  private misses = 0;
  private streak = 0;
  private bestStreak = 0;

  public loadSong(view: AdaptedSongView): void {
    this.view = view;
    this.allPlayableNotes = view.notes
      .filter((n) => !n.outOfRange)
      .sort((a, b) => a.startMs - b.startMs || a.midi - b.midi);
    this.totalDurationMs = this.allPlayableNotes.reduce(
      (max, n) => Math.max(max, n.startMs + n.durationMs),
      view.sourceSong.metadata.durationMs,
    );
    this.rebuildTargetNotes();
    this.reset();
  }

  public updateConfig(patch: Partial<PracticeEngineConfig>): void {
    const prevFilter = this.config.handFilter;
    const prevMode = this.config.mode;
    this.config = { ...this.config, ...patch };
    this.config.tempoPct = Math.max(25, Math.min(200, this.config.tempoPct));

    if (prevFilter !== this.config.handFilter) {
      this.rebuildTargetNotes();
      this.syncCursorToCurrentTime();
    }
    if (prevMode !== this.config.mode && this.config.mode !== 'wait-for-me') {
      this.isWaiting = false;
    }
  }

  public getConfig(): PracticeEngineConfig {
    return { ...this.config };
  }

  public getView(): AdaptedSongView | null {
    return this.view;
  }

  public getTotalDurationMs(): number {
    return this.totalDurationMs;
  }

  public getCurrentTimeMs(): number {
    return this.currentTimeMs;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getIsWaiting(): boolean {
    return this.isWaiting;
  }

  public getUserPressedNotes(): ReadonlyMap<number, number> {
    return this.userPressedNotes;
  }

  public setPlaying(playing: boolean): void {
    if (playing && this.currentTimeMs >= this.totalDurationMs && this.totalDurationMs > 0) {
      this.seek(0);
    }
    this.isPlaying = playing;
    if (!playing) {
      this.isWaiting = false;
    }
  }

  public reset(): void {
    this.currentTimeMs = 0;
    this.isPlaying = false;
    this.isWaiting = false;
    this.cursorIndex = 0;
    this.acknowledgedNoteIds.clear();
    this.triggeredPlaybackIds.clear();
    this.wrongNotesActive.clear();
    this.hits = 0;
    this.misses = 0;
    this.streak = 0;
    this.bestStreak = 0;
  }

  public seek(timeMs: number): void {
    const clamped = Math.max(0, Math.min(this.totalDurationMs, timeMs));
    this.currentTimeMs = clamped;
    this.isWaiting = false;
    this.syncCursorToCurrentTime();

    this.triggeredPlaybackIds.clear();
    for (const note of this.allPlayableNotes) {
      if (note.startMs < clamped - 1) {
        this.triggeredPlaybackIds.add(note.id);
      }
    }
  }

  private rebuildTargetNotes(): void {
    const filter = this.config.handFilter;
    this.targetNotes = this.allPlayableNotes.filter(
      (n) => !n.absorbed && (filter === 'both' || n.hand === filter),
    );
  }

  private syncCursorToCurrentTime(): void {
    this.acknowledgedNoteIds.clear();
    let idx = 0;
    while (idx < this.targetNotes.length && this.targetNotes[idx]!.startMs < this.currentTimeMs - 1) {
      this.acknowledgedNoteIds.add(this.targetNotes[idx]!.id);
      idx++;
    }
    this.cursorIndex = idx;
  }

  private isTargetHandNote(note: AdaptedNote): boolean {
    return this.config.handFilter === 'both' || note.hand === this.config.handFilter;
  }

  public step(dtMs: number): PracticeStepResult {
    let finished = false;
    let loopWrapped = false;
    const playbackTriggers: PlaybackTrigger[] = [];

    if (this.isPlaying && this.config.mode !== 'free' && this.view) {
      const scaledDt = Math.max(0, dtMs) * (this.config.tempoPct / 100);
      const proposedTimeMs = this.currentTimeMs + scaledDt;

      if (this.config.mode === 'wait-for-me') {
        while (
          this.cursorIndex < this.targetNotes.length &&
          this.acknowledgedNoteIds.has(this.targetNotes[this.cursorIndex]!.id)
        ) {
          this.cursorIndex++;
        }

        const anchor = this.targetNotes[this.cursorIndex];
        if (anchor && proposedTimeMs >= anchor.startMs) {
          this.currentTimeMs = Math.max(this.currentTimeMs, anchor.startMs);
          this.isWaiting = true;
        } else {
          this.isWaiting = false;
          this.currentTimeMs = proposedTimeMs;
        }
      } else {
        this.isWaiting = false;
        this.currentTimeMs = proposedTimeMs;
        while (
          this.cursorIndex < this.targetNotes.length &&
          this.targetNotes[this.cursorIndex]!.startMs < this.currentTimeMs - 220
        ) {
          this.cursorIndex++;
        }
      }

      // Déclenchement audio des notes atteintes à `currentTimeMs`
      for (const note of this.allPlayableNotes) {
        if (note.startMs > this.currentTimeMs) {
          break;
        }
        if (!this.triggeredPlaybackIds.has(note.id)) {
          this.triggeredPlaybackIds.add(note.id);
          playbackTriggers.push({
            note,
            isTargetHand: this.isTargetHandNote(note),
          });
        }
      }

      // Boucle A-B
      if (
        this.config.loopEnabled &&
        this.config.loopEndMs > this.config.loopStartMs &&
        !this.isWaiting &&
        this.currentTimeMs >= this.config.loopEndMs
      ) {
        this.seek(this.config.loopStartMs);
        loopWrapped = true;
      } else if (!this.isWaiting && this.currentTimeMs >= this.totalDurationMs) {
        this.currentTimeMs = this.totalDurationMs;
        this.isPlaying = false;
        finished = true;
      }
    }

    const expectedNotes = this.computeExpectedNotes();
    const activeSongNotes = this.computeActiveSongNotes();

    return {
      currentTimeMs: this.currentTimeMs,
      isPlaying: this.isPlaying,
      isWaiting: this.isWaiting,
      finished,
      loopWrapped,
      expectedNotes,
      activeSongNotes,
      playbackTriggers,
    };
  }

  private computeExpectedNotes(): AdaptedNote[] {
    if (this.config.mode === 'free' || !this.view) {
      return [];
    }
    const anchor = this.targetNotes[this.cursorIndex];
    if (!anchor) return [];

    // En attente, ou lorsqu'une note approche à moins de 180 ms, on illumine le prochain accord attendu
    const horizonMs = this.isWaiting
      ? anchor.startMs + this.config.chordWindowMs
      : this.currentTimeMs + 180;

    if (anchor.startMs > horizonMs) {
      return [];
    }

    const out: AdaptedNote[] = [];
    const groupCap = anchor.startMs + this.config.chordWindowMs;
    for (let i = this.cursorIndex; i < this.targetNotes.length; i++) {
      const n = this.targetNotes[i]!;
      if (n.startMs > groupCap) break;
      if (!this.acknowledgedNoteIds.has(n.id)) {
        out.push(n);
      }
    }
    return out;
  }

  private computeActiveSongNotes(): AdaptedNote[] {
    if (this.config.mode === 'free' || !this.view) {
      return [];
    }
    const t = this.currentTimeMs;
    const active: AdaptedNote[] = [];
    for (const n of this.allPlayableNotes) {
      if (n.startMs > t) break;
      if (n.startMs + n.durationMs >= t) {
        active.push(n);
      }
    }
    return active;
  }

  public getMonitoringNotes(): { expected: number[]; lookahead: number[] } {
    if (!this.view || this.config.mode === 'free' || !this.isPlaying) {
      return { expected: [], lookahead: [] };
    }

    const expected: number[] = [];
    const expectedSet = new Set<number>();
    const lookahead: number[] = [];
    const lookaheadSet = new Set<number>();

    if (this.config.mode === 'wait-for-me') {
      const anchor = this.targetNotes[this.cursorIndex];
      if (!anchor) {
        return { expected, lookahead };
      }

      const groupCap = anchor.startMs + this.config.chordWindowMs;
      const horizonMs = this.currentTimeMs + this.config.earlyHitToleranceMs;
      const isCurrentReady = this.isWaiting || anchor.startMs <= horizonMs;

      let idx = this.cursorIndex;
      if (isCurrentReady) {
        for (; idx < this.targetNotes.length; idx++) {
          const n = this.targetNotes[idx]!;
          if (n.startMs > groupCap) break;
          if (!this.acknowledgedNoteIds.has(n.id) && !expectedSet.has(n.midi)) {
            expectedSet.add(n.midi);
            expected.push(n.midi);
          }
        }
      }

      const refMs = Math.max(this.currentTimeMs, anchor.startMs);
      while (idx < this.targetNotes.length && this.acknowledgedNoteIds.has(this.targetNotes[idx]!.id)) {
        idx++;
      }
      const nextAnchor = this.targetNotes[idx];
      if (nextAnchor && nextAnchor.startMs <= refMs + 1500) {
        const nextCap = nextAnchor.startMs + this.config.chordWindowMs;
        for (let j = idx; j < this.targetNotes.length; j++) {
          const n = this.targetNotes[j]!;
          if (n.startMs > nextCap) break;
          if (!this.acknowledgedNoteIds.has(n.id) && !expectedSet.has(n.midi) && !lookaheadSet.has(n.midi)) {
            lookaheadSet.add(n.midi);
            lookahead.push(n.midi);
          }
        }
      }

      return { expected, lookahead };
    }

    // Mode play-along
    const minWindow = this.config.acousticMode ? this.currentTimeMs - 260 : this.currentTimeMs - 220;
    const maxWindow = this.config.acousticMode ? this.currentTimeMs + 280 : this.currentTimeMs + 220;
    const lookaheadCap = this.currentTimeMs + 1500;

    for (let i = this.cursorIndex; i < this.targetNotes.length; i++) {
      const n = this.targetNotes[i]!;
      if (n.startMs > lookaheadCap) break;
      if (this.acknowledgedNoteIds.has(n.id)) continue;
      if (n.startMs >= minWindow && n.startMs <= maxWindow) {
        if (!expectedSet.has(n.midi)) {
          expectedSet.add(n.midi);
          expected.push(n.midi);
        }
      } else if (n.startMs > maxWindow && !expectedSet.has(n.midi) && !lookaheadSet.has(n.midi)) {
        lookaheadSet.add(n.midi);
        lookahead.push(n.midi);
      }
    }

    return { expected, lookahead };
  }

  public handleUserNoteOn(midi: number, velocity = 90): UserNoteResult {
    this.userPressedNotes.set(midi, velocity);

    if (this.config.mode === 'free' || !this.view) {
      return { matched: false, wrong: false };
    }

    if (this.config.mode === 'wait-for-me') {
      const anchor = this.targetNotes[this.cursorIndex];
      if (!anchor) {
        return { matched: false, wrong: false };
      }
      const maxWaitWindow = Math.max(
        anchor.startMs + this.config.chordWindowMs,
        this.currentTimeMs + this.config.earlyHitToleranceMs,
      );

      let matched: AdaptedNote | undefined;
      for (let i = this.cursorIndex; i < this.targetNotes.length; i++) {
        const candidate = this.targetNotes[i]!;
        if (candidate.startMs > maxWaitWindow) break;
        if (candidate.startMs > anchor.startMs + this.config.chordWindowMs && !this.isWaiting) {
          // Ne valide pas des notes d'accords ultérieurs avant d'avoir fini l'accord courant
          break;
        }
        if (candidate.midi === midi && !this.acknowledgedNoteIds.has(candidate.id)) {
          matched = candidate;
          break;
        }
      }

      if (matched) {
        this.acknowledgedNoteIds.add(matched.id);
        this.wrongNotesActive.delete(midi);
        this.hits++;
        this.streak++;
        if (this.streak > this.bestStreak) this.bestStreak = this.streak;

        while (
          this.cursorIndex < this.targetNotes.length &&
          this.acknowledgedNoteIds.has(this.targetNotes[this.cursorIndex]!.id)
        ) {
          this.cursorIndex++;
        }
        const nextAnchor = this.targetNotes[this.cursorIndex];
        if (!nextAnchor || nextAnchor.startMs > this.currentTimeMs) {
          this.isWaiting = false;
        }
        return { matched: true, wrong: false, matchedNote: matched };
      }

      if (this.config.acousticMode) {
        return { matched: false, wrong: false };
      }

      this.misses++;
      this.streak = 0;
      this.wrongNotesActive.add(midi);
      return { matched: false, wrong: true };
    }

    // Mode play-along : tolérance ±220 ms (élargie en mode micro acoustique)
    const minWindow = this.config.acousticMode ? this.currentTimeMs - 260 : this.currentTimeMs - 220;
    const maxWindow = this.config.acousticMode ? this.currentTimeMs + 280 : this.currentTimeMs + 220;
    let matched: AdaptedNote | undefined;

    for (let i = this.cursorIndex; i < this.targetNotes.length; i++) {
      const candidate = this.targetNotes[i]!;
      if (candidate.startMs > maxWindow) break;
      if (
        candidate.startMs >= minWindow &&
        candidate.midi === midi &&
        !this.acknowledgedNoteIds.has(candidate.id)
      ) {
        matched = candidate;
        break;
      }
    }

    if (matched) {
      this.acknowledgedNoteIds.add(matched.id);
      this.wrongNotesActive.delete(midi);
      this.hits++;
      this.streak++;
      if (this.streak > this.bestStreak) this.bestStreak = this.streak;
      return { matched: true, wrong: false, matchedNote: matched };
    }

    if (this.config.acousticMode) {
      return { matched: false, wrong: false };
    }

    this.misses++;
    this.streak = 0;
    this.wrongNotesActive.add(midi);
    return { matched: false, wrong: true };
  }

  public handleUserNoteOff(midi: number): void {
    this.userPressedNotes.delete(midi);
    this.wrongNotesActive.delete(midi);
  }

  public getStats(): PracticeStats {
    const total = this.hits + this.misses;
    return {
      hits: this.hits,
      misses: this.misses,
      accuracyPct: total === 0 ? 100 : Math.round((this.hits / total) * 100),
      streak: this.streak,
      bestStreak: this.bestStreak,
      wrongNotesActive: Array.from(this.wrongNotesActive),
    };
  }
}

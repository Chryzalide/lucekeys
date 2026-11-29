import {
  SongDocumentSchema,
  type Hand,
  type SongDocument,
  type SongNote,
  type TempoEvent,
  type TimeSignatureEvent,
} from '@lucekeys/shared-protocol';
import { splitHands } from '../hand-split.js';
import {
  buildTickToMsConverter,
  computeMeasures,
  computeMidiRange,
} from '../utils/music-theory.js';

const CANONICAL_PPQ = 480;

const LETTER_SEMITONE: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'] as const;
const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'] as const;

const KEY_ACCIDENTAL_COUNT: Record<string, number> = {
  C: 0, Am: 0,
  G: 1, Em: 1,
  D: 2, Bm: 2,
  A: 3, 'F#m': 3,
  E: 4, 'C#m': 4,
  B: 5, 'G#m': 5,
  'F#': 6, 'D#m': 6,
  'C#': 7, 'A#m': 7,
  F: -1, Dm: -1,
  Bb: -2, Gm: -2,
  Eb: -3, Cm: -3,
  Ab: -4, Fm: -4,
  Db: -5, Bbm: -5,
  Gb: -6, Ebm: -6,
  Cb: -7, Abm: -7,
};

function parseKeySignature(rawKey: string): Record<string, number> {
  const cleaned = rawKey
    .trim()
    .split(/\s+/)[0]
    ?.replace(/maj(or)?/i, '')
    .replace(/min(or)?/i, 'm') ?? 'C';
  const normalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  const count = KEY_ACCIDENTAL_COUNT[normalized] ?? 0;

  const map: Record<string, number> = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
  if (count > 0) {
    for (let i = 0; i < count; i++) map[SHARP_ORDER[i]!] = 1;
  } else if (count < 0) {
    for (let i = 0; i < Math.abs(count); i++) map[FLAT_ORDER[i]!] = -1;
  }
  return map;
}

function parseFraction(raw: string, fallbackNum: number, fallbackDen: number): [number, number] {
  const s = raw.trim();
  if (s === 'C' || s === 'C|') {
    return s === 'C|' ? [2, 2] : [4, 4];
  }
  const m = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (m) {
    return [Math.max(1, Number(m[1])), Math.max(1, Number(m[2]))];
  }
  return [fallbackNum, fallbackDen];
}

function parseTempoBpm(raw: string): number {
  const s = raw.trim();
  const eqMatch = s.match(/^(\d+)\s*\/\s*(\d+)\s*=\s*(\d+(?:\.\d+)?)/);
  if (eqMatch) {
    const unitQuarter = (Number(eqMatch[1]) / Number(eqMatch[2])) * 4;
    return Math.max(20, Math.min(320, Number(eqMatch[3]) * unitQuarter));
  }
  const numMatch = s.match(/(\d+(?:\.\d+)?)/);
  if (numMatch) {
    return Math.max(20, Math.min(320, Number(numMatch[1])));
  }
  return 120;
}

function parseDurationMultiplier(body: string, pos: number): { mult: number; nextPos: number } {
  let idx = pos;
  let num = 1;
  let den = 1;

  const numMatch = body.slice(idx).match(/^(\d+)/);
  if (numMatch) {
    num = Number(numMatch[1]);
    idx += numMatch[1]!.length;
  }

  if (body[idx] === '/') {
    let slashes = 0;
    while (body[idx] === '/') {
      slashes++;
      idx++;
    }
    const denMatch = body.slice(idx).match(/^(\d+)/);
    if (denMatch) {
      den = Number(denMatch[1]);
      idx += denMatch[1]!.length;
    } else {
      den = 2 ** slashes;
    }
  }

  return { mult: num / Math.max(1, den), nextPos: idx };
}

function expandSimpleRepeats(lineBody: string): string {
  // Déplie les boucles simples |: ... :| une fois
  return lineBody.replace(/\|:([\s\S]*?):\|/g, '$1 | $1 |');
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `song-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

interface RawAbcNote {
  midi: number;
  startTick: number;
  durationTick: number;
  voiceId: string;
}

/**
 * Parseur ABC pur TypeScript (sans dépendance DOM).
 * Supporte T:, C:, M:, L:, Q:, K:, voix multiples V:, altérations locales par mesure,
 * octaves (,/'), accords [CEG], liaisons (-), silences (z/x) et reprises simples |: ... :|.
 */
export function parseAbcText(abcText: string, fileName: string): SongDocument {
  const lines = abcText.split(/\r?\n/);

  let title = fileName.replace(/\.abc$/i, '') || 'Partition ABC';
  let composer: string | undefined;
  let defaultUnitTicks = CANONICAL_PPQ / 2; // L:1/8 par défaut
  let meter: [number, number] = [4, 4];
  let defaultUnitExplicit = false;
  let keyMap = parseKeySignature('C');
  let activeVoice = '1';

  const voiceTicks = new Map<string, number>();
  const voiceOrder: string[] = [];
  const voiceHands = new Map<string, Hand>();
  const tempos: TempoEvent[] = [];
  const timeSignatures: TimeSignatureEvent[] = [];
  const rawNotes: RawAbcNote[] = [];

  const ensureVoice = (vId: string): number => {
    if (!voiceTicks.has(vId)) {
      voiceTicks.set(vId, 0);
      voiceOrder.push(vId);
    }
    return voiceTicks.get(vId)!;
  };

  let barAccidentals = new Map<string, number>();
  const openTies = new Map<string, RawAbcNote>();

  const parseNotePitch = (
    body: string,
    pos: number,
  ): { midi: number; nextPos: number } | null => {
    let idx = pos;
    let accidental: number | null = null;

    if (body.startsWith('^^', idx)) {
      accidental = 2;
      idx += 2;
    } else if (body[idx] === '^') {
      accidental = 1;
      idx += 1;
    } else if (body.startsWith('__', idx)) {
      accidental = -2;
      idx += 2;
    } else if (body[idx] === '_') {
      accidental = -1;
      idx += 1;
    } else if (body[idx] === '=') {
      accidental = 0;
      idx += 1;
    }

    const ch = body[idx];
    if (!ch || !/[A-Ga-g]/.test(ch)) {
      return null;
    }
    idx++;

    const letter = ch.toUpperCase();
    let octave = ch === letter ? 4 : 5;
    while (body[idx] === "'") {
      octave++;
      idx++;
    }
    while (body[idx] === ',') {
      octave--;
      idx++;
    }

    const accKey = `${letter}${octave}`;
    if (accidental !== null) {
      barAccidentals.set(accKey, accidental);
    }
    const effectiveAcc = barAccidentals.get(accKey) ?? keyMap[letter] ?? 0;
    const midi = Math.max(
      0,
      Math.min(127, (octave + 1) * 12 + LETTER_SEMITONE[letter]! + effectiveAcc),
    );
    return { midi, nextPos: idx };
  };

  for (const rawLine of lines) {
    const cleanLine = rawLine.replace(/%.*$/, '').trim();
    if (!cleanLine) continue;

    // Ligne d'en-tête X:, T:, C:, M:, L:, Q:, K:, V:
    const headerMatch = cleanLine.match(/^([A-Za-z]):\s*(.*)$/);
    if (headerMatch) {
      const field = headerMatch[1]!.toUpperCase();
      const val = headerMatch[2]!.trim();

      if (field === 'T') {
        title = val || title;
      } else if (field === 'C') {
        composer = val || composer;
      } else if (field === 'M') {
        meter = parseFraction(val, 4, 4);
        if (!defaultUnitExplicit) {
          defaultUnitTicks =
            meter[0] / meter[1] < 0.75 ? CANONICAL_PPQ / 4 : CANONICAL_PPQ / 2;
        }
        const curTick = voiceTicks.get(activeVoice) ?? 0;
        timeSignatures.push({
          tick: curTick,
          timeMs: 0,
          numerator: meter[0],
          denominator: meter[1],
        });
      } else if (field === 'L') {
        const [ln, ld] = parseFraction(val, 1, 8);
        defaultUnitTicks = Math.max(1, Math.round((CANONICAL_PPQ * 4 * ln) / ld));
        defaultUnitExplicit = true;
      } else if (field === 'Q') {
        const bpm = parseTempoBpm(val);
        const curTick = voiceTicks.get(activeVoice) ?? 0;
        tempos.push({ tick: curTick, timeMs: 0, bpm });
      } else if (field === 'K') {
        keyMap = parseKeySignature(val);
        barAccidentals = new Map();
      } else if (field === 'V') {
        const voiceToken = val.split(/\s+/)[0] || '1';
        activeVoice = voiceToken;
        ensureVoice(activeVoice);
        if (/bass/i.test(val) || activeVoice === '2' || /^L/i.test(activeVoice)) {
          voiceHands.set(activeVoice, 'L');
        } else if (/treble/i.test(val) || activeVoice === '1' || /^R/i.test(activeVoice)) {
          voiceHands.set(activeVoice, 'R');
        }
      }
      continue;
    }

    // Ligne musicale
    let tick = ensureVoice(activeVoice);
    const expanded = expandSimpleRepeats(cleanLine);
    let idx = 0;

    while (idx < expanded.length) {
      const ch = expanded[idx]!;

      // Ignorer espaces, décorations, commentaires inline
      if (/\s/.test(ch)) {
        idx++;
        continue;
      }
      if (ch === '"' ) {
        const endQuote = expanded.indexOf('"', idx + 1);
        idx = endQuote >= 0 ? endQuote + 1 : idx + 1;
        continue;
      }
      if (ch === '!') {
        const endBang = expanded.indexOf('!', idx + 1);
        idx = endBang >= 0 ? endBang + 1 : idx + 1;
        continue;
      }

      // Champ inline [K:...], [V:...], [Q:...], [L:...], [M:...]
      if (ch === '[' && /^[A-Za-z]:/.test(expanded.slice(idx + 1))) {
        const endBr = expanded.indexOf(']', idx + 1);
        if (endBr > idx) {
          const inlineField = expanded[idx + 1]!.toUpperCase();
          const inlineVal = expanded.slice(idx + 3, endBr).trim();
          if (inlineField === 'K') keyMap = parseKeySignature(inlineVal);
          else if (inlineField === 'Q') tempos.push({ tick, timeMs: 0, bpm: parseTempoBpm(inlineVal) });
          else if (inlineField === 'L') {
            const [ln, ld] = parseFraction(inlineVal, 1, 8);
            defaultUnitTicks = Math.max(1, Math.round((CANONICAL_PPQ * 4 * ln) / ld));
          } else if (inlineField === 'V') {
            voiceTicks.set(activeVoice, tick);
            activeVoice = inlineVal.split(/\s+/)[0] || '1';
            tick = ensureVoice(activeVoice);
          }
          idx = endBr + 1;
          continue;
        }
      }

      // Barre de mesure : réinitialise les altérations locales
      if (ch === '|') {
        barAccidentals.clear();
        idx++;
        while (idx < expanded.length && /[:|\]]/.test(expanded[idx]!)) idx++;
        continue;
      }

      // Accord [CEG]2
      if (ch === '[') {
        idx++;
        const chordMidis: number[] = [];
        while (idx < expanded.length && expanded[idx] !== ']') {
          const parsedNote = parseNotePitch(expanded, idx);
          if (parsedNote) {
            chordMidis.push(parsedNote.midi);
            idx = parsedNote.nextPos;
            // Saute éventuelle durée interne
            const innerDur = parseDurationMultiplier(expanded, idx);
            idx = innerDur.nextPos;
          } else {
            idx++;
          }
        }
        if (expanded[idx] === ']') idx++;
        const { mult, nextPos } = parseDurationMultiplier(expanded, idx);
        idx = nextPos;
        const durTicks = Math.max(1, Math.round(defaultUnitTicks * mult));
        const hasTie = expanded[idx] === '-';
        if (hasTie) idx++;

        for (const midi of chordMidis) {
          const tieKey = `${activeVoice}:${midi}`;
          const prevTie = openTies.get(tieKey);
          if (prevTie) {
            prevTie.durationTick += durTicks;
            if (!hasTie) openTies.delete(tieKey);
          } else {
            const created: RawAbcNote = {
              midi,
              startTick: tick,
              durationTick: durTicks,
              voiceId: activeVoice,
            };
            rawNotes.push(created);
            if (hasTie) openTies.set(tieKey, created);
          }
        }
        tick += durTicks;
        continue;
      }

      // Silence z / x / Z
      if (ch === 'z' || ch === 'x' || ch === 'Z') {
        idx++;
        const { mult, nextPos } = parseDurationMultiplier(expanded, idx);
        idx = nextPos;
        tick += Math.max(1, Math.round(defaultUnitTicks * mult));
        continue;
      }

      // Note simple (^ _ = A-G a-g)
      if (/[\^_=A-Ga-g]/.test(ch)) {
        const parsedNote = parseNotePitch(expanded, idx);
        if (parsedNote) {
          idx = parsedNote.nextPos;
          const { mult, nextPos } = parseDurationMultiplier(expanded, idx);
          idx = nextPos;
          const durTicks = Math.max(1, Math.round(defaultUnitTicks * mult));
          const hasTie = expanded[idx] === '-';
          if (hasTie) idx++;

          const tieKey = `${activeVoice}:${parsedNote.midi}`;
          const prevTie = openTies.get(tieKey);
          if (prevTie) {
            prevTie.durationTick += durTicks;
            if (!hasTie) openTies.delete(tieKey);
          } else {
            const created: RawAbcNote = {
              midi: parsedNote.midi,
              startTick: tick,
              durationTick: durTicks,
              voiceId: activeVoice,
            };
            rawNotes.push(created);
            if (hasTie) openTies.set(tieKey, created);
          }
          tick += durTicks;
          continue;
        }
      }

      idx++;
    }

    voiceTicks.set(activeVoice, tick);
  }

  if (tempos.length === 0) tempos.push({ tick: 0, timeMs: 0, bpm: 120 });
  const tickToMs = buildTickToMsConverter(tempos, CANONICAL_PPQ);
  for (const t of tempos) t.timeMs = tickToMs(t.tick);

  if (timeSignatures.length === 0) {
    timeSignatures.push({ tick: 0, timeMs: 0, numerator: meter[0], denominator: meter[1] });
  }
  for (const ts of timeSignatures) ts.timeMs = tickToMs(ts.tick);

  rawNotes.sort((a, b) => a.startTick - b.startTick || a.midi - b.midi);
  const timed = rawNotes.map((n) => {
    const startMs = tickToMs(n.startTick);
    const endMs = tickToMs(n.startTick + n.durationTick);
    return {
      ...n,
      startMs,
      durationMs: Math.max(20, endMs - startMs),
    };
  });

  const hasMultipleVoices = voiceOrder.length >= 2;
  let notes: SongNote[];
  if (hasMultipleVoices) {
    notes = timed.map((n, id) => ({
      id,
      midi: n.midi,
      startMs: n.startMs,
      durationMs: n.durationMs,
      startTick: n.startTick,
      durationTick: n.durationTick,
      velocity: 86,
      hand: voiceHands.get(n.voiceId) ?? (n.voiceId === voiceOrder[0] ? 'R' : 'L'),
    }));
  } else {
    const split = splitHands(timed);
    notes = split.map((n, id) => ({
      id,
      midi: n.midi,
      startMs: n.startMs,
      durationMs: n.durationMs,
      startTick: n.startTick,
      durationTick: n.durationTick,
      velocity: 86,
      hand: n.hand,
    }));
  }

  const durationMs = notes.reduce((m, n) => Math.max(m, n.startMs + n.durationMs), 0);
  const measures = computeMeasures(durationMs, tempos, timeSignatures, CANONICAL_PPQ);

  const doc: SongDocument = {
    schemaVersion: 1,
    id: generateId(),
    metadata: {
      title,
      composer,
      sourceFormat: 'abc',
      originalFileName: fileName,
      importedAtIso: new Date().toISOString(),
      durationMs,
      ppq: CANONICAL_PPQ,
      midiRange: computeMidiRange(notes),
    },
    timing: {
      tempos,
      timeSignatures,
      measures,
    },
    notes,
    sustainEvents: [],
  };

  return SongDocumentSchema.parse(doc);
}

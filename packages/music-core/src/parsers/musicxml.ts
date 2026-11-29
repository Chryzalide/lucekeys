import { unzipSync } from 'fflate';
import { XMLParser } from 'fast-xml-parser';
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

const STEP_TO_SEMITONE: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

type OrderedXmlNode = Record<string, unknown> & {
  ':@'?: Record<string, unknown>;
  '#text'?: string | number;
};

const xmlParser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: true,
  trimValues: true,
});

function tagNameOf(node: OrderedXmlNode): string | null {
  for (const key of Object.keys(node)) {
    if (key !== ':@' && key !== '#text') {
      return key;
    }
  }
  return null;
}

function childrenOf(node: OrderedXmlNode, tag: string): OrderedXmlNode[] {
  const val = node[tag];
  return Array.isArray(val) ? (val as OrderedXmlNode[]) : [];
}

function findChild(nodes: readonly OrderedXmlNode[], tag: string): OrderedXmlNode | undefined {
  for (const n of nodes) {
    if (tag in n) {
      return n;
    }
  }
  return undefined;
}

function findAllChildren(nodes: readonly OrderedXmlNode[], tag: string): OrderedXmlNode[] {
  return nodes.filter((n) => tag in n);
}

function textValueOf(nodes: readonly OrderedXmlNode[], tag: string): string | undefined {
  const child = findChild(nodes, tag);
  if (!child) return undefined;
  const arr = childrenOf(child, tag);
  for (const item of arr) {
    if ('#text' in item && item['#text'] !== undefined) {
      return String(item['#text']);
    }
  }
  return undefined;
}

function numberValueOf(nodes: readonly OrderedXmlNode[], tag: string): number | undefined {
  const txt = textValueOf(nodes, tag);
  if (txt === undefined) return undefined;
  const parsed = Number(txt);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function isZipBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

function extractMusicXmlText(bytes: Uint8Array, fileName: string): string {
  const decoder = new TextDecoder('utf-8');
  if (/\.mxl$/i.test(fileName) || isZipBytes(bytes)) {
    const files = unzipSync(bytes);
    const containerBytes = files['META-INF/container.xml'];
    if (containerBytes) {
      const containerXml = decoder.decode(containerBytes);
      const match = containerXml.match(/full-path=["']([^"']+)["']/i);
      if (match?.[1] && files[match[1]]) {
        return decoder.decode(files[match[1]]);
      }
    }
    for (const [entryName, content] of Object.entries(files)) {
      if (!entryName.startsWith('META-INF/') && /\.(musicxml|xml)$/i.test(entryName)) {
        return decoder.decode(content);
      }
    }
    throw new Error('Archive .mxl invalide : aucun document MusicXML trouvé');
  }
  return decoder.decode(bytes);
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `song-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

interface PendingRawNote {
  midi: number;
  startTick: number;
  durationTick: number;
  velocity: number;
  staff: number;
  partIndex: number;
  finger?: 1 | 2 | 3 | 4 | 5;
}

/**
 * Parse une partition MusicXML (.musicxml, .xml) ou compressée (.mxl).
 * Préserve les portées natives (staff 1 = MD, staff 2 = MG), les liaisons (<tie>)
 * et les doigtés (<fingering>).
 */
export function parseMusicXmlBytes(bytes: Uint8Array, fileName: string): SongDocument {
  const xmlText = extractMusicXmlText(bytes, fileName);
  const parsed = xmlParser.parse(xmlText) as OrderedXmlNode[];

  const rootNode = findChild(parsed, 'score-partwise');
  if (!rootNode) {
    throw new Error('Document MusicXML non supporté (élément racine <score-partwise> attendu)');
  }
  const rootChildren = childrenOf(rootNode, 'score-partwise');

  // Extraction titre & compositeur
  const workNode = findChild(rootChildren, 'work');
  const workTitle = workNode ? textValueOf(childrenOf(workNode, 'work'), 'work-title') : undefined;
  const movementTitle = textValueOf(rootChildren, 'movement-title');
  let composer: string | undefined;
  const identNode = findChild(rootChildren, 'identification');
  if (identNode) {
    const creators = findAllChildren(childrenOf(identNode, 'identification'), 'creator');
    for (const c of creators) {
      const typeAttr = c[':@']?.['@_type'];
      const textArr = childrenOf(c, 'creator');
      const txt = textArr.find((x) => '#text' in x)?.['#text'];
      if (txt !== undefined && (!composer || typeAttr === 'composer')) {
        composer = String(txt);
      }
    }
  }

  const partNodes = findAllChildren(rootChildren, 'part');
  const tempos: TempoEvent[] = [];
  const timeSignatures: TimeSignatureEvent[] = [];
  const rawNotes: PendingRawNote[] = [];
  const staffSet = new Set<number>();

  partNodes.forEach((partNode, partIndex) => {
    const partChildren = childrenOf(partNode, 'part');
    const measureNodes = findAllChildren(partChildren, 'measure');

    let divisions = 1;
    let measureStartTick = 0;
    const openTies = new Map<string, PendingRawNote>();

    for (const measureNode of measureNodes) {
      const measureChildren = childrenOf(measureNode, 'measure');
      let cursorTick = measureStartTick;
      let lastNoteStartTick = measureStartTick;
      let measureMaxEndTick = measureStartTick;

      for (const el of measureChildren) {
        const tag = tagNameOf(el);
        if (!tag) continue;
        const elChildren = childrenOf(el, tag);

        if (tag === 'attributes') {
          const newDiv = numberValueOf(elChildren, 'divisions');
          if (newDiv && newDiv > 0) {
            divisions = newDiv;
          }
          const timeNode = findChild(elChildren, 'time');
          if (timeNode) {
            const timeChildren = childrenOf(timeNode, 'time');
            const beats = numberValueOf(timeChildren, 'beats');
            const beatType = numberValueOf(timeChildren, 'beat-type');
            if (beats && beatType && partIndex === 0) {
              timeSignatures.push({
                tick: measureStartTick,
                timeMs: 0,
                numerator: Math.round(beats),
                denominator: Math.round(beatType),
              });
            }
          }
        } else if (tag === 'direction') {
          const soundNode = findChild(elChildren, 'sound');
          const tempoVal = Number(soundNode?.[':@']?.['@_tempo']);
          if (Number.isFinite(tempoVal) && tempoVal > 0 && partIndex === 0) {
            tempos.push({ tick: cursorTick, timeMs: 0, bpm: Math.round(tempoVal * 100) / 100 });
          }
        } else if (tag === 'sound') {
          const tempoVal = Number(el[':@']?.['@_tempo']);
          if (Number.isFinite(tempoVal) && tempoVal > 0 && partIndex === 0) {
            tempos.push({ tick: cursorTick, timeMs: 0, bpm: Math.round(tempoVal * 100) / 100 });
          }
        } else if (tag === 'backup') {
          const dur = numberValueOf(elChildren, 'duration') ?? 0;
          const durTicks = Math.round((dur * CANONICAL_PPQ) / divisions);
          cursorTick = Math.max(measureStartTick, cursorTick - durTicks);
        } else if (tag === 'forward') {
          const dur = numberValueOf(elChildren, 'duration') ?? 0;
          const durTicks = Math.round((dur * CANONICAL_PPQ) / divisions);
          cursorTick += durTicks;
          measureMaxEndTick = Math.max(measureMaxEndTick, cursorTick);
        } else if (tag === 'note') {
          const isGrace = Boolean(findChild(elChildren, 'grace'));
          const isCue = Boolean(findChild(elChildren, 'cue'));
          if (isGrace || isCue) {
            continue;
          }

          const isChord = Boolean(findChild(elChildren, 'chord'));
          const isRest = Boolean(findChild(elChildren, 'rest'));
          const dur = numberValueOf(elChildren, 'duration') ?? divisions;
          const durTicks = Math.max(1, Math.round((dur * CANONICAL_PPQ) / divisions));
          const noteStartTick = isChord ? lastNoteStartTick : cursorTick;

          if (!isChord) {
            lastNoteStartTick = noteStartTick;
            cursorTick += durTicks;
          }
          measureMaxEndTick = Math.max(measureMaxEndTick, noteStartTick + durTicks);

          if (isRest) {
            continue;
          }

          const pitchNode = findChild(elChildren, 'pitch');
          if (!pitchNode) continue;
          const pitchChildren = childrenOf(pitchNode, 'pitch');
          const step = textValueOf(pitchChildren, 'step')?.toUpperCase() ?? 'C';
          const alter = numberValueOf(pitchChildren, 'alter') ?? 0;
          const octave = numberValueOf(pitchChildren, 'octave') ?? 4;
          const semitone = STEP_TO_SEMITONE[step] ?? 0;
          const midi = Math.max(0, Math.min(127, (octave + 1) * 12 + semitone + Math.round(alter)));

          const staff = Math.round(numberValueOf(elChildren, 'staff') ?? (partIndex + 1));
          staffSet.add(staff);

          // Extraction doigté optionnel (<notations><technical><fingering>)
          let finger: 1 | 2 | 3 | 4 | 5 | undefined;
          const notationsNode = findChild(elChildren, 'notations');
          if (notationsNode) {
            const techNode = findChild(childrenOf(notationsNode, 'notations'), 'technical');
            if (techNode) {
              const fVal = numberValueOf(childrenOf(techNode, 'technical'), 'fingering');
              if (fVal && fVal >= 1 && fVal <= 5) {
                finger = fVal as 1 | 2 | 3 | 4 | 5;
              }
            }
          }

          // Gestion des liaisons de prolongation (<tie type="start" / "stop">)
          const tieNodes = findAllChildren(elChildren, 'tie');
          let tieStart = false;
          let tieStop = false;
          for (const tn of tieNodes) {
            const tType = tn[':@']?.['@_type'];
            if (tType === 'start') tieStart = true;
            if (tType === 'stop') tieStop = true;
          }

          const tieKey = `${partIndex}:${staff}:${midi}`;
          const existingTie = openTies.get(tieKey);

          if (tieStop && existingTie) {
            existingTie.durationTick += durTicks;
            if (!tieStart) {
              openTies.delete(tieKey);
            }
            continue;
          }

          const created: PendingRawNote = {
            midi,
            startTick: noteStartTick,
            durationTick: durTicks,
            velocity: 88,
            staff,
            partIndex,
            finger,
          };
          rawNotes.push(created);

          if (tieStart) {
            openTies.set(tieKey, created);
          }
        }
      }

      measureStartTick = Math.max(measureStartTick + CANONICAL_PPQ, measureMaxEndTick);
    }
  });

  if (tempos.length === 0) {
    tempos.push({ tick: 0, timeMs: 0, bpm: 120 });
  }
  const tickToMs = buildTickToMsConverter(tempos, CANONICAL_PPQ);
  for (const t of tempos) {
    t.timeMs = tickToMs(t.tick);
  }

  if (timeSignatures.length === 0) {
    timeSignatures.push({ tick: 0, timeMs: 0, numerator: 4, denominator: 4 });
  }
  for (const ts of timeSignatures) {
    ts.timeMs = tickToMs(ts.tick);
  }

  rawNotes.sort((a, b) => a.startTick - b.startTick || a.midi - b.midi);

  const hasExplicitMultiStaff = staffSet.size >= 2;
  const timedNotes = rawNotes.map((n) => {
    const startMs = tickToMs(n.startTick);
    const endMs = tickToMs(n.startTick + n.durationTick);
    return {
      ...n,
      startMs,
      durationMs: Math.max(20, endMs - startMs),
    };
  });

  let notes: SongNote[];
  if (hasExplicitMultiStaff) {
    notes = timedNotes.map((n, id) => {
      const hand: Hand = n.staff >= 2 ? 'L' : 'R';
      return {
        id,
        midi: n.midi,
        startMs: n.startMs,
        durationMs: n.durationMs,
        startTick: n.startTick,
        durationTick: n.durationTick,
        velocity: n.velocity,
        hand,
        finger: n.finger,
      };
    });
  } else {
    const split = splitHands(timedNotes);
    notes = split.map((n, id) => ({
      id,
      midi: n.midi,
      startMs: n.startMs,
      durationMs: n.durationMs,
      startTick: n.startTick,
      durationTick: n.durationTick,
      velocity: n.velocity,
      hand: n.hand,
      finger: n.finger,
    }));
  }

  const durationMs = notes.reduce((m, n) => Math.max(m, n.startMs + n.durationMs), 0);
  const measures = computeMeasures(durationMs, tempos, timeSignatures, CANONICAL_PPQ);

  const title =
    workTitle?.trim() ||
    movementTitle?.trim() ||
    fileName.replace(/\.(musicxml|xml|mxl)$/i, '') ||
    'Partition MusicXML';

  const doc: SongDocument = {
    schemaVersion: 1,
    id: generateId(),
    metadata: {
      title,
      composer: composer?.trim() || undefined,
      sourceFormat: 'musicxml',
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

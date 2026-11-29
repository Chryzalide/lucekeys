import type { Hand, SongNote } from '@lucekeys/shared-protocol';

const CHORD_WINDOW_MS = 60;
const MAX_HAND_SPAN_SEMITONES = 13; // Une neuvième majeure max confortable

/**
 * Sépare automatiquement une liste de notes mono-piste en Main Droite ('R') et Main Gauche ('L').
 * Regroupe les accords simultanés (<= 60 ms), respecte l'empan humain (<= 13 demi-tons)
 * et utilise le pivot nominal (défaut C4 = MIDI 60) avec continuité de voix.
 */
export function splitHands<T extends Pick<SongNote, 'midi' | 'startMs'>>(
  notes: readonly T[],
  pivotMidi = 60,
): Array<T & { hand: Hand }> {
  if (notes.length === 0) {
    return [];
  }

  // Conserve l'index d'origine pour ne pas altérer l'ordre en sortie
  const indexed = notes.map((note, idx) => ({ note, idx }));
  indexed.sort((a, b) => a.note.startMs - b.note.startMs || a.note.midi - b.note.midi);

  const assignments = new Array<Hand>(notes.length).fill('R');
  let lastRightMidi = pivotMidi + 4;
  let lastLeftMidi = pivotMidi - 7;

  let i = 0;
  while (i < indexed.length) {
    const groupStart = indexed[i]!.note.startMs;
    let j = i + 1;
    while (j < indexed.length && indexed[j]!.note.startMs - groupStart <= CHORD_WINDOW_MS) {
      j++;
    }

    const group = indexed.slice(i, j);
    if (group.length === 1) {
      const item = group[0]!;
      const midi = item.note.midi;
      let hand: Hand;
      if (midi >= pivotMidi + 3) {
        hand = 'R';
      } else if (midi <= pivotMidi - 3) {
        hand = 'L';
      } else {
        // Zone d'ambiguïté autour de C4 : continuité mélodique avec la dernière voix
        const distR = Math.abs(midi - lastRightMidi);
        const distL = Math.abs(midi - lastLeftMidi);
        hand = distR <= distL ? 'R' : 'L';
      }
      assignments[item.idx] = hand;
      if (hand === 'R') lastRightMidi = midi;
      else lastLeftMidi = midi;
    } else {
      // Accord simultané (déjà trié du plus grave au plus aigu) : cherche le meilleur point de coupe k
      let bestK = 0;
      let bestCost = Number.POSITIVE_INFINITY;

      for (let k = 0; k <= group.length; k++) {
        const leftNotes = group.slice(0, k);
        const rightNotes = group.slice(k);
        let cost = 0;

        if (leftNotes.length > 0) {
          const leftSpan = leftNotes[leftNotes.length - 1]!.note.midi - leftNotes[0]!.note.midi;
          if (leftSpan > MAX_HAND_SPAN_SEMITONES) {
            cost += 1000 + (leftSpan - MAX_HAND_SPAN_SEMITONES) * 50;
          }
          for (const ln of leftNotes) {
            if (ln.note.midi > pivotMidi + 2) {
              cost += (ln.note.midi - pivotMidi) * 8;
            }
          }
          const leftCenter =
            (leftNotes[0]!.note.midi + leftNotes[leftNotes.length - 1]!.note.midi) / 2;
          cost += Math.abs(leftCenter - lastLeftMidi) * 0.5;
        }

        if (rightNotes.length > 0) {
          const rightSpan =
            rightNotes[rightNotes.length - 1]!.note.midi - rightNotes[0]!.note.midi;
          if (rightSpan > MAX_HAND_SPAN_SEMITONES) {
            cost += 1000 + (rightSpan - MAX_HAND_SPAN_SEMITONES) * 50;
          }
          for (const rn of rightNotes) {
            if (rn.note.midi < pivotMidi - 2) {
              cost += (pivotMidi - rn.note.midi) * 8;
            }
          }
          const rightCenter =
            (rightNotes[0]!.note.midi + rightNotes[rightNotes.length - 1]!.note.midi) / 2;
          cost += Math.abs(rightCenter - lastRightMidi) * 0.5;
        }

        if (cost < bestCost) {
          bestCost = cost;
          bestK = k;
        }
      }

      for (let idx = 0; idx < group.length; idx++) {
        const item = group[idx]!;
        const hand: Hand = idx < bestK ? 'L' : 'R';
        assignments[item.idx] = hand;
      }
      if (bestK > 0) {
        const leftMidis = group.slice(0, bestK).map((x) => x.note.midi);
        lastLeftMidi = (leftMidis[0]! + leftMidis[leftMidis.length - 1]!) / 2;
      }
      if (bestK < group.length) {
        const rightMidis = group.slice(bestK).map((x) => x.note.midi);
        lastRightMidi = (rightMidis[0]! + rightMidis[rightMidis.length - 1]!) / 2;
      }
    }

    i = j;
  }

  return notes.map((note, idx) => ({
    ...note,
    hand: assignments[idx]!,
  }));
}

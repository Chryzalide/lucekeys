import {
  HARD_MAX_BRIGHTNESS_PCT,
  HARD_MAX_CURRENT_MA,
  type HardwareProfile,
} from './hardware-profile.js';

/**
 * Positions physiques normalisées (en largeurs de touche blanche = 1.0)
 * des 12 demi-tons dans une octave standard de piano.
 */
const OCTAVE_KEY_CENTER_OFFSET: readonly number[] = [
  0.5,  // 0: C
  0.95, // 1: C#
  1.5,  // 2: D
  2.05, // 3: D#
  2.5,  // 4: E
  3.5,  // 5: F
  3.92, // 6: F#
  4.5,  // 7: G
  5.0,  // 8: G#
  5.5,  // 9: A
  6.08, // 10: A#
  6.5,  // 11: B
];

export function getPhysicalKeyUnitX(midi: number): number {
  const octave = Math.floor(midi / 12);
  const pc = ((midi % 12) + 12) % 12;
  return octave * 7 + OCTAVE_KEY_CENTER_OFFSET[pc]!;
}

/**
 * Retourne la position normalisée [0..1] du centre de la touche `midi`
 * entre `midiMin` (0.0) et `midiMax` (1.0).
 */
export function getNormalizedKeyPosition(midi: number, midiMin: number, midiMax: number): number {
  const minX = getPhysicalKeyUnitX(midiMin);
  const maxX = getPhysicalKeyUnitX(midiMax);
  const span = maxX - minX;
  if (span <= 0) {
    return 0;
  }
  const x = getPhysicalKeyUnitX(midi);
  return Math.max(0, Math.min(1, (x - minX) / span));
}

function clampLedIndex(index: number, ledCount: number): number {
  return Math.max(0, Math.min(ledCount - 1, index));
}

/**
 * Calcule la table exacte note MIDI -> indices de LEDs physiques selon la calibration du profil.
 */
export function buildNoteToLedLookup(profile: HardwareProfile): Map<number, number[]> {
  const { midiMin, midiMax, calibration } = profile;
  const { ledCount, ledStart, ledEnd, reversed, ledsPerKey, noteOffsets } = calibration;

  const lookup = new Map<number, number[]>();
  if (ledCount <= 0 || midiMax < midiMin) {
    return lookup;
  }

  // Si l'utilisateur active le drapeau `reversed` tout en gardant ledStart < ledEnd, on inverse la plage.
  const effectiveStart = reversed && ledStart < ledEnd ? ledEnd : ledStart;
  const effectiveEnd = reversed && ledStart < ledEnd ? ledStart : ledEnd;

  for (let midi = midiMin; midi <= midiMax; midi++) {
    const t = getNormalizedKeyPosition(midi, midiMin, midiMax);
    const fineOffset = noteOffsets[String(midi)] ?? 0;
    const exactLed = effectiveStart + t * (effectiveEnd - effectiveStart) + fineOffset;

    if (ledsPerKey === 1 || ledCount === 1) {
      lookup.set(midi, [clampLedIndex(Math.round(exactLed), ledCount)]);
    } else {
      const base = Math.min(
        Math.max(0, Math.round(exactLed - 0.5)),
        Math.max(0, ledCount - 2),
      );
      lookup.set(midi, [base, clampLedIndex(base + 1, ledCount)]);
    }
  }

  return lookup;
}

export interface PowerLimitResult {
  estimatedCurrentMa: number;
  scaleFactor: number;
  appliedBrightnessPct: number;
  budgetMa: number;
}

/**
 * Courant de repos estimé d'une puce WS2812B éteinte (~0.7 mA) et courant actif max blanc (~50 mA).
 */
const WS2812B_IDLE_MA_PER_LED = 0.7;
const WS2812B_MA_PER_RGB_UNIT = 50 / (3 * 255);

/**
 * Applique en place les limites de sécurité 5V (Invariant H2) sur un buffer RGB brut :
 * 1. Plafonne la luminosité à <= 50 %.
 * 2. Estime le courant total (repos + RGB pondéré) et réduit proportionnellement
 *    si la trame dépasse `maxCurrentMa` (plafonné dur à 1000 mA).
 */
export function applySafetyPowerLimit(
  rawRgb: Uint8Array,
  outputRgb: Uint8Array,
  ledCount: number,
  maxBrightnessPct: number,
  maxCurrentMa: number,
): PowerLimitResult {
  const safeBrightnessPct = Math.max(0, Math.min(HARD_MAX_BRIGHTNESS_PCT, maxBrightnessPct));
  const safeBudgetMa = Math.max(100, Math.min(HARD_MAX_CURRENT_MA, maxCurrentMa));
  const brightnessScale = safeBrightnessPct / 100;

  const byteLen = Math.min(ledCount * 3, rawRgb.length, outputRgb.length);
  let rawRgbSum = 0;
  for (let i = 0; i < byteLen; i++) {
    rawRgbSum += rawRgb[i]!;
  }

  const idleMa = ledCount * WS2812B_IDLE_MA_PER_LED;
  const activeAfterBrightnessMa = rawRgbSum * brightnessScale * WS2812B_MA_PER_RGB_UNIT;

  let currentScale = 1;
  if (idleMa + activeAfterBrightnessMa > safeBudgetMa && activeAfterBrightnessMa > 0) {
    const availableActiveMa = Math.max(0, safeBudgetMa - idleMa);
    currentScale = availableActiveMa / activeAfterBrightnessMa;
  }

  const totalScale = brightnessScale * currentScale;
  let scaledRgbSum = 0;

  for (let i = 0; i < byteLen; i++) {
    const scaled = Math.floor(rawRgb[i]! * totalScale);
    outputRgb[i] = scaled;
    scaledRgbSum += scaled;
  }

  const estimatedCurrentMa = Math.round((idleMa + scaledRgbSum * WS2812B_MA_PER_RGB_UNIT) * 10) / 10;

  return {
    estimatedCurrentMa,
    scaleFactor: totalScale,
    appliedBrightnessPct: safeBrightnessPct,
    budgetMa: safeBudgetMa,
  };
}

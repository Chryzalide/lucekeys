import { z } from 'zod';
import type { RgbColor } from './transports.js';

export const UiModeSchema = z.enum(['zen', 'studio']);
export type UiMode = z.infer<typeof UiModeSchema>;

export const ColorPaletteIdSchema = z.enum(['studio', 'colorblind']);
export type ColorPaletteId = z.infer<typeof ColorPaletteIdSchema>;

/**
 * Invariant H1 : seules les broches GPIO sûres (4, 5, 18) sont autorisées pour DATA WS2812B.
 * Les broches PSRAM (35/36/37), Flash (26-32), USB OTG (19/20) et UART0 (43/44) sont exclues.
 */
export const SafeLedDataPinSchema = z.union([z.literal(4), z.literal(5), z.literal(18)]);
export type SafeLedDataPin = z.infer<typeof SafeLedDataPinSchema>;

/**
 * Invariant H2 : plafonds électriques durs en alimentation 5V USB de l'ESP32-S3.
 */
export const HARD_MAX_BRIGHTNESS_PCT = 50;
export const DEFAULT_BRIGHTNESS_PCT = 35;
export const HARD_MAX_CURRENT_MA = 1000;
export const DEFAULT_CURRENT_MA = 850;

export const CalibrationConfigSchema = z.object({
  ledCount: z.number().int().min(1).max(300),
  ledStart: z.number().int().min(0).max(299),
  ledEnd: z.number().int().min(0).max(299),
  reversed: z.boolean(),
  ledsPerKey: z.union([z.literal(1), z.literal(2)]),
  noteOffsets: z.record(z.string(), z.number().int().min(-3).max(3)),
});
export type CalibrationConfig = z.infer<typeof CalibrationConfigSchema>;

export const HardwareProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  model: z.string().min(1),
  keyCount: z.union([z.literal(61), z.literal(88)]),
  midiMin: z.number().int().min(0).max(127),
  midiMax: z.number().int().min(0).max(127),
  dataPin: SafeLedDataPinSchema,
  maxBrightnessPct: z.number().min(5).max(HARD_MAX_BRIGHTNESS_PCT),
  maxCurrentMa: z.number().min(200).max(HARD_MAX_CURRENT_MA),
  mdnsHost: z.string().min(1),
  fallbackIp: z.string().optional(),
  defaultUiMode: UiModeSchema,
  calibration: CalibrationConfigSchema,
});
export type HardwareProfile = z.infer<typeof HardwareProfileSchema>;

export const PRESET_STARTONE_MK300: HardwareProfile = {
  id: 'startone-mk300',
  name: 'Startone MK-300 (61 touches)',
  model: 'Startone MK-300',
  keyCount: 61,
  midiMin: 36, // C2
  midiMax: 96, // C7
  dataPin: 4,
  maxBrightnessPct: DEFAULT_BRIGHTNESS_PCT,
  maxCurrentMa: DEFAULT_CURRENT_MA,
  mdnsHost: 'piano-startone.local',
  defaultUiMode: 'studio',
  calibration: {
    ledCount: 122,
    ledStart: 0,
    ledEnd: 121,
    reversed: false,
    ledsPerKey: 2,
    noteOffsets: {},
  },
};

export const PRESET_YAMAHA_ARIUS: HardwareProfile = {
  id: 'yamaha-arius',
  name: 'Yamaha Arius (88 touches)',
  model: 'Yamaha Arius YDP-131 / YDP-213',
  keyCount: 88,
  midiMin: 21, // A0
  midiMax: 108, // C8
  dataPin: 4,
  maxBrightnessPct: DEFAULT_BRIGHTNESS_PCT,
  maxCurrentMa: DEFAULT_CURRENT_MA,
  mdnsHost: 'piano-yamaha.local',
  defaultUiMode: 'zen',
  calibration: {
    ledCount: 176,
    ledStart: 0,
    ledEnd: 175,
    reversed: false,
    ledsPerKey: 2,
    noteOffsets: {},
  },
};

export const DEFAULT_HARDWARE_PROFILES: readonly HardwareProfile[] = [
  PRESET_STARTONE_MK300,
  PRESET_YAMAHA_ARIUS,
];

export interface LedColorPalette {
  id: ColorPaletteId;
  label: string;
  rightWhite: RgbColor;
  rightBlack: RgbColor;
  leftWhite: RgbColor;
  leftBlack: RgbColor;
  hit: RgbColor;
  wrong: RgbColor;
  guide: RgbColor;
}

export const COLOR_PALETTES: Record<ColorPaletteId, LedColorPalette> = {
  studio: {
    id: 'studio',
    label: 'Studio (Cyan MD / Ambre MG)',
    rightWhite: { r: 34, g: 211, b: 238 }, // Cyan vif
    rightBlack: { r: 59, g: 130, b: 246 }, // Bleu cobalt distinctif pour touches noires MD
    leftWhite: { r: 251, g: 191, b: 36 },  // Ambre doré
    leftBlack: { r: 249, g: 115, b: 22 },  // Orange profond distinctif pour touches noires MG
    hit: { r: 52, g: 211, b: 153 },        // Vert émeraude
    wrong: { r: 244, g: 63, b: 94 },       // Rose/Rouge alerte
    guide: { r: 167, g: 139, b: 250 },     // Violet doux
  },
  colorblind: {
    id: 'colorblind',
    label: 'Haut contraste / Daltonien (Okabe-Ito)',
    rightWhite: { r: 86, g: 180, b: 233 }, // Bleu ciel Okabe-Ito
    rightBlack: { r: 0, g: 114, b: 178 },  // Bleu profond
    leftWhite: { r: 240, g: 228, b: 66 },  // Jaune lumineux
    leftBlack: { r: 213, g: 94, b: 0 },    // Vermillon
    hit: { r: 0, g: 158, b: 115 },         // Vert bleuté
    wrong: { r: 204, g: 121, b: 167 },     // Magenta
    guide: { r: 230, g: 159, b: 0 },       // Orange
  },
};

/**
 * Valide et borne un profil matériel selon les invariants H1/H2.
 */
export function parseHardwareProfile(input: unknown): HardwareProfile {
  return HardwareProfileSchema.parse(input);
}

export const Esp32StatusSchema = z.object({
  firmwareVersion: z.string(),
  boardModel: z.string(),
  ip: z.string(),
  mdnsHost: z.string(),
  rssi: z.number(),
  uptimeMs: z.number(),
  freeHeapBytes: z.number(),
  freePsramBytes: z.number(),
  activePartition: z.string(),
  otaRollbackPending: z.boolean(),
  mode: z.enum(['bridge', 'usb_host']),
  wsClients: z.number().int().min(0),
  estimatedCurrentMa: z.number().min(0),
  maxCurrentMa: z.number().min(100).max(HARD_MAX_CURRENT_MA),
  maxBrightnessPct: z.number().min(0).max(HARD_MAX_BRIGHTNESS_PCT),
  watchdogActive: z.boolean(),
  dataPin: SafeLedDataPinSchema,
});
export type Esp32Status = z.infer<typeof Esp32StatusSchema>;

export const CalibratePreviewRequestSchema = z.object({
  ledIndex: z.number().int().min(0).max(299),
  r: z.number().int().min(0).max(255),
  g: z.number().int().min(0).max(255),
  b: z.number().int().min(0).max(255),
  clear: z.boolean().optional(),
});
export type CalibratePreviewRequest = z.infer<typeof CalibratePreviewRequestSchema>;

export function parseEsp32Status(input: unknown): Esp32Status {
  return Esp32StatusSchema.parse(input);
}

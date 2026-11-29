import { z } from 'zod';

export const HandSchema = z.enum(['R', 'L']);
export type Hand = z.infer<typeof HandSchema>;

export const SourceFormatSchema = z.enum([
  'midi',
  'kar',
  'musicxml',
  'abc',
  'audio',
  'omr',
  'demo',
]);
export type SourceFormat = z.infer<typeof SourceFormatSchema>;

export const TempoEventSchema = z.object({
  tick: z.number().int().nonnegative(),
  timeMs: z.number().nonnegative(),
  bpm: z.number().positive(),
});
export type TempoEvent = z.infer<typeof TempoEventSchema>;

export const TimeSignatureEventSchema = z.object({
  tick: z.number().int().nonnegative(),
  timeMs: z.number().nonnegative(),
  numerator: z.number().int().positive(),
  denominator: z.number().int().positive(),
});
export type TimeSignatureEvent = z.infer<typeof TimeSignatureEventSchema>;

export const MeasureBoundarySchema = z.object({
  index: z.number().int().positive(),
  startTick: z.number().int().nonnegative(),
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
});
export type MeasureBoundary = z.infer<typeof MeasureBoundarySchema>;

export const SongNoteSchema = z.object({
  id: z.number().int().nonnegative(),
  midi: z.number().int().min(0).max(127),
  startMs: z.number().nonnegative(),
  durationMs: z.number().positive(),
  startTick: z.number().int().nonnegative(),
  durationTick: z.number().int().positive(),
  velocity: z.number().int().min(1).max(127),
  hand: HandSchema,
  finger: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]).optional(),
  confidence: z.number().min(0).max(1).optional(),
});
export type SongNote = z.infer<typeof SongNoteSchema>;

export const SustainEventSchema = z.object({
  timeMs: z.number().nonnegative(),
  tick: z.number().int().nonnegative(),
  value: z.number().int().min(0).max(127),
});
export type SustainEvent = z.infer<typeof SustainEventSchema>;

export const PracticeMarkerSchema = z.object({
  label: z.string().min(1),
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
});
export type PracticeMarker = z.infer<typeof PracticeMarkerSchema>;

export const SongMetadataSchema = z.object({
  title: z.string().min(1),
  composer: z.string().optional(),
  sourceFormat: SourceFormatSchema,
  originalFileName: z.string().min(1),
  importedAtIso: z.string().min(1),
  durationMs: z.number().nonnegative(),
  ppq: z.number().int().positive(),
  midiRange: z.object({
    min: z.number().int().min(0).max(127),
    max: z.number().int().min(0).max(127),
  }),
  transcriptionMeta: z
    .object({
      engine: z.enum(['basic-pitch-web', 'piano-transcription-py']),
      averageConfidence: z.number().min(0).max(1),
      quantizationGrid: z.enum(['off', '1/8', '1/16', '1/32']).optional(),
      splitPivotMidi: z.number().int().min(0).max(127),
    })
    .optional(),
});
export type SongMetadata = z.infer<typeof SongMetadataSchema>;

export const SongDocumentSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  metadata: SongMetadataSchema,
  timing: z.object({
    tempos: z.array(TempoEventSchema).min(1),
    timeSignatures: z.array(TimeSignatureEventSchema).min(1),
    measures: z.array(MeasureBoundarySchema),
  }),
  notes: z.array(SongNoteSchema),
  sustainEvents: z.array(SustainEventSchema),
  practiceMarkers: z.array(PracticeMarkerSchema).optional(),
});
export type SongDocument = z.infer<typeof SongDocumentSchema>;

/**
 * Valide et parse un document musical canonique v1 au runtime.
 */
export function parseSongDocument(input: unknown): SongDocument {
  return SongDocumentSchema.parse(input);
}

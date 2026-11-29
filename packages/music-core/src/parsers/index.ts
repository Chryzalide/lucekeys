import { parseSongDocument, type SongDocument } from '@lucekeys/shared-protocol';
import { parseAbcText } from './abc.js';
import { parseMidiBytes } from './midi.js';
import { parseMusicXmlBytes } from './musicxml.js';

export { parseMidiBytes } from './midi.js';
export { parseMusicXmlBytes } from './musicxml.js';
export { parseAbcText } from './abc.js';

export type SupportedSymbolicExtension = 'mid' | 'midi' | 'kar' | 'musicxml' | 'xml' | 'mxl' | 'abc' | 'json';

/**
 * Routeur d'import symbolique unifié (.mid, .kar, .musicxml, .xml, .mxl, .abc, .lucekeys.json).
 */
export function importSongFromBytes(bytes: Uint8Array, fileName: string): SongDocument {
  const lower = fileName.toLowerCase().trim();

  if (lower.endsWith('.mid') || lower.endsWith('.midi') || lower.endsWith('.kar')) {
    return parseMidiBytes(bytes, fileName);
  }
  if (lower.endsWith('.musicxml') || lower.endsWith('.xml') || lower.endsWith('.mxl')) {
    return parseMusicXmlBytes(bytes, fileName);
  }
  if (lower.endsWith('.abc')) {
    const text = new TextDecoder('utf-8').decode(bytes);
    return parseAbcText(text, fileName);
  }
  if (lower.endsWith('.json')) {
    const text = new TextDecoder('utf-8').decode(bytes);
    return parseSongDocument(JSON.parse(text));
  }

  throw new Error(
    `Format non supporté en Phase 1 (${fileName}). Formats pris en charge : .mid, .kar, .musicxml, .mxl, .abc, .lucekeys.json`,
  );
}

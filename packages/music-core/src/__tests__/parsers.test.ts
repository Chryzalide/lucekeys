import { zipSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { DEMO_SONGS } from '../demo-songs.js';
import { exportSongToMidiBytes } from '../exporters/midi.js';
import { importSongFromBytes } from '../parsers/index.js';

const SAMPLE_MUSICXML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>Test Menuet XML</work-title></work>
  <identification><creator type="composer">Test Bach</creator></identification>
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <time><beats>3</beats><beat-type>4</beat-type></time>
      </attributes>
      <direction><sound tempo="120"/></direction>
      <note>
        <pitch><step>D</step><octave>5</octave></pitch>
        <duration>2</duration>
        <staff>1</staff>
        <tie type="start"/>
        <notations><technical><fingering>5</fingering></technical></notations>
      </note>
      <note>
        <pitch><step>D</step><octave>5</octave></pitch>
        <duration>2</duration>
        <staff>1</staff>
        <tie type="stop"/>
      </note>
      <note>
        <pitch><step>G</step><octave>4</octave></pitch>
        <duration>2</duration>
        <staff>1</staff>
      </note>
      <backup><duration>6</duration></backup>
      <note>
        <pitch><step>G</step><octave>3</octave></pitch>
        <duration>4</duration>
        <staff>2</staff>
      </note>
      <note>
        <chord/>
        <pitch><step>B</step><octave>3</octave></pitch>
        <duration>4</duration>
        <staff>2</staff>
      </note>
      <forward><duration>2</duration></forward>
    </measure>
  </part>
</score-partwise>`;

const SAMPLE_ABC = `X:1
T:Menuet ABC Test
C:Traditionnel
M:3/4
L:1/4
Q:1/4=120
K:G
V:1 treble
d G A | F G2 |
V:2 bass
[G,B,]2 D, | [D,A,]3 |
`;

describe('parseurs et exporteur symboliques', () => {
  it('effectue un aller-retour fidèle export .mid -> import .mid', () => {
    const source = DEMO_SONGS[2]!; // Menuet en Sol
    const midiBytes = exportSongToMidiBytes(source);
    expect(midiBytes.byteLength).toBeGreaterThan(100);

    const reimported = importSongFromBytes(midiBytes, 'menuet.mid');
    expect(reimported.metadata.sourceFormat).toBe('midi');
    expect(reimported.notes.length).toBe(source.notes.length);
    expect(reimported.notes.some((n) => n.hand === 'R')).toBe(true);
    expect(reimported.notes.some((n) => n.hand === 'L')).toBe(true);
  });

  it('parse MusicXML avec portées, backup, accords, doigtés et liaisons (<tie>)', () => {
    const doc = importSongFromBytes(strToU8(SAMPLE_MUSICXML), 'test.musicxml');
    expect(doc.metadata.title).toBe('Test Menuet XML');
    expect(doc.metadata.composer).toBe('Test Bach');
    expect(doc.timing.tempos[0]?.bpm).toBe(120);
    expect(doc.timing.timeSignatures[0]).toMatchObject({ numerator: 3, denominator: 4 });

    // D5 liée sur 2 noires -> fusionnée en 1 note de durée 960 ticks (1000 ms à 120 BPM)
    const d5 = doc.notes.find((n) => n.midi === 74);
    expect(d5).toBeDefined();
    expect(d5?.hand).toBe('R');
    expect(d5?.finger).toBe(5);
    expect(d5?.durationTick).toBe(960);

    // Accord Main Gauche G3 + B3 à tick 0
    const leftNotes = doc.notes.filter((n) => n.hand === 'L');
    expect(leftNotes.map((n) => n.midi)).toEqual([55, 59]);
    expect(leftNotes[0]?.startTick).toBe(0);
    expect(leftNotes[1]?.startTick).toBe(0);
  });

  it('décompresse et parse une archive .mxl (ZIP avec META-INF/container.xml)', () => {
    const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container><rootfiles><rootfile full-path="score.musicxml"/></rootfiles></container>`;
    const mxlBytes = zipSync({
      'META-INF/container.xml': strToU8(containerXml),
      'score.musicxml': strToU8(SAMPLE_MUSICXML),
    });

    const doc = importSongFromBytes(mxlBytes, 'archive.mxl');
    expect(doc.metadata.title).toBe('Test Menuet XML');
    expect(doc.notes.length).toBe(4);
  });

  it('parse une partition ABC multi-voix avec armure K:G (F# automatique) et accords', () => {
    const doc = importSongFromBytes(strToU8(SAMPLE_ABC), 'menuet.abc');
    expect(doc.metadata.title).toBe('Menuet ABC Test');
    expect(doc.metadata.sourceFormat).toBe('abc');

    // En Sol majeur (K:G), F majuscule en V:1 vaut F#4 (MIDI 66) !
    const fSharp = doc.notes.find((n) => n.hand === 'R' && n.midi === 66);
    expect(fSharp).toBeDefined();

    const leftChord = doc.notes.filter((n) => n.hand === 'L' && n.startTick === 0);
    expect(leftChord.length).toBe(2);
  });
});

/**
 * Real ASCII TAB & Binary Guitar Pro (.gp3 / .gp4 / .gp5) Importer for Solo Cinema.
 * Pure TypeScript, zero external dependencies, 100% offline.
 */
import { organizeStudy, shortTuningLabel } from './coaching';
import { mod12, parseChordSymbol, shouldUseFlats } from './theory';
import type { ChordSegment } from './trackAnalyzer';
import type { BendSemitones, StudyDocument, StudyNote } from './studyTypes';

const STANDARD_STRINGS = [40, 45, 50, 55, 59, 64];

export interface AsciiTabOptions {
  title?: string;
  bpm?: number;
  stringsMidi?: number[];
  capo?: number;
  tuningId?: string;
}

interface ParsedToken {
  col: number;
  fret: number;
  bend: BendSemitones;
  bendRelease?: boolean;
  vibrato?: boolean;
  legato?: 'h' | 'p';
  slide?: '/' | '\\';
  muted?: boolean;
  extraNotes?: { offsetCols: number; fret: number; legato?: 'h' | 'p'; slide?: '/' | '\\' }[];
}

function isTabLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 6) return false;
  // Standard e|--- or 1|--- or |--- patterns containing hyphens
  return /^(?:[A-Ga-g1-8][#b♯♭]?\s*)?\|[-0-9hpbBr/\\~xX()\s|]+$/.test(trimmed) && trimmed.includes('-');
}

function parseTokensFromTabRow(rowText: string, barStartOffset: number): ParsedToken[] {
  const tokens: ParsedToken[] = [];
  // Find pipe start (skip string prefix like "e|" or "Eb|")
  const pipeIdx = rowText.indexOf('|');
  const start = pipeIdx >= 0 ? pipeIdx + 1 : 0;
  let i = start;

  while (i < rowText.length) {
    const ch = rowText[i];
    if (ch === 'x' || ch === 'X') {
      tokens.push({ col: i - start + barStartOffset, fret: 0, bend: 0, muted: true });
      i += 1;
      continue;
    }

    if (/\d/.test(ch)) {
      const col = i - start + barStartOffset;
      let j = i;
      while (j < rowText.length && /\d/.test(rowText[j])) j += 1;
      const fret = Math.min(24, Math.max(0, Number(rowText.slice(i, j))));
      let bend: BendSemitones = 0;
      let bendRelease = false;
      let vibrato = false;
      let slideIn: '/' | '\\' | undefined;
      const extraNotes: ParsedToken['extraNotes'] = [];

      if (i > start && (rowText[i - 1] === '/' || rowText[i - 1] === '\\')) {
        slideIn = rowText[i - 1] as '/' | '\\';
      }

      // Parse chained articulations: e.g. 21b22~, 15b17r15, 9p7, 7h9, 8/10
      while (j < rowText.length) {
        const op = rowText[j];
        if (op === 'b' || op === 'B') {
          j += 1;
          let k = j;
          while (k < rowText.length && /\d/.test(rowText[k])) k += 1;
          if (k > j) {
            const targetFret = Number(rowText.slice(j, k));
            const diff = Math.max(1, targetFret - fret);
            bend = diff >= 2 ? 2 : 1;
            j = k;
          } else {
            bend = 2;
          }
          if (rowText[j] === 'r' || rowText[j] === 'R') {
            bendRelease = true;
            j += 1;
            while (j < rowText.length && /\d/.test(rowText[j])) j += 1;
          }
        } else if (op === 'h' || op === 'p' || op === '/' || op === '\\') {
          const kind = op;
          j += 1;
          let k = j;
          while (k < rowText.length && /\d/.test(rowText[k])) k += 1;
          if (k > j) {
            const nextFret = Math.min(24, Math.max(0, Number(rowText.slice(j, k))));
            extraNotes.push({
              offsetCols: 2.2,
              fret: nextFret,
              legato: kind === 'h' || kind === 'p' ? kind : undefined,
              slide: kind === '/' || kind === '\\' ? kind : undefined,
            });
            j = k;
          } else {
            break;
          }
        } else if (op === '~') {
          vibrato = true;
          j += 1;
        } else {
          break;
        }
      }

      tokens.push({
        col,
        fret,
        bend,
        bendRelease: bendRelease || undefined,
        vibrato: vibrato || undefined,
        slide: slideIn,
        extraNotes: extraNotes.length > 0 ? extraNotes : undefined,
      });
      i = j;
      continue;
    }

    i += 1;
  }
  return tokens;
}

function extractChordHeaders(line: string, blockOffsetCols: number): { col: number; chord: string }[] {
  const out: { col: number; chord: string }[] = [];
  const re = /\b([A-G][#b]?(?:maj7|min7|m7b5|m7|m9|m6|maj9|m|dim|aug|sus2|sus4|add9|7|9|6|5)?(?:\/[A-G][#b]?)?)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    const sym = m[1];
    if (parseChordSymbol(sym)) {
      out.push({ col: m.index + blockOffsetCols, chord: sym });
    }
  }
  return out;
}

/**
 * Parse standard multi-line ASCII guitar TAB (Ultimate Guitar / plain text)
 * into a full Solo Cinema StudyDocument.
 */
export function parseAsciiTab(rawText: string, options: AsciiTabOptions = {}): StudyDocument {
  const stringsMidi = options.stringsMidi && options.stringsMidi.length >= 4
    ? [...options.stringsMidi]
    : [...STANDARD_STRINGS];
  const capo = options.capo ?? 0;
  const bpm = Math.max(40, Math.min(240, options.bpm ?? 120));
  const tuningId = options.tuningId ?? 'standard';
  const tuningLabel = shortTuningLabel(tuningId);

  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const blocks: { headerLine?: string; tabLines: string[] }[] = [];

  let i = 0;
  while (i < lines.length) {
    if (isTabLine(lines[i])) {
      const headerLine = i > 0 && !isTabLine(lines[i - 1]) ? lines[i - 1] : undefined;
      const tabLines: string[] = [];
      while (i < lines.length && isTabLine(lines[i])) {
        tabLines.push(lines[i]);
        i += 1;
      }
      if (tabLines.length >= 4 && tabLines.length <= 8) {
        blocks.push({ headerLine, tabLines });
      }
    } else {
      i += 1;
    }
  }

  if (blocks.length === 0) {
    throw new Error('No valid 4–8 string ASCII TAB block found (expected lines like e|--5--7--|).');
  }

  const allTokens: { col: number; stringIndex: number; tok: ParsedToken }[] = [];
  const rawChords: { col: number; chord: string }[] = [];
  let blockColOffset = 0;

  for (const blk of blocks) {
    const rowLen = Math.max(...blk.tabLines.map((l) => l.length));
    if (blk.headerLine) {
      rawChords.push(...extractChordHeaders(blk.headerLine, blockColOffset));
    }
    const count = Math.min(stringsMidi.length, blk.tabLines.length);
    for (let r = 0; r < count; r++) {
      // Standard TAB has highest string at top (index 0 in block -> stringsMidi.length - 1)
      const stringIndex = stringsMidi.length - 1 - r;
      const rowTokens = parseTokensFromTabRow(blk.tabLines[r], blockColOffset);
      for (const tok of rowTokens) {
        allTokens.push({ col: tok.col, stringIndex, tok });
      }
    }
    blockColOffset += rowLen + 4;
  }

  if (allTokens.length === 0) {
    throw new Error('TAB block found, but no fret numbers were detected.');
  }

  allTokens.sort((a, b) => a.col - b.col || a.stringIndex - b.stringIndex);

  // Convert character columns into realistic timestamps from BPM (4 columns ≈ 1 eighth note)
  const eighthSec = 60 / bpm / 2;
  const secPerCol = eighthSec / 3.2;
  const minCol = allTokens[0].col;

  const rawNotes: StudyNote[] = [];
  let noteCounter = 0;

  for (let idx = 0; idx < allTokens.length; idx++) {
    const item = allTokens[idx];
    const nextItem = allTokens[idx + 1];
    const startSec = Math.max(0, (item.col - minCol) * secPerCol);
    const gapSec = nextItem ? Math.max(0.14, (nextItem.col - item.col) * secPerCol) : 0.65;
    const endSec = startSec + Math.min(2.6, Math.max(0.18, gapSec * 0.92));

    const baseMidi = (stringsMidi[item.stringIndex] ?? 40) + capo + item.tok.fret;
    rawNotes.push({
      id: `ascii-n${noteCounter++}`,
      startSec,
      endSec,
      midi: baseMidi + item.tok.bend,
      baseMidi,
      stringIndex: item.stringIndex,
      fret: item.tok.fret,
      bend: item.tok.bend,
      bendRelease: item.tok.bendRelease,
      vibrato: item.tok.vibrato,
      slide: item.tok.slide,
      muted: item.tok.muted,
      confidence: 1,
    });

    if (item.tok.extraNotes) {
      let curOffset = 0;
      for (const ex of item.tok.extraNotes) {
        curOffset += ex.offsetCols;
        const exStart = startSec + curOffset * secPerCol * 0.65;
        const exEnd = Math.max(exStart + 0.16, endSec);
        const exBaseMidi = (stringsMidi[item.stringIndex] ?? 40) + capo + ex.fret;
        rawNotes.push({
          id: `ascii-n${noteCounter++}`,
          startSec: exStart,
          endSec: exEnd,
          midi: exBaseMidi,
          baseMidi: exBaseMidi,
          stringIndex: item.stringIndex,
          fret: ex.fret,
          bend: 0,
          legato: ex.legato,
          slide: ex.slide,
          confidence: 1,
        });
      }
    }
  }

  rawNotes.sort((a, b) => a.startSec - b.startSec || a.stringIndex - b.stringIndex);
  const totalDurationSec = Math.max(2, rawNotes[rawNotes.length - 1].endSec + 0.6);

  // Infer key from pitch classes or header chords
  const pcCounts = new Array<number>(12).fill(0);
  for (const n of rawNotes) pcCounts[mod12(n.baseMidi)] += n.endSec - n.startSec;
  let keyRootPc = 0;
  let bestWeight = -1;
  for (let pc = 0; pc < 12; pc++) {
    if (pcCounts[pc] > bestWeight) {
      bestWeight = pcCounts[pc];
      keyRootPc = pc;
    }
  }
  const keyIsMinor = pcCounts[mod12(keyRootPc + 3)] >= pcCounts[mod12(keyRootPc + 4)];
  const preferFlats = shouldUseFlats(keyRootPc, keyIsMinor);

  let chords: ChordSegment[] = [];
  if (rawChords.length > 0) {
    rawChords.sort((a, b) => a.col - b.col);
    chords = rawChords.map((c, idx) => {
      const startSec = Math.max(0, (c.col - minCol) * secPerCol);
      const next = rawChords[idx + 1];
      const endSec = next
        ? Math.max(startSec + 0.3, (next.col - minCol) * secPerCol)
        : totalDurationSec;
      return { chord: c.chord, startSec, endSec, confidence: 90 };
    });
  } else {
    const firstChord = parseChordSymbol(rawChords[0]?.chord ?? '')?.symbol;
    chords = [
      {
        chord: firstChord ?? `${['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][keyRootPc]}${keyIsMinor ? 'm' : ''}`,
        startSec: 0,
        endSec: totalDurationSec,
        confidence: 70,
      },
    ];
  }

  const { notes, phrases } = organizeStudy(rawNotes, {
    stringsMidi,
    capo,
    rootPc: keyRootPc,
    isMinor: keyIsMinor,
    tuningLabel,
    chords,
    totalDurationSec,
    preferFlats,
    bpm,
  });

  const rootName = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][keyRootPc];
  return {
    id: `ascii-tab-${Date.now()}`,
    title: options.title?.trim() || 'Imported ASCII TAB',
    subtitle: `${notes.length} notes · ${bpm} BPM`,
    sourceKind: 'decoded',
    durationSec: totalDurationSec,
    bpm,
    tuningId,
    tuningLabel,
    stringsMidi,
    capo,
    keyRootPc,
    keyIsMinor,
    keyName: `${rootName} ${keyIsMinor ? 'minor' : 'major'}`,
    scaleId: keyIsMinor ? 'minor-pentatonic' : 'major',
    chords,
    notes,
    phrases,
    callouts: [],
  };
}

/* ------------------------------------------------------------------ */
/* Binary Guitar Pro (.gp3 / .gp4 / .gp5) Parser                      */
/* ------------------------------------------------------------------ */

class GpBinaryReader {
  private readonly view: DataView;
  private readonly bytes: Uint8Array;
  public offset = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get remaining(): number {
    return this.bytes.length - this.offset;
  }

  readByte(): number {
    if (this.offset >= this.bytes.length) throw new Error('Unexpected end of Guitar Pro file.');
    return this.bytes[this.offset++];
  }

  readSignedByte(): number {
    if (this.offset >= this.bytes.length) throw new Error('Unexpected end of Guitar Pro file.');
    const v = this.view.getInt8(this.offset);
    this.offset += 1;
    return v;
  }

  readInt32(): number {
    if (this.offset + 4 > this.bytes.length) throw new Error('Unexpected end of Guitar Pro file.');
    const v = this.view.getInt32(this.offset, true);
    this.offset += 4;
    return v;
  }

  skip(n: number) {
    this.offset = Math.min(this.bytes.length, Math.max(0, this.offset + n));
  }

  readAscii(len: number): string {
    const safeLen = Math.max(0, Math.min(len, this.remaining));
    let out = '';
    for (let i = 0; i < safeLen; i++) {
      const ch = this.bytes[this.offset + i];
      if (ch !== 0) out += String.fromCharCode(ch);
    }
    this.offset += safeLen;
    return out;
  }

  readByteSizeString(fixedLen: number): string {
    const len = this.readByte();
    const raw = this.readAscii(fixedLen);
    return raw.slice(0, Math.min(len, raw.length));
  }

  readIntByteSizeString(): string {
    const total = this.readInt32();
    if (total <= 0 || total > 65536) {
      if (total > 0) this.skip(Math.min(total, this.remaining));
      return '';
    }
    const strLen = this.readByte();
    const text = this.readAscii(Math.max(0, total - 1));
    return text.slice(0, Math.min(strLen, text.length));
  }

  readIntSizeString(): string {
    const len = this.readInt32();
    if (len <= 0 || len > 65536) return '';
    return this.readAscii(len);
  }
}

export interface GpTrackInfo {
  index: number;
  name: string;
  isPercussion: boolean;
  stringsMidi: number[];
}

export interface GpParsedFile {
  version: string;
  major: 3 | 4 | 5;
  title: string;
  artist: string;
  tempo: number;
  tracks: GpTrackInfo[];
  buildDocument: (trackIndex: number) => StudyDocument;
}

export function parseGuitarProFile(bytes: Uint8Array): GpParsedFile {
  if (!bytes || bytes.length < 40) {
    throw new Error('File is too small to be a valid Guitar Pro (.gp3/.gp4/.gp5) file.');
  }

  // Detect ZIP/GPX (GP6/GP7) cleanly
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    throw new Error('Guitar Pro 6/7 (.gpx/.gp) archive detected — export as .gp5 or ASCII TAB to import.');
  }

  const r = new GpBinaryReader(bytes);
  const headerStr = r.readByteSizeString(30);
  const verMatch = /FICHIER GUITAR PRO v(3|4|5)\.(\d{2})/i.exec(headerStr);
  if (!verMatch) {
    throw new Error('Unsupported or corrupted Guitar Pro file (expected GP3, GP4, or GP5 header).');
  }
  const major = Number(verMatch[1]) as 3 | 4 | 5;
  const minor = Number(verMatch[2]);

  // Song info block
  const title = r.readIntByteSizeString() || 'Guitar Pro Study';
  r.readIntByteSizeString(); // subtitle
  const artist = r.readIntByteSizeString();
  r.readIntByteSizeString(); // album
  if (major === 5) r.readIntByteSizeString(); // lyricist
  r.readIntByteSizeString(); // music author
  r.readIntByteSizeString(); // copyright
  r.readIntByteSizeString(); // tab author
  r.readIntByteSizeString(); // instructions

  const noticeCount = Math.max(0, Math.min(500, r.readInt32()));
  for (let i = 0; i < noticeCount && r.remaining > 4; i++) {
    r.readIntByteSizeString();
  }

  if (major <= 4) {
    r.readByte(); // triplet feel
  }

  // Lyrics block (GP4 & GP5)
  if (major >= 4 && r.remaining > 8) {
    r.readInt32(); // lyric track
    for (let i = 0; i < 5 && r.remaining > 8; i++) {
      r.readInt32();
      r.readIntSizeString();
    }
  }

  // GP5 page setup / score info
  if (major === 5 && r.remaining > 40) {
    if (minor > 0) r.skip(19);
    else r.skip(15);
    r.skip(28); // page margins & size
    for (let i = 0; i < 11 && r.remaining > 4; i++) {
      r.readIntByteSizeString();
    }
  }

  const rawTempo = r.remaining >= 4 ? r.readInt32() : 120;
  const tempo = rawTempo >= 30 && rawTempo <= 300 ? rawTempo : 120;
  if (major === 5 && minor > 0 && r.remaining >= 1) r.readByte(); // hide tempo
  if (r.remaining >= 5) {
    r.readSignedByte(); // key
    if (major >= 4) r.readInt32(); // octave
  }

  // MIDI channels (64 ports * 12 bytes = 768 bytes)
  if (r.remaining >= 768) r.skip(768);
  if (major === 5 && r.remaining >= 42) r.skip(42);

  const measureCount = Math.max(0, Math.min(512, r.remaining >= 4 ? r.readInt32() : 0));
  const trackCount = Math.max(1, Math.min(32, r.remaining >= 4 ? r.readInt32() : 1));

  // Measure headers
  const measureBeats: number[] = [];
  let curNum = 4;
  let curDen = 4;
  for (let m = 0; m < measureCount && r.remaining > 2; m++) {
    if (major === 5 && m > 0) r.readByte();
    const flags = r.readByte();
    if (flags & 0x01) curNum = r.readSignedByte();
    if (flags & 0x02) curDen = r.readSignedByte();
    if (flags & 0x08) r.readSignedByte(); // repeat end
    if (flags & 0x10) r.readByte(); // alt endings
    if (flags & 0x20) {
      r.readIntByteSizeString(); // marker
      r.skip(4);
    }
    if (flags & 0x40) {
      r.readSignedByte(); // key root
      r.readSignedByte(); // key type
    }
    if (major === 5 && r.remaining >= 6) {
      if (flags & 0x03) r.skip(4);
      if (!(flags & 0x10)) r.readByte();
      r.readByte(); // triplet feel
    }
    measureBeats.push(Math.max(1, curNum * (4 / Math.max(1, curDen))));
  }

  // Track headers
  const tracks: GpTrackInfo[] = [];
  for (let t = 0; t < trackCount && r.remaining > 10; t++) {
    if (major === 5 && (t === 0 || minor === 0)) r.readByte();
    const tFlags = r.readByte();
    const isPercussion = Boolean(tFlags & 0x01);
    const name = r.readByteSizeString(40) || `Track ${t + 1}`;
    const strCount = Math.max(4, Math.min(8, r.readInt32()));
    const gpTuning: number[] = [];
    for (let s = 0; s < 7; s++) {
      const midi = r.readInt32();
      if (s < strCount) gpTuning.push(midi);
    }
    // GP stores high-to-low; reverse to low-to-high for FretLab
    const stringsMidi = gpTuning.slice().reverse();
    r.skip(4); // midi port
    r.skip(4); // channel
    r.skip(4); // channel effects
    r.skip(4); // frets
    r.skip(4); // capo
    r.skip(4); // color
    if (major === 5 && r.remaining >= 49) {
      r.skip(minor > 0 ? 49 : 45);
      if (minor > 0) {
        r.readIntByteSizeString();
        r.readIntByteSizeString();
      }
    }
    tracks.push({ index: t, name, isPercussion, stringsMidi });
  }

  // Parse beats/notes per measure per track
  const trackRawNotes: {
    startSec: number;
    endSec: number;
    stringIndex: number;
    fret: number;
    bend: BendSemitones;
    vibrato?: boolean;
    legato?: 'h' | 'p';
    slide?: '/' | '\\';
    muted?: boolean;
  }[][] = tracks.map(() => []);
  const trackChords: ChordSegment[][] = tracks.map(() => []);

  let curMeasureStartSec = 0;
  const secPerBeat = 60 / tempo;

  for (let m = 0; m < measureCount && r.remaining > 4; m++) {
    const measureDur = (measureBeats[m] ?? 4) * secPerBeat;
    for (let t = 0; t < tracks.length && r.remaining > 4; t++) {
      const voices = major === 5 ? 2 : 1;
      for (let v = 0; v < voices && r.remaining > 4; v++) {
        const beatCount = Math.max(0, Math.min(64, r.readInt32()));
        let curTime = curMeasureStartSec;

        for (let b = 0; b < beatCount && r.remaining > 2; b++) {
          const bFlags = r.readByte();
          const dotted = Boolean(bFlags & 0x01);
          const durExp = r.readSignedByte(); // -2=whole .. 4=64th
          let beatsDur = Math.pow(2, -durExp); // 0->1 quarter
          if (dotted) beatsDur *= 1.5;
          if (bFlags & 0x20) {
            r.readInt32(); // tuplet
          }
          const durSec = Math.max(0.08, beatsDur * secPerBeat);

          if (bFlags & 0x02) {
            // Chord diagram
            if (major === 5 && r.remaining >= 1) {
              const fmt = r.readByte();
              if (fmt === 0 && r.remaining >= 25) {
                const cname = r.readByteSizeString(20);
                if (cname && v === 0) trackChords[t].push({ chord: cname, startSec: curTime, endSec: curTime + durSec, confidence: 92 });
                r.skip(5);
              } else if (r.remaining >= 25) {
                r.skip(16);
                const cname = r.readByteSizeString(20);
                if (cname && v === 0) trackChords[t].push({ chord: cname, startSec: curTime, endSec: curTime + durSec, confidence: 92 });
                r.skip(Math.min(40, r.remaining));
              }
            } else if (r.remaining >= 25) {
              r.skip(1);
              const cname = r.readByteSizeString(20);
              if (cname && v === 0) trackChords[t].push({ chord: cname, startSec: curTime, endSec: curTime + durSec, confidence: 92 });
              r.skip(Math.min(28, r.remaining));
            }
          }
          if (bFlags & 0x04) r.readIntByteSizeString(); // text
          if (bFlags & 0x08) {
            // Beat effects
            const eff1 = r.readByte();
            const eff2 = major >= 4 ? r.readByte() : 0;
            if (eff1 & 0x20) r.readByte(); // tap/slap
            if (eff2 & 0x04) r.skip(12); // tremolo bar
            if (eff1 & 0x40) r.skip(2); // stroke
            if (eff2 & 0x02) r.readByte(); // pickstroke
          }
          if (bFlags & 0x10) {
            // Mix table change
            r.readSignedByte();
            if (major === 5) r.skip(16);
            for (let k = 0; k < 8; k++) {
              const val = r.readSignedByte();
              if (val >= 0 && k < 6) r.readByte();
            }
            if (major === 5) r.readByte();
          }

          const stringMask = r.readByte();
          const strCount = tracks[t].stringsMidi.length;
          for (let sBit = 6; sBit >= 0; sBit--) {
            if (!(stringMask & (1 << sBit))) continue;
            if (r.remaining < 2) break;
            const nFlags = r.readByte();
            if (nFlags & 0x20) r.readByte(); // note type
            if (major < 5 && (nFlags & 0x01)) r.skip(2);
            if (nFlags & 0x10) r.readSignedByte(); // dynamic
            let fret = 0;
            if (nFlags & 0x20) fret = Math.max(0, Math.min(24, r.readSignedByte()));
            if (nFlags & 0x80) r.skip(2); // fingering
            if (major === 5 && (nFlags & 0x01)) r.skip(8);
            if (major === 5) r.readByte();

            let bend: BendSemitones = 0;
            let vibrato = Boolean(nFlags & 0x40);
            let legato: 'h' | 'p' | undefined;
            let slide: '/' | '\\' | undefined;
            if (nFlags & 0x08) {
              const ne1 = r.readByte();
              const ne2 = major >= 4 ? r.readByte() : 0;
              if (ne1 & 0x01) {
                r.readByte();
                const val = r.readInt32();
                const pts = Math.max(0, Math.min(32, r.readInt32()));
                r.skip(pts * 9);
                bend = val >= 150 ? 2 : 1;
              }
              if (ne1 & 0x10) r.skip(major >= 4 ? 5 : 4); // grace
              if (ne2 & 0x04) r.readByte(); // tremolo picking
              if (ne2 & 0x08) {
                const sType = r.readSignedByte();
                slide = sType < 0 ? '\\' : '/';
              }
              if (ne2 & 0x10) r.readByte(); // harmonic
              if (ne2 & 0x20) r.skip(2); // trill
              if (ne1 & 0x02) legato = 'h';
              if (ne2 & 0x40) vibrato = true;
            }

            if (v === 0 && !tracks[t].isPercussion) {
              const stringIndex = Math.max(0, Math.min(strCount - 1, strCount - 1 - (6 - sBit)));
              trackRawNotes[t].push({
                startSec: curTime,
                endSec: curTime + durSec,
                stringIndex,
                fret,
                bend,
                vibrato: vibrato || undefined,
                legato,
                slide,
              });
            }
          }
          if (major === 5 && r.remaining >= 1) r.readByte(); // GP5 beat flags2
          curTime += durSec;
        }
      }
    }
    if (major === 5 && m < measureCount - 1 && r.remaining >= 1) r.readByte();
    curMeasureStartSec += measureDur;
  }

  return {
    version: `GP${major}.${String(minor).padStart(2, '0')}`,
    major,
    title,
    artist,
    tempo,
    tracks,
    buildDocument: (trackIndex: number): StudyDocument => {
      const safeIdx = Math.max(0, Math.min(tracks.length - 1, trackIndex));
      const tr = tracks[safeIdx] ?? { index: 0, name: 'Lead Guitar', isPercussion: false, stringsMidi: STANDARD_STRINGS };
      const notesList = trackRawNotes[safeIdx] ?? [];
      const chordsList = trackChords[safeIdx] ?? [];

      const rawNotes: StudyNote[] = notesList.map((n, idx) => {
        const baseMidi = (tr.stringsMidi[n.stringIndex] ?? 40) + n.fret;
        return {
          id: `gp-n${idx}`,
          startSec: n.startSec,
          endSec: n.endSec,
          midi: baseMidi + n.bend,
          baseMidi,
          stringIndex: n.stringIndex,
          fret: n.fret,
          bend: n.bend,
          vibrato: n.vibrato,
          legato: n.legato,
          slide: n.slide,
          confidence: 1,
        };
      });

      const totalDurationSec = rawNotes.length > 0
        ? Math.max(4, rawNotes[rawNotes.length - 1].endSec + 0.5)
        : Math.max(4, curMeasureStartSec || 8);

      const chords: ChordSegment[] = chordsList.length > 0
        ? chordsList
        : [{ chord: 'Em', startSec: 0, endSec: totalDurationSec, confidence: 70 }];

      const keyRootPc = rawNotes.length > 0 ? mod12(rawNotes[0].baseMidi) : 4;
      const { notes, phrases } = organizeStudy(rawNotes, {
        stringsMidi: tr.stringsMidi,
        capo: 0,
        rootPc: keyRootPc,
        isMinor: true,
        tuningLabel: 'Standard',
        chords,
        totalDurationSec,
        bpm: tempo,
      });

      return {
        id: `gp-study-${Date.now()}`,
        title: artist ? `${title} — ${artist}` : title,
        subtitle: `${tr.name} · GP${major} · ${tempo} BPM`,
        sourceKind: 'decoded',
        durationSec: totalDurationSec,
        bpm: tempo,
        tuningId: 'standard',
        tuningLabel: 'Standard',
        stringsMidi: tr.stringsMidi,
        capo: 0,
        keyRootPc,
        keyIsMinor: true,
        keyName: `${['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][keyRootPc]} minor`,
        scaleId: 'minor-pentatonic',
        chords,
        notes,
        phrases,
        callouts: [],
      };
    },
  };
}

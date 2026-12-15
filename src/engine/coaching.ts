/**
 * Editorial coaching engine for Solo Cinema:
 * - Ergonomic left-hand fingering assignment (1–4, T thumb, 0 open, × mute)
 * - Phrase classification + SVG contour sparkline data
 * - Dynamic micro-coaching instructions
 * - CAGED SHAPE vs SOUNDS resolution across alternate tunings and capo
 * - YouTube URL parser and `.fretstudy.json` study-pack serialization
 */
import {
  CAGED_ORDER,
  getCagedWindows,
  mod12,
  noteName,
  parseChordSymbol,
  shouldUseFlats,
  type CagedShapeName,
} from './theory';
import type { ChordSegment } from './trackAnalyzer';
import {
  STUDY_PACK_FORMAT,
  STUDY_PACK_VERSION,
  type BendSemitones,
  type FingerNumber,
  type PhraseContour,
  type StudyCallout,
  type StudyDocument,
  type StudyNote,
  type StudyPack,
  type StudyPhrase,
} from './studyTypes';

/* ------------------------------------------------------------------ */
/* Tuning helpers & SHAPE vs SOUNDS                                    */
/* ------------------------------------------------------------------ */

const CAGED_SET = new Set<string>(CAGED_ORDER);

export const SHAPE_ROOT_PC: Record<CagedShapeName, number> = {
  C: 0,
  A: 9,
  G: 7,
  E: 4,
  D: 2,
};

/** Root-string index inside the 6-string core for each CAGED shape. */
const SHAPE_ROOT_STRING_OFFSET: Record<CagedShapeName, number> = {
  E: 0,
  A: 1,
  C: 1,
  G: 0,
  D: 2,
};

const CORE_STANDARD_OPEN = [40, 45, 50, 55, 59, 64]; // E A D G B E

export function coreStringOffset(stringCount: number): number {
  return stringCount >= 8 ? 2 : stringCount === 7 ? 1 : 0;
}

export function isCagedShape(value: unknown): value is CagedShapeName {
  return typeof value === 'string' && CAGED_SET.has(value);
}

/**
 * Actual sounding root pitch class produced by a CAGED shape grip on the
 * active tuning + capo. An Eb-tuned C shape sounds B; a C shape with capo 2
 * sounds D.
 */
export function soundingRootForShape(
  shape: CagedShapeName,
  stringsMidi: number[],
  capo = 0,
): number {
  const core = coreStringOffset(stringsMidi.length);
  const rootIdx = core + SHAPE_ROOT_STRING_OFFSET[shape];
  const actualOpen = stringsMidi[rootIdx] ?? CORE_STANDARD_OPEN[SHAPE_ROOT_STRING_OFFSET[shape]];
  const stdOpenPc = mod12(CORE_STANDARD_OPEN[SHAPE_ROOT_STRING_OFFSET[shape]]);
  const anchor = mod12(SHAPE_ROOT_PC[shape] - stdOpenPc);
  return mod12(actualOpen + capo + anchor);
}

function chordSuffix(symbol: string | null | undefined): string {
  if (!symbol) return '';
  const main = symbol.split('/')[0].trim();
  const match = /^[A-Ga-g](?:[#b♯♭]?)(.*)$/.exec(main);
  return match ? match[1] : '';
}

/** e.g. shape 'C' over chord 'Bm' in Eb tuning, or 'C' with capo 2 => 'D'. */
export function resolveSoundsForShape(
  shape: CagedShapeName | string | undefined,
  chordSymbol: string | null | undefined,
  stringsMidi: number[],
  capo = 0,
): string {
  if (!isCagedShape(shape)) return chordSymbol ?? '';
  const soundingRoot = soundingRootForShape(shape, stringsMidi, capo);
  const suffix = chordSuffix(chordSymbol);
  const useFlats = shouldUseFlats(soundingRoot, /^m(?!aj)/.test(suffix));
  return `${noteName(soundingRoot, useFlats)}${suffix}`;
}

/** Pick the CAGED shape + anchor fret whose grip sits nearest `fretHint`. */
export function shapeForSoundingChord(
  soundingRootPc: number,
  stringsMidi: number[],
  capo = 0,
  fretHint = 0,
): { shape: CagedShapeName; anchorFret: number } {
  const windows = getCagedWindows(soundingRootPc, stringsMidi.map((m) => m + capo), Math.max(0, 24 - capo), false);
  let best: { shape: CagedShapeName; anchorFret: number; dist: number } | null = null;
  for (const win of windows) {
    const center = (win.minFret + win.maxFret) / 2;
    const dist = Math.abs(center - fretHint);
    if (!best || dist < best.dist) {
      best = { shape: win.shape, anchorFret: win.anchorFret, dist };
    }
  }
  return best ? { shape: best.shape, anchorFret: best.anchorFret } : { shape: 'E', anchorFret: 0 };
}

export interface BoxInfo {
  box: number;
  shape: CagedShapeName;
  minFret: number;
  maxFret: number;
  anchorFret: number;
  boxLabel: string;
  isMinor: boolean;
}

/**
 * Map a set of frets onto a clean 4-fret playing box (`BOX 1 · 7–10`,
 * `BOX 1 · 19–22`) using the active key's CAGED pentatonic box numbering.
 */
export function computeBoxInfo(
  frets: number[],
  rootPc: number,
  stringsMidi: number[],
  capo = 0,
  isMinor = true,
): BoxInfo {
  const positive = frets.filter((f) => f > 0);
  const median = positive.length > 0
    ? [...positive].sort((a, b) => a - b)[Math.floor(positive.length / 2)]
    : 0;
  const windows = getCagedWindows(rootPc, stringsMidi.map((m) => m + capo), 24, isMinor);
  let best: { win: (typeof windows)[number]; score: number } | null = null;
  for (const win of windows) {
    const anchor = Math.max(0, Math.min(24, win.anchorFret));
    const covers = positive.filter((f) => f >= win.minFret && f <= win.maxFret).length;
    const dist = Math.abs(anchor - median);
    const score = dist - covers * 2.5 + (win.anchorFret < 0 ? 2 : 0);
    if (!best || score < best.score) best = { win, score };
  }
  if (best) {
    const anchor = Math.max(0, Math.min(24 - 3, best.win.anchorFret));
    const minFret = Math.max(0, anchor);
    const maxFret = Math.min(24, anchor + 3);
    const box = best.win.pentatonicBox;
    return {
      box,
      shape: best.win.shape,
      minFret,
      maxFret,
      anchorFret: anchor,
      boxLabel: `BOX ${box} · ${minFret}–${maxFret}`,
      isMinor,
    };
  }
  const fallback = Math.max(0, Math.min(20, Math.floor(median)));
  return {
    box: 1,
    shape: 'E',
    minFret: fallback,
    maxFret: fallback + 3,
    anchorFret: fallback,
    boxLabel: `BOX 1 · ${fallback}–${fallback + 3}`,
    isMinor,
  };
}

export function shortTuningLabel(tuningId: string, tuningName?: string): string {
  const map: Record<string, string> = {
    standard: 'Standard',
    'drop-d': 'Drop D',
    'eb-standard': 'E♭',
    'd-standard': 'D Standard',
    'drop-c': 'Drop C',
    'drop-b': 'Drop B',
    dadgad: 'DADGAD',
    'open-g': 'Open G',
    'open-d': 'Open D',
    'open-e': 'Open E',
    'open-c': 'Open C',
    'all-fourths': 'All 4ths',
    '7-standard': '7-String',
    '7-drop-a': '7 Drop A',
    '8-standard': '8-String',
    baritone: 'Baritone',
    'bass-4': '4 Bass',
    'bass-5': '5 Bass',
    ukulele: 'Ukulele',
    mandolin: 'Mandolin',
  };
  if (map[tuningId]) return map[tuningId];
  if (tuningName) return tuningName.split(' (')[0];
  return tuningId;
}

/* ------------------------------------------------------------------ */
/* String labels & technique labels                                    */
/* ------------------------------------------------------------------ */

export function stringLabel(stringIndex: number, stringsMidi: number[], capo = 0): string {
  const open = stringsMidi[stringIndex];
  if (open === undefined) return '?';
  const name = noteName(mod12(open + capo), true);
  if (stringIndex === stringsMidi.length - 1 && stringsMidi.length >= 4) {
    return `High ${name.toLowerCase()}`;
  }
  if (stringIndex === 0 && stringsMidi.length >= 4) return `Low ${name}`;
  return name;
}

export function techniqueLabel(note: StudyNote): string {
  if (note.muted) return 'Muted';
  const parts: string[] = [];
  if (note.bend > 0 && note.vibrato) return 'Bend + vibrato';
  if (note.bend === 1) parts.push('Half-step bend');
  if (note.bend === 2) parts.push('Whole-step bend');
  if (note.vibrato && note.bend === 0) parts.push('Vibrato');
  if (note.legato === 'h') parts.push('Hammer-on');
  if (note.legato === 'p') parts.push('Pull-off');
  if (note.slide === '/') parts.push('Slide in');
  if (note.slide === '\\') parts.push('Slide out');
  if (parts.length === 0) return 'Pick';
  return parts.join(' + ');
}

export interface PitchTarget {
  baseName: string;
  targetName: string;
  /** e.g. `C# → D`, or just `C#` for an unbent note. */
  label: string;
}

export function describeBendTarget(note: StudyNote, preferFlats?: boolean): PitchTarget {
  const flats = preferFlats ?? shouldUseFlats(mod12(note.baseMidi), false);
  const baseName = noteName(note.baseMidi, flats);
  const targetMidi = note.midi !== undefined ? note.midi : note.baseMidi + (note.bend || 0);
  const targetName = noteName(targetMidi, flats);
  if (!note.bend || note.bend <= 0) {
    return { baseName, targetName: baseName, label: baseName };
  }
  return { baseName, targetName, label: `${baseName} → ${targetName}` };
}

/** TAB token string for a note (used by tests, ASCII export and tooltips). */
export function formatTabToken(
  note: StudyNote,
  next?: StudyNote | null,
  preferFlats?: boolean,
): string {
  if (note.muted) return 'x';
  if (next && next.legato === 'p') return `${note.fret}p${next.fret}`;
  if (next && next.legato === 'h') return `${note.fret}h${next.fret}`;
  if (note.bend > 0) {
    return `${note.fret}b${note.fret + note.bend}${note.vibrato ? '~' : ''}`;
  }
  if (note.slide === '/' && next) return `${note.fret}/${next.fret}`;
  if (note.vibrato) return `${note.fret}~`;
  void preferFlats;
  return `${note.fret}`;
}

/* ------------------------------------------------------------------ */
/* Ergonomic fingerings                                                */
/* ------------------------------------------------------------------ */

const FINGER_NUM: Record<string, number> = { '1': 1, '2': 2, '3': 3, '4': 4 };

function inferPhraseIndex(notes: StudyNote[], idx: number): number {
  const n = notes[idx];
  if (typeof n.phraseIndex === 'number') return n.phraseIndex;
  // Fallback: group contiguous notes by a 0.8s gap.
  let group = 0;
  for (let i = 1; i <= idx; i++) {
    if (notes[i].startSec - notes[i - 1].endSec > 0.8) group += 1;
  }
  return group;
}

/**
 * Assign natural left-hand fingers to every note.
 * - `0` open, `×` muted
 * - `T` thumb-over bass note (low strings, fret ≥ 5, near the box anchor)
 * - Bend notes get ring finger `3` (supported by `2`)
 * - Otherwise finger 1–4 tracks the distance from the phrase's box anchor fret
 */
export function assignFingerings(
  notes: StudyNote[],
  stringsMidi: number[],
  capo = 0,
): StudyNote[] {
  const sorted = [...notes].sort((a, b) => a.startSec - b.startSec || a.stringIndex - b.stringIndex);
  const groups = new Map<number, number[]>();
  sorted.forEach((_note, idx) => {
    const phrase = inferPhraseIndex(sorted, idx);
    const list = groups.get(phrase) ?? [];
    list.push(idx);
    groups.set(phrase, list);
  });

  const anchors = new Map<number, number>();
  for (const [phrase, indices] of groups) {
    const positive = indices.map((i) => sorted[i].fret).filter((f) => f > 0);
    anchors.set(phrase, positive.length > 0 ? Math.min(...positive) : 0);
  }

  const out = sorted.map((note) => ({ ...note }));
  const bassLimit = stringsMidi.length >= 7 ? 1 : 0;
  for (let idx = 0; idx < out.length; idx++) {
    const note = out[idx];
    const phrase = inferPhraseIndex(out, idx);
    const anchor = anchors.get(phrase) ?? 0;
    let finger: FingerNumber;
    if (note.muted) {
      finger = '×';
    } else if (note.fret === 0) {
      finger = '0';
    } else {
      const parsed = note.chord ? parseChordSymbol(note.chord) : null;
      const isChordRoot = parsed !== null && mod12(note.baseMidi) === parsed.rootPc;
      const thumbHint = note.finger === 'T';
      const thumbCandidate =
        note.stringIndex <= bassLimit &&
        ((note.fret >= 5 && note.fret <= anchor + 2 && isChordRoot) || thumbHint);
      if (thumbCandidate) {
        finger = 'T';
      } else if (note.bend > 0) {
        finger = '3';
      } else {
        let num = Math.max(1, Math.min(4, 1 + Math.max(0, note.fret - anchor)));
        // Stacked same-fret double-stops: use a higher finger on the upper string.
        const prev = idx > 0 ? out[idx - 1] : null;
        if (
          prev &&
          prev.fret === note.fret &&
          prev.stringIndex !== note.stringIndex &&
          Math.abs(prev.startSec - note.startSec) < 0.06 &&
          typeof prev.finger === 'string' &&
          FINGER_NUM[prev.finger] !== undefined
        ) {
          num = Math.min(4, FINGER_NUM[prev.finger] + 1);
        }
        finger = String(num) as FingerNumber;
      }
    }
    note.finger = finger;
    void capo;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Phrase classification & contour sparkline                           */
/* ------------------------------------------------------------------ */

export const CONTOUR_META: Record<PhraseContour, { label: string; symbol: string }> = {
  'bluesy-descent': { label: 'Bluesy descent', symbol: '↘' },
  'bend-half': { label: 'Half-step bend', symbol: '⤴' },
  'bend-whole': { label: 'Whole-step bend', symbol: '⤴' },
  'pulsing-bend': { label: 'Pulsing bend', symbol: '∿' },
  'rolling-pulloffs': { label: 'Rolling pull-offs', symbol: '⤵' },
  'hammer-climb': { label: 'Hammer-on climb', symbol: '↗' },
  'box-shift': { label: 'Octave / box shift', symbol: '⤢' },
  'chord-double-stop': { label: 'Chord-melody double-stop', symbol: '◈' },
  'melodic-line': { label: 'Melodic line', symbol: '→' },
};

export function contourPointsFromNotes(notes: StudyNote[], maxPoints = 24): number[] {
  const sorted = [...notes].sort((a, b) => a.startSec - b.startSec || a.midi - b.midi);
  let values = sorted.map((n) => n.baseMidi + (n.bend > 0 ? n.bend : 0));
  if (values.length === 0) return [50, 50];
  if (values.length > maxPoints) {
    const step = values.length / maxPoints;
    const sampled: number[] = [];
    for (let i = 0; i < maxPoints; i++) sampled.push(values[Math.floor(i * step)]);
    values = sampled;
  }
  if (values.length === 1) return [50, 50];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  if (span < 0.01) return values.map(() => 50);
  return values.map((v) => Math.round(((v - min) / span) * 1000) / 10);
}

export interface PhraseClassification {
  contour: PhraseContour;
  label: string;
  symbol: string;
  contourPoints: number[];
}

export function classifyPhrase(notes: StudyNote[]): PhraseClassification {
  const sorted = [...notes].sort((a, b) => a.startSec - b.startSec || a.stringIndex - b.stringIndex);
  const points = contourPointsFromNotes(sorted);
  const hasPulsing = sorted.some((n) => n.bend > 0 && n.vibrato);
  const hasWhole = sorted.some((n) => n.bend === 2);
  const hasHalf = sorted.some((n) => n.bend === 1);
  const pullCount = sorted.filter((n) => n.legato === 'p').length;
  const hammerCount = sorted.filter((n) => n.legato === 'h').length;

  let doubleStop = false;
  for (let i = 1; i < sorted.length; i++) {
    if (
      sorted[i].stringIndex !== sorted[i - 1].stringIndex &&
      Math.abs(sorted[i].startSec - sorted[i - 1].startSec) < 0.06 &&
      Math.abs(sorted[i].midi - sorted[i - 1].midi) >= 2
    ) {
      doubleStop = true;
      break;
    }
  }

  const frets = sorted.map((n) => n.fret);
  const fretSpread = frets.length > 0 ? Math.max(...frets) - Math.min(...frets) : 0;
  const boxShift = fretSpread >= 7;

  const midis = sorted.map((n) => n.baseMidi);
  let up = 0;
  let down = 0;
  for (let i = 1; i < midis.length; i++) {
    if (midis[i] > midis[i - 1]) up += 1;
    else if (midis[i] < midis[i - 1]) down += 1;
  }
  const descending = midis.length >= 2 && midis[midis.length - 1] < midis[0] - 1 && down > up;

  let contour: PhraseContour = 'melodic-line';
  if (hasPulsing) contour = 'pulsing-bend';
  else if (hasWhole) contour = 'bend-whole';
  else if (hasHalf) contour = 'bend-half';
  else if (doubleStop) contour = 'chord-double-stop';
  else if (pullCount > 0 && pullCount >= hammerCount) contour = 'rolling-pulloffs';
  else if (hammerCount > 0) contour = 'hammer-climb';
  else if (boxShift) contour = 'box-shift';
  else if (descending) contour = 'bluesy-descent';

  const meta = CONTOUR_META[contour];
  return { contour, label: meta.label, symbol: meta.symbol, contourPoints: points };
}

/* ------------------------------------------------------------------ */
/* Dynamic micro-coaching                                              */
/* ------------------------------------------------------------------ */

export interface CoachingContext {
  box: BoxInfo;
  chord: string;
  nextChord?: string;
  tuningLabel?: string;
  stringsMidi: number[];
  capo?: number;
}

export function generatePhraseCoaching(
  notes: StudyNote[],
  contour: PhraseContour,
  ctx: CoachingContext,
): string {
  const sorted = [...notes].sort((a, b) => a.startSec - b.startSec || a.stringIndex - b.stringIndex);
  const positive = sorted.map((n) => n.fret).filter((f) => f > 0);
  const anchorFret = positive.length > 0 ? Math.min(...positive) : 0;
  const bendNote = sorted.find((n) => n.bend > 0);
  const highNote = sorted.reduce<StudyNote | null>(
    (best, n) => (!best || n.fret > best.fret ? n : best),
    null,
  );
  const pullNote = sorted.find((n) => n.legato === 'p');
  const hammerNote = sorted.find((n) => n.legato === 'h');
  const lowNote = sorted.reduce<StudyNote | null>(
    (best, n) => (!best || n.fret < best.fret ? n : best),
    null,
  );
  const nextSuffix = ctx.nextChord && ctx.nextChord !== ctx.chord ? ` Next chord: ${ctx.nextChord}.` : '';

  if (contour === 'pulsing-bend' && bendNote) {
    const steps = bendNote.bend === 2 ? 'whole' : 'half';
    const base = bendNote.fret;
    const target = base + bendNote.bend;
    return `Anchor index (1) on fret ${anchorFret}; bend fret ${base} up a ${steps} step to fret ${target} supported by fingers 2+3, then keep the 5.5 Hz vibrato pulsing through the release. (${ctx.box.boxLabel})${nextSuffix}`;
  }
  if ((contour === 'bend-half' || contour === 'bend-whole') && bendNote) {
    const steps = bendNote.bend === 2 ? 'whole' : 'half';
    const target = bendNote.fret + bendNote.bend;
    const release = bendNote.bendRelease ? ' Release back to pitch smoothly.' : '';
    return `Anchor index (1) on fret ${anchorFret}; bend fret ${bendNote.fret} up a ${steps} step to fret ${target} supported by fingers 2+3 and listen for the target pitch.${release} (${ctx.box.boxLabel})${nextSuffix}`;
  }
  if (contour === 'rolling-pulloffs' && pullNote) {
    const prev = sorted[sorted.indexOf(pullNote) - 1];
    const from = prev ? prev.fret : pullNote.fret + 2;
    return `Anchor index (1) on fret ${anchorFret}; roll off finger 3 from fret ${from} to fret ${pullNote.fret} with a light, relaxed pull-off and let the lower note ring. (${ctx.box.boxLabel})${nextSuffix}`;
  }
  if (contour === 'hammer-climb' && hammerNote) {
    const prev = sorted[sorted.indexOf(hammerNote) - 1];
    const from = prev ? prev.fret : Math.max(0, hammerNote.fret - 2);
    return `Anchor index (1) on fret ${anchorFret}; hammer from fret ${from} to fret ${hammerNote.fret} with a crisp finger strike, keeping the picking hand quiet. (${ctx.box.boxLabel})${nextSuffix}`;
  }
  if (contour === 'chord-double-stop') {
    const pair = sorted.slice(0, 2);
    const f1 = pair[0]?.fret ?? anchorFret;
    const f2 = pair[1]?.fret ?? anchorFret;
    return `Anchor index (1) on fret ${anchorFret}; pinch the double-stop at frets ${f1}/${f2} together so both notes bloom evenly, then voice-lead into ${ctx.chord}. (${ctx.box.boxLabel})${nextSuffix}`;
  }
  if (contour === 'box-shift') {
    const topFret = highNote?.fret ?? anchorFret;
    const topRoot = parseChordSymbol(ctx.chord)?.rootPc ?? SHAPE_ROOT_PC[ctx.box.shape];
    const topBox = computeBoxInfo([topFret], topRoot, ctx.stringsMidi, ctx.capo ?? 0, ctx.box.isMinor);
    return `Shift hand up to Box ${topBox.box} (frets ${topBox.minFret}–${topBox.maxFret}) and climb to fret ${topFret} for the climax. Keep the thumb relaxed behind the neck during the shift.${nextSuffix}`;
  }
  if (contour === 'bluesy-descent') {
    const endFret = lowNote?.fret ?? anchorFret;
    return `Anchor index (1) on fret ${anchorFret}; relax the hand through ${ctx.box.boxLabel} and let the bluesy descent resolve down to fret ${endFret} over ${ctx.chord}.${nextSuffix}`;
  }
  return `Anchor index (1) on fret ${anchorFret}; keep the phrase inside ${ctx.box.boxLabel} over ${ctx.chord}, letting each note ring into the beat.${nextSuffix}`;
}

/* ------------------------------------------------------------------ */
/* Phrase organizer                                                    */
/* ------------------------------------------------------------------ */

export interface OrganizeStudyOptions {
  stringsMidi: number[];
  capo: number;
  rootPc: number;
  isMinor: boolean;
  tuningLabel: string;
  chords: ChordSegment[];
  totalDurationSec: number;
  preferFlats?: boolean;
  bpm?: number;
}

function chordAtTime(chords: ChordSegment[], t: number): string | null {
  for (const seg of chords) {
    if (t >= seg.startSec && t < seg.endSec) return seg.chord;
  }
  return chords.length > 0 ? chords[chords.length - 1].chord : null;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Attach chords, phrase grouping, groove boxes, shapes, fingerings and
 * coaching instructions to a flat note list.
 */
export function organizeStudy(
  rawNotes: StudyNote[],
  opts: OrganizeStudyOptions,
): { notes: StudyNote[]; phrases: StudyPhrase[] } {
  const preferFlats = opts.preferFlats ?? shouldUseFlats(opts.rootPc, opts.isMinor);
  const notes = [...rawNotes]
    .filter((n) => Number.isFinite(n.startSec) && Number.isFinite(n.baseMidi))
    .sort((a, b) => a.startSec - b.startSec || a.stringIndex - b.stringIndex)
    .map((n) => ({ ...n }));

  const fallbackChord = `${noteName(opts.rootPc, preferFlats)}${opts.isMinor ? 'm' : ''}`;
  for (const note of notes) {
    if (!note.chord) {
      note.chord = chordAtTime(opts.chords, note.startSec) ?? fallbackChord;
    }
  }

  // Phrase grouping: split on a musical pause (>0.3s after the phrase's
  // furthest held note) or long run (12 notes).
  const groups: StudyNote[][] = [];
  let current: StudyNote[] = [];
  let currentEnd = 0;
  for (const note of notes) {
    if (current.length > 0) {
      const gap = note.startSec - currentEnd;
      if (gap > 0.3 || current.length >= 12) {
        groups.push(current);
        current = [];
        currentEnd = note.endSec;
      } else {
        currentEnd = Math.max(currentEnd, note.endSec);
      }
    } else {
      currentEnd = note.endSec;
    }
    current.push(note);
  }
  if (current.length > 0) groups.push(current);

  const majorityChord = (group: StudyNote[]): string => {
    const counts = new Map<string, { count: number; first: number }>();
    group.forEach((n, idx) => {
      const ch = n.chord ?? fallbackChord;
      const entry = counts.get(ch);
      if (entry) entry.count += 1;
      else counts.set(ch, { count: 1, first: idx });
    });
    let best = group[0]?.chord ?? fallbackChord;
    let bestCount = -1;
    let bestFirst = Number.POSITIVE_INFINITY;
    for (const [ch, entry] of counts) {
      if (entry.count > bestCount || (entry.count === bestCount && entry.first < bestFirst)) {
        best = ch;
        bestCount = entry.count;
        bestFirst = entry.first;
      }
    }
    return best;
  };

  const bpm = opts.bpm && opts.bpm > 0 ? opts.bpm : 100;
  const phrases: StudyPhrase[] = [];
  let noteCursor = 0;
  for (let g = 0; g < groups.length; g++) {
    const group = groups[g];
    const frets = group.map((n) => n.fret);
    const box = computeBoxInfo(frets, opts.rootPc, opts.stringsMidi, opts.capo, opts.isMinor);
    const medianFret = median(frets.filter((f) => f > 0));
    const chord = majorityChord(group);
    const parsedChord = parseChordSymbol(chord);
    const chordRootPc = parsedChord?.rootPc ?? opts.rootPc;
    const shapeInfo = shapeForSoundingChord(chordRootPc, opts.stringsMidi, opts.capo, medianFret);
    const classification = classifyPhrase(group);
    const nextGroup = groups[g + 1];
    const nextGroupChord = nextGroup ? majorityChord(nextGroup) : undefined;
    const nextChord = nextGroupChord && nextGroupChord !== chord ? nextGroupChord : undefined;
    const startSec = Math.min(...group.map((n) => n.startSec));
    const endSec = Math.max(...group.map((n) => n.endSec));
    const coaching = generatePhraseCoaching(group, classification.contour, {
      box,
      chord,
      nextChord,
      tuningLabel: opts.tuningLabel,
      stringsMidi: opts.stringsMidi,
      capo: opts.capo,
    });
    const phraseIndex = g;
    group.forEach((n, idx) => {
      n.phraseIndex = phraseIndex;
      n.box = box.box;
      n.boxLabel = box.boxLabel;
      n.shape = shapeInfo.shape;
      noteCursor = idx; // keep cursor used for stable ordering
    });
    void noteCursor;
    const bar = Math.floor((startSec * bpm) / 240) + 1;
    phrases.push({
      index: phraseIndex,
      startSec,
      endSec,
      bar,
      label: classification.label,
      contour: classification.contour,
      contourPoints: classification.contourPoints,
      coaching,
      box: box.box,
      boxLabel: box.boxLabel,
      chord,
      shape: shapeInfo.shape,
    });
  }

  const fingered = assignFingerings(notes, opts.stringsMidi, opts.capo);
  return { notes: fingered, phrases };
}

/* ------------------------------------------------------------------ */
/* YouTube URL parsing                                                 */
/* ------------------------------------------------------------------ */

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * Extract an 11-char YouTube video ID from standard watch URLs, youtu.be
 * short links, Shorts, embeds, live links or a raw ID. Returns null when
 * the input is not a valid YouTube reference.
 */
export function parseYouTubeVideoId(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  if (YT_ID.test(raw)) return raw;
  let url: URL;
  try {
    url = new URL(raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  const allowedHosts = new Set([
    'youtube.com',
    'music.youtube.com',
    'youtu.be',
    'youtube-nocookie.com',
  ]);
  if (!allowedHosts.has(host)) return null;

  let candidate: string | null = null;
  if (host === 'youtu.be') {
    candidate = url.pathname.split('/').filter(Boolean)[0] ?? null;
  } else if (url.pathname === '/watch' || url.pathname === '/watch/') {
    candidate = url.searchParams.get('v');
  } else {
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v') {
      candidate = parts[1] ?? null;
    }
  }
  if (!candidate) return null;
  return YT_ID.test(candidate) ? candidate : null;
}

/* ------------------------------------------------------------------ */
/* `.fretstudy.json` pack serialization                                */
/* ------------------------------------------------------------------ */

export function serializeStudyPack(doc: StudyDocument): string {
  const pack: StudyPack = {
    format: STUDY_PACK_FORMAT,
    version: STUDY_PACK_VERSION,
    exportedAt: new Date().toISOString(),
    document: doc,
  };
  return JSON.stringify(pack, null, 2);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function validateNote(value: unknown, stringCount: number): value is StudyNote {
  if (typeof value !== 'object' || value === null) return false;
  const n = value as Record<string, unknown>;
  return (
    typeof n.id === 'string' &&
    isFiniteNumber(n.startSec) &&
    isFiniteNumber(n.endSec) &&
    n.endSec >= n.startSec &&
    isFiniteNumber(n.midi) &&
    isFiniteNumber(n.baseMidi) &&
    Number.isInteger(n.stringIndex) &&
    (n.stringIndex as number) >= 0 &&
    (n.stringIndex as number) < stringCount &&
    Number.isInteger(n.fret) &&
    (n.fret as number) >= 0 &&
    (n.fret as number) <= 24 &&
    (n.bend === 0 || n.bend === 1 || n.bend === 2)
  );
}

function validatePhrase(value: unknown): value is StudyPhrase {
  if (typeof value !== 'object' || value === null) return false;
  const p = value as Record<string, unknown>;
  return (
    typeof p.index === 'number' &&
    isFiniteNumber(p.startSec) &&
    isFiniteNumber(p.endSec) &&
    typeof p.label === 'string' &&
    typeof p.coaching === 'string' &&
    Array.isArray(p.contourPoints) &&
    p.contourPoints.every((v) => isFiniteNumber(v))
  );
}

function validateCallout(value: unknown): value is StudyCallout {
  if (typeof value !== 'object' || value === null) return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.id === 'string' &&
    isFiniteNumber(c.startSec) &&
    isFiniteNumber(c.endSec) &&
    isFiniteNumber(c.xPct) &&
    isFiniteNumber(c.yPct) &&
    typeof c.text === 'string'
  );
}

/** Parse and schema-validate a `.fretstudy.json` string or object. */
export function parseStudyPack(input: string | unknown): StudyDocument | null {
  let value: unknown = input;
  if (typeof input === 'string') {
    try {
      value = JSON.parse(input);
    } catch {
      return null;
    }
  }
  if (typeof value !== 'object' || value === null) return null;
  const pack = value as Record<string, unknown>;
  const docRaw = (pack.format === STUDY_PACK_FORMAT ? pack.document : value) as Record<string, unknown> | undefined;
  if (!docRaw || typeof docRaw !== 'object') return null;
  if (pack.format === STUDY_PACK_FORMAT && pack.version !== STUDY_PACK_VERSION) return null;
  if (typeof pack.format === 'string' && pack.format !== STUDY_PACK_FORMAT) return null;

  const stringsMidi = docRaw.stringsMidi;
  if (
    !Array.isArray(stringsMidi) ||
    stringsMidi.length < 4 ||
    stringsMidi.length > 8 ||
    !stringsMidi.every((m) => Number.isInteger(m) && (m as number) >= 0 && (m as number) <= 127)
  ) {
    return null;
  }
  if (typeof docRaw.id !== 'string' || typeof docRaw.title !== 'string') return null;
  if (!isFiniteNumber(docRaw.durationSec) || docRaw.durationSec <= 0) return null;
  if (!isFiniteNumber(docRaw.bpm)) return null;
  if (!isFiniteNumber(docRaw.keyRootPc)) return null;
  if (!Array.isArray(docRaw.notes) || !docRaw.notes.every((n) => validateNote(n, stringsMidi.length))) {
    return null;
  }
  if (!Array.isArray(docRaw.phrases) || !docRaw.phrases.every(validatePhrase)) return null;
  const callouts = Array.isArray(docRaw.callouts) ? docRaw.callouts : [];
  if (!callouts.every(validateCallout)) return null;
  const chords = Array.isArray(docRaw.chords) ? docRaw.chords : [];
  const safeChords: ChordSegment[] = chords.filter((c): c is ChordSegment => {
    if (typeof c !== 'object' || c === null) return false;
    const seg = c as Record<string, unknown>;
    return (
      typeof seg.chord === 'string' &&
      isFiniteNumber(seg.startSec) &&
      isFiniteNumber(seg.endSec) &&
      isFiniteNumber(seg.confidence)
    );
  });

  const result: StudyDocument = {
    id: docRaw.id,
    title: docRaw.title,
    sourceKind:
      docRaw.sourceKind === 'etude' || docRaw.sourceKind === 'capture' || docRaw.sourceKind === 'youtube'
        ? docRaw.sourceKind
        : 'decoded',
    durationSec: docRaw.durationSec,
    bpm: docRaw.bpm,
    tuningId: typeof docRaw.tuningId === 'string' ? docRaw.tuningId : 'standard',
    tuningLabel: typeof docRaw.tuningLabel === 'string' ? docRaw.tuningLabel : 'Standard',
    stringsMidi: stringsMidi as number[],
    capo: isFiniteNumber(docRaw.capo) ? docRaw.capo : 0,
    keyRootPc: docRaw.keyRootPc,
    keyIsMinor: docRaw.keyIsMinor === true,
    keyName: typeof docRaw.keyName === 'string' ? docRaw.keyName : noteName(docRaw.keyRootPc),
    chords: safeChords,
    notes: docRaw.notes as StudyNote[],
    phrases: docRaw.phrases as StudyPhrase[],
    callouts: callouts as StudyCallout[],
  };
  if (typeof docRaw.subtitle === 'string') result.subtitle = docRaw.subtitle;
  if (typeof docRaw.scaleId === 'string') result.scaleId = docRaw.scaleId;
  if (typeof docRaw.videoUrl === 'string') result.videoUrl = docRaw.videoUrl;
  return result;
}

/** Convenience: find the phrase active at time `t` (falls back to nearest). */
export function findPhraseAt(phrases: StudyPhrase[], t: number): StudyPhrase | null {
  if (phrases.length === 0) return null;
  for (const p of phrases) {
    if (t >= p.startSec && t <= p.endSec) return p;
  }
  let best = phrases[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const p of phrases) {
    const dist = t < p.startSec ? p.startSec - t : t - p.endSec;
    if (dist < bestDist) {
      best = p;
      bestDist = dist;
    }
  }
  return best;
}

export function normalizeBend(value: unknown): BendSemitones {
  return value === 1 || value === 2 ? value : 0;
}

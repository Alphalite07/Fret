/**
 * Shared data model for Solo Cinema, decoded TAB, study etudes and
 * `.fretstudy.json` study packs. Pure types — safe to import from Node tests.
 */
import type { ChordSegment } from './trackAnalyzer';

export type FingerNumber = '0' | '1' | '2' | '3' | '4' | 'T' | '×';

/** Bend amount in semitones: 0 = none, 1 = half-step (b½), 2 = whole-step (b1). */
export type BendSemitones = 0 | 1 | 2;

export interface StudyNote {
  id: string;
  startSec: number;
  endSec: number;
  /** Sounding target pitch in MIDI (after any bend). */
  midi: number;
  /** Fretted pitch in MIDI before the bend. */
  baseMidi: number;
  /** Index into `stringsMidi` (0 = lowest string). */
  stringIndex: number;
  fret: number;
  bend: BendSemitones;
  bendRelease?: boolean;
  vibrato?: boolean;
  /** This note arrived from the previous note by hammer-on ('h') or pull-off ('p'). */
  legato?: 'h' | 'p';
  /** Slide into ('/') or out ('\\') of this note. */
  slide?: '/' | '\\';
  muted?: boolean;
  finger?: FingerNumber;
  chord?: string;
  shape?: string;
  box?: number;
  boxLabel?: string;
  phraseIndex?: number;
  confidence?: number;
}

export type PhraseContour =
  | 'bluesy-descent'
  | 'bend-half'
  | 'bend-whole'
  | 'pulsing-bend'
  | 'rolling-pulloffs'
  | 'hammer-climb'
  | 'box-shift'
  | 'chord-double-stop'
  | 'melodic-line';

export interface StudyPhrase {
  index: number;
  startSec: number;
  endSec: number;
  bar: number;
  label: string;
  contour: PhraseContour;
  /** Normalized 0..100 contour points for the SVG sparkline. */
  contourPoints: number[];
  coaching: string;
  box: number;
  boxLabel: string;
  chord: string;
  shape: string;
}

export interface StudyCallout {
  id: string;
  startSec: number;
  endSec: number;
  /** Position on the video frame, in percent (0..100). */
  xPct: number;
  yPct: number;
  text: string;
}

export type StudySourceKind = 'decoded' | 'etude' | 'capture' | 'youtube';

export interface StudyDocument {
  id: string;
  title: string;
  subtitle?: string;
  sourceKind: StudySourceKind;
  durationSec: number;
  bpm: number;
  tuningId: string;
  tuningLabel: string;
  stringsMidi: number[];
  capo: number;
  keyRootPc: number;
  keyIsMinor: boolean;
  keyName: string;
  scaleId?: string;
  chords: ChordSegment[];
  notes: StudyNote[];
  phrases: StudyPhrase[];
  callouts: StudyCallout[];
  videoUrl?: string;
}

export interface StudyPack {
  format: 'fretstudy';
  version: 1;
  exportedAt?: string;
  document: StudyDocument;
}

export const STUDY_PACK_FORMAT = 'fretstudy';
export const STUDY_PACK_VERSION = 1;

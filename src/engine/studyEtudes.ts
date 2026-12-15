/**
 * Three original, royalty-free masterclass study etudes for Solo Cinema.
 * Each builds a full StudyDocument (TAB notes, phrases, coaching, chords,
 * callouts) compatible with the Karplus-Strong engine and `.fretstudy.json`.
 */
import { organizeStudy } from './coaching';
import type { ChordSegment } from './trackAnalyzer';
import type {
  BendSemitones,
  FingerNumber,
  StudyCallout,
  StudyDocument,
  StudyNote,
} from './studyTypes';

interface NoteSpec {
  t: number;
  d: number;
  s: number;
  f: number;
  bend?: BendSemitones;
  bendRelease?: boolean;
  vibrato?: boolean;
  legato?: 'h' | 'p';
  slide?: '/' | '\\';
  muted?: boolean;
  finger?: FingerNumber;
}

interface CalloutSpec {
  startSec: number;
  endSec: number;
  xPct: number;
  yPct: number;
  text: string;
}

interface EtudeInput {
  id: string;
  title: string;
  subtitle: string;
  bpm: number;
  durationSec: number;
  tuningId: string;
  tuningLabel: string;
  stringsMidi: number[];
  capo: number;
  keyRootPc: number;
  keyIsMinor: boolean;
  keyName: string;
  scaleId: string;
  chordTimeline: [string, number, number][];
  notes: NoteSpec[];
  callouts: CalloutSpec[];
}

function buildEtude(input: EtudeInput): StudyDocument {
  const chords: ChordSegment[] = input.chordTimeline.map(([chord, startSec, endSec]) => ({
    chord,
    startSec,
    endSec,
    confidence: 96,
  }));
  const rawNotes: StudyNote[] = input.notes
    .map((spec, idx) => {
      const bend = spec.bend ?? 0;
      const baseMidi = input.stringsMidi[spec.s] + input.capo + spec.f;
      return {
        id: `${input.id}-n${idx}`,
        startSec: spec.t,
        endSec: Math.min(input.durationSec, spec.t + spec.d),
        midi: baseMidi + bend,
        baseMidi,
        stringIndex: spec.s,
        fret: spec.f,
        bend,
        bendRelease: spec.bendRelease || undefined,
        vibrato: spec.vibrato || undefined,
        legato: spec.legato,
        slide: spec.slide,
        muted: spec.muted || undefined,
        finger: spec.finger,
        confidence: 1,
      };
    })
    .sort((a, b) => a.startSec - b.startSec || a.stringIndex - b.stringIndex);

  const { notes, phrases } = organizeStudy(rawNotes, {
    stringsMidi: input.stringsMidi,
    capo: input.capo,
    rootPc: input.keyRootPc,
    isMinor: input.keyIsMinor,
    tuningLabel: input.tuningLabel,
    chords,
    totalDurationSec: input.durationSec,
    bpm: input.bpm,
  });

  const callouts: StudyCallout[] = input.callouts.map((c, idx) => ({
    id: `${input.id}-callout-${idx}`,
    ...c,
  }));

  return {
    id: input.id,
    title: input.title,
    subtitle: input.subtitle,
    sourceKind: 'etude',
    durationSec: input.durationSec,
    bpm: input.bpm,
    tuningId: input.tuningId,
    tuningLabel: input.tuningLabel,
    stringsMidi: input.stringsMidi,
    capo: input.capo,
    keyRootPc: input.keyRootPc,
    keyIsMinor: input.keyIsMinor,
    keyName: input.keyName,
    scaleId: input.scaleId,
    chords,
    notes,
    phrases,
    callouts,
  };
}

/* ------------------------------------------------------------------ */
/* 1. Velvet Wing — E♭ Tuning Chord-Melody                             */
/* ------------------------------------------------------------------ */

const EB_STANDARD = [39, 44, 49, 54, 58, 63];

const VELVET_WING: EtudeInput = {
  id: 'etude-velvet-wing',
  title: 'Velvet Wing',
  subtitle: 'E♭ Tuning Chord-Melody · Thumb-Over C / G / Em / D Grips',
  bpm: 72,
  durationSec: 13.8,
  tuningId: 'eb-standard',
  tuningLabel: 'E♭',
  stringsMidi: EB_STANDARD,
  capo: 0,
  keyRootPc: 0,
  keyIsMinor: false,
  keyName: 'C major',
  scaleId: 'major',
  chordTimeline: [
    ['C', 0, 3.4],
    ['G', 3.4, 6.8],
    ['Em', 6.8, 10.2],
    ['D', 10.2, 13.8],
  ],
  notes: [
    // Bar 1 — C (A-shape at fret 4 in E♭ tuning sounds C)
    { t: 0.0, d: 1.5, s: 0, f: 4, finger: 'T' },
    { t: 0.02, d: 0.85, s: 1, f: 4 },
    { t: 0.9, d: 0.45, s: 3, f: 6 },
    { t: 1.4, d: 0.45, s: 4, f: 6 },
    { t: 1.9, d: 0.65, s: 5, f: 4 },
    { t: 2.6, d: 0.3, s: 4, f: 6 },
    // Bar 2 — G (E-shape at fret 4)
    { t: 3.4, d: 1.5, s: 0, f: 4, finger: 'T' },
    { t: 3.7, d: 0.4, s: 4, f: 4 },
    { t: 4.25, d: 0.4, s: 5, f: 4 },
    { t: 4.8, d: 0.4, s: 5, f: 8 },
    { t: 5.45, d: 0.45, s: 4, f: 9 },
    { t: 6.05, d: 0.3, s: 3, f: 5 },
    // Bar 3 — Em (E-shape at fret 1, thumb-over root)
    { t: 6.8, d: 1.5, s: 0, f: 1, finger: 'T' },
    { t: 7.05, d: 0.45, s: 2, f: 4 },
    { t: 7.6, d: 0.45, s: 3, f: 5 },
    { t: 8.2, d: 0.45, s: 4, f: 6 },
    { t: 8.8, d: 0.55, s: 5, f: 4 },
    { t: 9.5, d: 0.35, s: 5, f: 8 },
    // Bar 4 — D (A-shape at fret 6), sliding octave
    { t: 10.2, d: 1.4, s: 0, f: 6, finger: 'T' },
    { t: 10.45, d: 0.4, s: 1, f: 6 },
    { t: 11.0, d: 0.35, s: 2, f: 8 },
    { t: 11.4, d: 0.16, s: 3, f: 6, slide: '/' },
    { t: 11.6, d: 0.4, s: 3, f: 8 },
    { t: 12.05, d: 0.45, s: 4, f: 8 },
    { t: 12.6, d: 0.65, s: 5, f: 6 },
    { t: 13.35, d: 0.35, s: 4, f: 8, vibrato: true },
  ],
  callouts: [
    { startSec: 0, endSec: 2.6, xPct: 22, yPct: 72, text: 'Thumb wraps over to the low E♭ string for the C bass' },
    { startSec: 1.8, endSec: 3.3, xPct: 74, yPct: 26, text: 'Let the top G ring like a bell' },
    { startSec: 3.6, endSec: 5.4, xPct: 48, yPct: 62, text: 'E-shape at fret 4 in E♭ sounds G major' },
    { startSec: 10.9, endSec: 12.6, xPct: 58, yPct: 48, text: 'Slide the octave shape up to fret 8' },
  ],
};

/* ------------------------------------------------------------------ */
/* 2. Numb Sky — B Minor Pentatonic Expressive Bends                   */
/* ------------------------------------------------------------------ */

const STANDARD = [40, 45, 50, 55, 59, 64];

const NUMB_SKY: EtudeInput = {
  id: 'etude-numb-sky',
  title: 'Numb Sky',
  subtitle: 'B Minor Pentatonic · Box 1 (7–10) → Box 1 (19–22) Climax',
  bpm: 92,
  durationSec: 17.6,
  tuningId: 'standard',
  tuningLabel: 'Standard',
  stringsMidi: STANDARD,
  capo: 0,
  keyRootPc: 11,
  keyIsMinor: true,
  keyName: 'B minor',
  scaleId: 'minor-pentatonic',
  chordTimeline: [
    ['Bm', 0, 6.0],
    ['G', 6.0, 9.0],
    ['Em', 9.0, 12.1],
    ['Bm', 12.1, 17.6],
  ],
  notes: [
    // Phrase 1 — bluesy descent in Box 1 (7–10)
    { t: 0.0, d: 0.34, s: 5, f: 10 },
    { t: 0.4, d: 0.3, s: 4, f: 10 },
    { t: 0.75, d: 0.3, s: 4, f: 7 },
    { t: 1.1, d: 0.48, s: 3, f: 9 },
    { t: 1.65, d: 0.34, s: 3, f: 7 },
    { t: 2.05, d: 0.55, s: 2, f: 9 },
    // Phrase 2 — hammer-on climb
    { t: 2.95, d: 0.26, s: 3, f: 7 },
    { t: 3.28, d: 0.26, s: 4, f: 7 },
    { t: 3.61, d: 0.28, s: 4, f: 10, legato: 'h' },
    { t: 3.96, d: 0.26, s: 5, f: 7 },
    { t: 4.29, d: 0.28, s: 5, f: 10, legato: 'h' },
    { t: 4.65, d: 0.3, s: 4, f: 10 },
    { t: 5.0, d: 0.34, s: 4, f: 7 },
    { t: 5.4, d: 0.25, s: 3, f: 9 },
    // Phrase 3 — whole-step bend (A → B on fret 17), then release descent
    { t: 6.0, d: 1.05, s: 5, f: 17, bend: 2 },
    { t: 7.2, d: 0.34, s: 4, f: 10 },
    { t: 7.6, d: 0.34, s: 4, f: 7 },
    { t: 8.0, d: 0.34, s: 3, f: 9 },
    { t: 8.4, d: 0.3, s: 3, f: 7 },
    // Phrase 4 — rolling pull-offs
    { t: 9.1, d: 0.28, s: 5, f: 10 },
    { t: 9.42, d: 0.28, s: 5, f: 7, legato: 'p' },
    { t: 9.76, d: 0.28, s: 4, f: 10 },
    { t: 10.08, d: 0.28, s: 4, f: 7, legato: 'p' },
    { t: 10.42, d: 0.28, s: 3, f: 9 },
    { t: 10.75, d: 0.32, s: 3, f: 7, legato: 'p' },
    { t: 11.12, d: 0.66, s: 2, f: 9 },
    // Phrase 5 — octave / box shift up to Box 1 (19–22)
    { t: 12.2, d: 0.24, s: 5, f: 10 },
    { t: 12.5, d: 0.28, s: 5, f: 19 },
    { t: 12.85, d: 0.3, s: 5, f: 22 },
    { t: 13.3, d: 0.34, s: 4, f: 19 },
    // Phrase 6 — pulsing half-step bend 21b22~ and resolution
    { t: 14.55, d: 1.3, s: 5, f: 21, bend: 1, vibrato: true },
    { t: 15.95, d: 0.36, s: 5, f: 22 },
    { t: 16.4, d: 0.8, s: 5, f: 19, vibrato: true },
  ],
  callouts: [
    { startSec: 0, endSec: 2.6, xPct: 24, yPct: 60, text: 'Stay in Box 1 (frets 7–10) — let it fall' },
    { startSec: 4.2, endSec: 5.7, xPct: 64, yPct: 35, text: 'Hammer-on into D with a loose wrist' },
    { startSec: 5.95, endSec: 7.1, xPct: 50, yPct: 42, text: 'Full whole-step bend: A → B on fret 17' },
    { startSec: 12.4, endSec: 13.7, xPct: 58, yPct: 24, text: 'Shift to Box 1 (19–22) for the climax' },
    { startSec: 14.5, endSec: 16.0, xPct: 42, yPct: 52, text: 'Bend C# → D on 21b22 and add vibrato' },
    { startSec: 15.95, endSec: 17.3, xPct: 68, yPct: 58, text: 'Release into D at fret 22' },
  ],
};

/* ------------------------------------------------------------------ */
/* 3. Midnight Pocket — Neo-Soul Double-Stops & 9th Voicings            */
/* ------------------------------------------------------------------ */

const MIDNIGHT_POCKET: EtudeInput = {
  id: 'etude-midnight-pocket',
  title: 'Midnight Pocket',
  subtitle: 'Neo-Soul Double-Stops · 9th Voicings & Voice-Led Slides',
  bpm: 84,
  durationSec: 15.2,
  tuningId: 'standard',
  tuningLabel: 'Standard',
  stringsMidi: STANDARD,
  capo: 0,
  keyRootPc: 2,
  keyIsMinor: true,
  keyName: 'D Dorian',
  scaleId: 'dorian',
  chordTimeline: [
    ['Dm9', 0, 3.6],
    ['G9', 3.6, 7.2],
    ['Dm9', 7.2, 10.8],
    ['A9', 10.8, 15.2],
  ],
  notes: [
    // Phrase 1 — Dm9 chord-melody double-stops
    { t: 0.0, d: 0.4, s: 4, f: 5 },
    { t: 0.0, d: 0.4, s: 3, f: 5 },
    { t: 0.55, d: 0.4, s: 4, f: 6 },
    { t: 0.55, d: 0.4, s: 3, f: 7 },
    { t: 1.1, d: 0.45, s: 5, f: 5 },
    { t: 1.7, d: 0.45, s: 4, f: 10 },
    { t: 2.25, d: 0.45, s: 5, f: 8 },
    { t: 2.8, d: 0.6, s: 5, f: 10 },
    // Phrase 2 — G9 with slide into a double-stop
    { t: 4.0, d: 0.16, s: 4, f: 5, slide: '/' },
    { t: 4.18, d: 0.3, s: 4, f: 7 },
    { t: 4.55, d: 0.35, s: 4, f: 7 },
    { t: 4.55, d: 0.35, s: 3, f: 7 },
    { t: 5.05, d: 0.38, s: 5, f: 7 },
    { t: 5.5, d: 0.42, s: 5, f: 5 },
    { t: 6.0, d: 0.42, s: 4, f: 8 },
    { t: 6.55, d: 0.42, s: 3, f: 10 },
    // Phrase 3 — voice-led 3rds over Dm9
    { t: 7.5, d: 0.42, s: 3, f: 7 },
    { t: 7.5, d: 0.42, s: 2, f: 7 },
    { t: 8.05, d: 0.45, s: 4, f: 8 },
    { t: 8.05, d: 0.45, s: 3, f: 10 },
    { t: 8.6, d: 0.42, s: 5, f: 8 },
    { t: 9.15, d: 0.48, s: 5, f: 10 },
    { t: 9.75, d: 0.42, s: 4, f: 10 },
    { t: 10.2, d: 0.34, s: 4, f: 7 },
    // Phrase 4 — A9 tension resolving into D
    { t: 11.2, d: 0.42, s: 4, f: 5 },
    { t: 11.2, d: 0.42, s: 3, f: 5 },
    { t: 11.75, d: 0.38, s: 5, f: 5 },
    { t: 12.25, d: 0.34, s: 5, f: 8 },
    { t: 12.7, d: 0.34, s: 5, f: 10 },
    { t: 13.15, d: 0.44, s: 4, f: 10 },
    { t: 13.7, d: 0.44, s: 4, f: 7 },
    { t: 14.2, d: 0.82, s: 3, f: 7, vibrato: true },
  ],
  callouts: [
    { startSec: 0, endSec: 1.5, xPct: 30, yPct: 46, text: 'Pinch the C–E double-stop cleanly' },
    { startSec: 3.9, endSec: 5.4, xPct: 56, yPct: 40, text: 'Slide smoothly into fret 7' },
    { startSec: 7.4, endSec: 9.0, xPct: 40, yPct: 55, text: 'Voice-lead the 3rds down to D–A' },
    { startSec: 11.1, endSec: 13.0, xPct: 66, yPct: 32, text: 'A9 tension — let C resolve to D' },
  ],
};

export const STUDY_ETUDES: StudyDocument[] = [
  buildEtude(VELVET_WING),
  buildEtude(NUMB_SKY),
  buildEtude(MIDNIGHT_POCKET),
];

export function getStudyEtude(id: string): StudyDocument | null {
  const found = STUDY_ETUDES.find((e) => e.id === id);
  if (!found) return null;
  // Return a deep clone so callers can edit coaching/notes freely.
  return JSON.parse(JSON.stringify(found)) as StudyDocument;
}

/**
 * Flagship Solo Cinema study: Pink Floyd — "Comfortably Numb" (Solo Study).
 * ~28-second B Minor Pentatonic Solo Study at 127 BPM over Bm -> A -> G -> Em.
 * Builds a full StudyDocument compatible with Singing Electric Lead, backing
 * chord + bass + groove, and `.fretstudy.json`.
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

const STANDARD = [40, 45, 50, 55, 59, 64];

// At 127 BPM, 1 beat = 0.4724s, 1 bar (4/4) = 1.8898s, 8 bars = ~15.12s (or half-time 3.78s/bar -> 8 bars = 30.2s)
// Using rock half-time ballad feel (3.5s per bar across 8 bars = 28.0s total)
const COMFORTABLY_NUMB: EtudeInput = {
  id: 'etude-comfortably-numb',
  title: 'Comfortably Numb',
  subtitle: 'Pink Floyd · Solo Study · B Minor Pentatonic · 127 BPM',
  bpm: 127,
  durationSec: 28.0,
  tuningId: 'standard',
  tuningLabel: 'Standard',
  stringsMidi: STANDARD,
  capo: 0,
  keyRootPc: 11,
  keyIsMinor: true,
  keyName: 'B minor',
  scaleId: 'minor-pentatonic',
  chordTimeline: [
    ['Bm', 0, 3.5],
    ['A', 3.5, 7.0],
    ['G', 7.0, 10.5],
    ['Em', 10.5, 14.0],
    ['Bm', 14.0, 17.5],
    ['A', 17.5, 21.0],
    ['G', 21.0, 24.5],
    ['Em', 24.5, 28.0],
  ],
  notes: [
    // Bars 1–2 (BOX 1 · 7–10) — "Expressive opening bends" (G 9b11~, 9p7, D 9~, B 10b12~, 10, 7)
    { t: 0.0, d: 1.55, s: 3, f: 9, bend: 2, vibrato: true, finger: '3' },
    { t: 1.75, d: 0.45, s: 3, f: 9, finger: '3' },
    { t: 2.24, d: 0.48, s: 3, f: 7, legato: 'p', finger: '1' },
    { t: 2.78, d: 0.95, s: 2, f: 9, vibrato: true, finger: '3' },
    { t: 3.95, d: 1.45, s: 4, f: 10, bend: 2, vibrato: true, finger: '3' },
    { t: 5.55, d: 0.55, s: 4, f: 10, finger: '3' },
    { t: 6.18, d: 0.72, s: 4, f: 7, vibrato: true, finger: '1' },

    // Bars 3–4 (BOX 1 · 7–10) — "Bluesy descent & rolling pull-offs" (A-string 8 (F) blue note, D 9p7, A 9-8-7, E 10p7)
    { t: 7.4, d: 0.42, s: 2, f: 9, finger: '3' },
    { t: 7.86, d: 0.42, s: 2, f: 7, legato: 'p', finger: '1' },
    { t: 8.32, d: 0.44, s: 1, f: 9, finger: '3' },
    { t: 8.8, d: 0.48, s: 1, f: 8, finger: '2' },
    { t: 9.32, d: 0.44, s: 1, f: 7, finger: '1' },
    { t: 9.8, d: 0.44, s: 0, f: 10, finger: '4' },
    { t: 10.28, d: 0.85, s: 0, f: 7, legato: 'p', finger: '1' },
    { t: 11.45, d: 0.42, s: 3, f: 9, finger: '3' },
    { t: 11.9, d: 0.42, s: 3, f: 7, legato: 'p', finger: '1' },
    { t: 12.36, d: 0.42, s: 2, f: 9, finger: '3' },
    { t: 12.82, d: 0.78, s: 2, f: 7, legato: 'p', vibrato: true, finger: '1' },

    // Bars 5–6 (BOX 1 · 19–22) — "Half-step bend" soaring climb into high Box 1
    { t: 14.35, d: 0.48, s: 4, f: 19, finger: '1' },
    { t: 14.9, d: 0.48, s: 5, f: 19, finger: '1' },
    { t: 15.48, d: 1.7, s: 5, f: 21, bend: 1, finger: '3' },
    { t: 17.3, d: 0.65, s: 5, f: 19, finger: '1' },

    // Bars 7–8 (BOX 1 · 19–22) — "Pulsing bend" climax (21b22~ sustained + singing descent to 19 B root)
    { t: 18.4, d: 2.85, s: 5, f: 21, bend: 1, vibrato: true, finger: '3' },
    { t: 21.45, d: 0.52, s: 5, f: 22, finger: '4' },
    { t: 22.05, d: 0.65, s: 5, f: 19, finger: '1' },
    { t: 22.78, d: 0.52, s: 4, f: 22, finger: '4' },
    { t: 23.38, d: 0.55, s: 4, f: 19, finger: '1' },
    { t: 24.05, d: 1.35, s: 3, f: 21, bend: 2, finger: '3' },
    { t: 25.55, d: 2.15, s: 4, f: 19, vibrato: true, finger: '1' },
  ],
  callouts: [
    { startSec: 0, endSec: 3.4, xPct: 24, yPct: 58, text: 'Box 1 (7–10): wide singing whole-step bend 9b11~ on G' },
    { startSec: 7.4, endSec: 13.4, xPct: 38, yPct: 48, text: 'Bluesy descent: lean on A-string 8 (F) blue note into rolling pull-offs' },
    { startSec: 14.3, endSec: 17.8, xPct: 62, yPct: 30, text: 'Soaring climb to Box 1 (19–22): half-step bend 21b22 (C# → D)' },
    { startSec: 18.4, endSec: 27.5, xPct: 52, yPct: 50, text: 'Climax pulsing bend 21b22~ with 5.5 Hz vibrato, resolving to 19 (B)' },
  ],
};

export const STUDY_ETUDES: StudyDocument[] = [buildEtude(COMFORTABLY_NUMB)];

export function getStudyEtude(id: string): StudyDocument | null {
  const found = STUDY_ETUDES.find((e) => e.id === id);
  if (!found) return null;
  return JSON.parse(JSON.stringify(found)) as StudyDocument;
}

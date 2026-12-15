/**
 * Flagship Solo Cinema study: Pink Floyd — "Comfortably Numb" (Solo Study).
 * Builds a complete StudyDocument (TAB notes, phrases, coaching, chords,
 * callouts) compatible with Karplus-Strong lead + chord backing and `.fretstudy.json`.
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

const COMFORTABLY_NUMB: EtudeInput = {
  id: 'etude-comfortably-numb',
  title: 'Comfortably Numb',
  subtitle: 'Pink Floyd · Solo Study · B Minor Pentatonic · 127 BPM',
  bpm: 127,
  durationSec: 16.4,
  tuningId: 'standard',
  tuningLabel: 'Standard',
  stringsMidi: STANDARD,
  capo: 0,
  keyRootPc: 11,
  keyIsMinor: true,
  keyName: 'B minor',
  scaleId: 'minor-pentatonic',
  chordTimeline: [
    ['Bm', 0, 3.8],
    ['A', 3.8, 7.6],
    ['G', 7.6, 11.4],
    ['Em', 11.4, 16.4],
  ],
  notes: [
    // Phrase 1 (BOX 1 · 7–10) — "Bluesy descent" across 10-9-8-7
    { t: 0.0, d: 0.45, s: 2, f: 9, finger: '3' },
    { t: 0.5, d: 0.42, s: 2, f: 7, legato: 'p', finger: '1' },
    { t: 0.96, d: 0.45, s: 1, f: 9, finger: '3' },
    { t: 1.46, d: 0.48, s: 1, f: 8, finger: '2' },
    { t: 2.0, d: 0.45, s: 1, f: 7, finger: '1' },
    { t: 2.5, d: 0.45, s: 0, f: 10, finger: '4' },
    { t: 3.0, d: 0.65, s: 0, f: 7, legato: 'p', finger: '1' },

    // Phrase 2 (BOX 1 · 7–10) — "Rolling pull-offs"
    { t: 4.35, d: 0.36, s: 3, f: 9, finger: '3' },
    { t: 4.74, d: 0.36, s: 3, f: 7, legato: 'p', finger: '1' },
    { t: 5.14, d: 0.36, s: 2, f: 9, finger: '3' },
    { t: 5.54, d: 0.36, s: 2, f: 7, legato: 'p', finger: '1' },
    { t: 5.96, d: 0.42, s: 1, f: 9, finger: '3' },
    { t: 6.46, d: 0.72, s: 2, f: 9, vibrato: true, finger: '3' },

    // Phrase 3 (BOX 1 · 19–22) — "Half-step bend" register jump
    { t: 8.15, d: 0.4, s: 4, f: 19, finger: '1' },
    { t: 8.62, d: 0.4, s: 5, f: 19, finger: '1' },
    { t: 9.1, d: 1.35, s: 5, f: 21, bend: 1, finger: '3' },
    { t: 10.55, d: 0.5, s: 5, f: 19, finger: '1' },

    // Phrase 4 (BOX 1 · 19–22) — "Pulsing bend" climax + resolution
    { t: 11.9, d: 1.55, s: 5, f: 21, bend: 1, vibrato: true, finger: '3' },
    { t: 13.55, d: 0.55, s: 5, f: 22, finger: '4' },
    { t: 14.15, d: 0.75, s: 5, f: 19, vibrato: true, finger: '1' },
    { t: 14.95, d: 1.15, s: 4, f: 19, vibrato: true, finger: '1' },
  ],
  callouts: [
    { startSec: 0, endSec: 3.4, xPct: 24, yPct: 60, text: 'Box 1 (7–10): lean on the A-string 8 (F) blue note' },
    { startSec: 4.3, endSec: 7.1, xPct: 44, yPct: 48, text: 'Relax the wrist through rolling pull-offs (9p7)' },
    { startSec: 8.1, endSec: 11.0, xPct: 62, yPct: 30, text: 'Jump to high Box 1 (19–22): half-step bend 21b22 (C# → D)' },
    { startSec: 11.9, endSec: 16.0, xPct: 52, yPct: 52, text: 'Sustain 21b22~ with wide vibrato, then resolve to 19 (B)' },
  ],
};

export const STUDY_ETUDES: StudyDocument[] = [buildEtude(COMFORTABLY_NUMB)];

export function getStudyEtude(id: string): StudyDocument | null {
  const found = STUDY_ETUDES.find((e) => e.id === id);
  if (!found) return null;
  return JSON.parse(JSON.stringify(found)) as StudyDocument;
}

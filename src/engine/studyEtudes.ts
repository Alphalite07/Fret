/**
 * Flagship Solo Cinema study: Pink Floyd — "Comfortably Numb" (Solo Study).
 * 8 Bars · 127 BPM · 4/4 · Bm | Bm | A | A | G | Em | Bm | Bm
 * Every note, bend, chord change, bass hit & drum hit is locked to exact
 * musical beat-grid values (`beat * 60 / bpm`) for zero drift at any speed.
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

interface BeatNoteSpec {
  beat: number;
  durationBeats: number;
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

interface BeatCalloutSpec {
  startBeat: number;
  endBeat: number;
  xPct: number;
  yPct: number;
  text: string;
}

interface BeatEtudeInput {
  id: string;
  title: string;
  subtitle: string;
  bpm: number;
  totalBeats: number;
  tuningId: string;
  tuningLabel: string;
  stringsMidi: number[];
  capo: number;
  keyRootPc: number;
  keyIsMinor: boolean;
  keyName: string;
  scaleId: string;
  /** [chord, startBeat, endBeat] */
  chordTimelineBeats: [string, number, number][];
  notes: BeatNoteSpec[];
  callouts: BeatCalloutSpec[];
}

function buildBeatLockedEtude(input: BeatEtudeInput): StudyDocument {
  const secPerBeat = 60 / input.bpm;
  const durationSec = input.totalBeats * secPerBeat;

  const chords: ChordSegment[] = input.chordTimelineBeats.map(([chord, startBeat, endBeat]) => ({
    chord,
    startSec: startBeat * secPerBeat,
    endSec: endBeat * secPerBeat,
    confidence: 98,
  }));

  const rawNotes: StudyNote[] = input.notes
    .map((spec, idx) => {
      const bend = spec.bend ?? 0;
      const baseMidi = input.stringsMidi[spec.s] + input.capo + spec.f;
      const startSec = spec.beat * secPerBeat;
      const endSec = Math.min(durationSec, (spec.beat + spec.durationBeats) * secPerBeat);
      return {
        id: `${input.id}-n${idx}`,
        startSec,
        endSec,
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
    totalDurationSec: durationSec,
    bpm: input.bpm,
  });

  const callouts: StudyCallout[] = input.callouts.map((c, idx) => ({
    id: `${input.id}-callout-${idx}`,
    startSec: c.startBeat * secPerBeat,
    endSec: c.endBeat * secPerBeat,
    xPct: c.xPct,
    yPct: c.yPct,
    text: c.text,
  }));

  return {
    id: input.id,
    title: input.title,
    subtitle: input.subtitle,
    sourceKind: 'etude',
    durationSec,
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

const COMFORTABLY_NUMB: BeatEtudeInput = {
  id: 'etude-comfortably-numb',
  title: 'Comfortably Numb',
  subtitle: 'Pink Floyd · Solo Study · B Minor Pentatonic · 127 BPM',
  bpm: 127,
  totalBeats: 32,
  tuningId: 'standard',
  tuningLabel: 'Standard',
  stringsMidi: STANDARD,
  capo: 0,
  keyRootPc: 11,
  keyIsMinor: true,
  keyName: 'B minor',
  scaleId: 'minor-pentatonic',
  chordTimelineBeats: [
    ['Bm', 0, 8],
    ['A', 8, 16],
    ['G', 16, 20],
    ['Em', 20, 24],
    ['Bm', 24, 32],
  ],
  notes: [
    // Bar 1 (Bm, beats 0–4, BOX 1 · 7–10)
    { beat: 0.5, durationBeats: 1.5, s: 3, f: 9, bend: 2, finger: '3' },
    { beat: 2.0, durationBeats: 0.5, s: 3, f: 7, legato: 'p', finger: '1' },
    { beat: 2.5, durationBeats: 1.5, s: 2, f: 9, vibrato: true, finger: '3' },

    // Bar 2 (Bm, beats 4–8, BOX 1 · 7–10)
    { beat: 4.5, durationBeats: 0.5, s: 2, f: 7, finger: '1' },
    { beat: 5.0, durationBeats: 1.5, s: 4, f: 10, bend: 2, vibrato: true, finger: '3' },
    { beat: 6.5, durationBeats: 0.5, s: 5, f: 10, finger: '4' },
    { beat: 7.0, durationBeats: 0.25, s: 4, f: 7, legato: 'p', finger: '1' },

    // Bar 3 (A, beats 8–12, BOX 1 · 7–10 — "Bluesy descent")
    { beat: 8.0, durationBeats: 0.5, s: 3, f: 9, finger: '3' },
    { beat: 8.5, durationBeats: 0.5, s: 3, f: 7, finger: '1' },
    { beat: 9.0, durationBeats: 0.5, s: 2, f: 9, finger: '3' },
    { beat: 9.5, durationBeats: 0.5, s: 2, f: 7, finger: '1' },
    { beat: 10.0, durationBeats: 0.5, s: 1, f: 9, finger: '3' },
    { beat: 10.5, durationBeats: 0.5, s: 1, f: 8, finger: '2' },
    { beat: 11.0, durationBeats: 0.25, s: 1, f: 7, finger: '1' },

    // Bar 4 (A, beats 12–16, BOX 1 · 7–10 — "Rolling pull-offs")
    { beat: 12.0, durationBeats: 0.5, s: 0, f: 10, finger: '4' },
    { beat: 12.5, durationBeats: 0.5, s: 0, f: 7, legato: 'p', finger: '1' },
    { beat: 13.0, durationBeats: 0.5, s: 1, f: 7, finger: '1' },
    { beat: 13.5, durationBeats: 0.5, s: 1, f: 9, legato: 'h', finger: '3' },
    { beat: 14.0, durationBeats: 0.5, s: 2, f: 7, finger: '1' },
    { beat: 14.5, durationBeats: 1.5, s: 2, f: 9, legato: 'h', vibrato: true, finger: '3' },

    // Bar 5 (G, beats 16–20, BOX 1 · 7–10)
    { beat: 16.0, durationBeats: 0.5, s: 3, f: 7, finger: '1' },
    { beat: 16.5, durationBeats: 0.5, s: 3, f: 9, finger: '3' },
    { beat: 17.0, durationBeats: 0.5, s: 4, f: 7, finger: '1' },
    { beat: 17.5, durationBeats: 0.5, s: 4, f: 10, finger: '4' },
    { beat: 18.0, durationBeats: 1.0, s: 5, f: 7, finger: '1' },
    { beat: 19.0, durationBeats: 1.0, s: 5, f: 10, vibrato: true, finger: '4' },

    // Bar 6 (Em, beats 20–24, BOX 1 · 19–22 — "Half-step bend")
    { beat: 20.0, durationBeats: 1.0, s: 4, f: 19, finger: '1' },
    { beat: 21.0, durationBeats: 1.0, s: 5, f: 19, finger: '1' },
    { beat: 22.0, durationBeats: 1.25, s: 5, f: 21, bend: 1, finger: '3' },

    // Bar 7 (Bm, beats 24–28, BOX 1 · 19–22 — "Pulsing bend")
    { beat: 24.0, durationBeats: 2.5, s: 5, f: 21, bend: 1, vibrato: true, finger: '3' },
    { beat: 26.5, durationBeats: 0.5, s: 5, f: 22, finger: '4' },
    { beat: 27.0, durationBeats: 1.0, s: 5, f: 19, finger: '1' },

    // Bar 8 (Bm, beats 28–32, BOX 1 · 19–22)
    { beat: 28.0, durationBeats: 1.0, s: 4, f: 22, finger: '4' },
    { beat: 29.0, durationBeats: 1.0, s: 4, f: 19, finger: '1' },
    { beat: 30.0, durationBeats: 2.0, s: 5, f: 19, vibrato: true, finger: '1' },
  ],
  callouts: [
    { startBeat: 0, endBeat: 7.5, xPct: 24, yPct: 58, text: 'Box 1 (7–10): whole-step bend 9b11 on G settling to D-string 9 (B)' },
    { startBeat: 8, endBeat: 15.5, xPct: 38, yPct: 48, text: 'Bluesy descent hitting A-string 8 (F blue note) into rolling pull-offs' },
    { startBeat: 20, endBeat: 23.8, xPct: 62, yPct: 30, text: 'Jump to high Box 1 (19–22): sustained half-step bend 21b22 (C# → D)' },
    { startBeat: 24, endBeat: 31.8, xPct: 52, yPct: 50, text: 'Pulsing bend climax 21b22~ with 5.5 Hz vibrato resolving to 19 (B)' },
  ],
};

export const STUDY_ETUDES: StudyDocument[] = [buildBeatLockedEtude(COMFORTABLY_NUMB)];

export function getStudyEtude(id: string): StudyDocument | null {
  const found = STUDY_ETUDES.find((e) => e.id === id);
  if (!found) return null;
  return JSON.parse(JSON.stringify(found)) as StudyDocument;
}

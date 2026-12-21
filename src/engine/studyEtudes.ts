/**
 * Flagship Solo Cinema study: Pink Floyd — "Comfortably Numb" (Solo Study).
 * 8 Bars · 127 BPM · 4/4 · Bm | Bm | A | A | G | Em | Bm | Bm
 * Every note, bend, chord change, bass hit & drum hit is locked to exact
 * musical beat-grid values (`beat * 60 / bpm`) for zero drift at any speed.
 */
import { organizeStudy } from './coaching';
import { parseChordSymbol } from './theory';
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
    ['Bm', 0, 4],
    ['Bm', 4, 8],
    ['A', 8, 12],
    ['A', 12, 16],
    ['G', 16, 20],
    ['Em', 20, 24],
    ['Bm', 24, 28],
    ['Bm', 28, 32],
  ],
  notes: [
    // Bar 1 (Bm, beats 0–4, BOX 1 · 7–10): G 9b11 bend + 9p7 pull-off
    { beat: 0.5, durationBeats: 1.5, s: 3, f: 9, bend: 2, finger: '3' },
    { beat: 2.0, durationBeats: 0.5, s: 3, f: 7, legato: 'p', finger: '1' },
    { beat: 2.5, durationBeats: 1.5, s: 2, f: 9, vibrato: true, finger: '3' },

    // Bar 2 (Bm, beats 4–8, BOX 1 · 7–10): B 10b12 bend + 10p7 pull-off
    { beat: 4.5, durationBeats: 0.5, s: 2, f: 7, finger: '1' },
    { beat: 5.0, durationBeats: 1.5, s: 4, f: 10, bend: 2, vibrato: true, finger: '3' },
    { beat: 6.5, durationBeats: 0.5, s: 5, f: 10, finger: '4' },
    { beat: 7.0, durationBeats: 0.25, s: 4, f: 7, legato: 'p', finger: '1' },

    // Bar 3 (A, beats 8–12, BOX 1 · 7–10 — "Bluesy descent")
    { beat: 8.0, durationBeats: 0.5, s: 3, f: 9, finger: '3' },
    { beat: 8.5, durationBeats: 0.5, s: 3, f: 7, finger: '1' },
    { beat: 9.0, durationBeats: 0.5, s: 2, f: 9, finger: '3' },
    { beat: 9.5, durationBeats: 0.5, s: 2, f: 7, finger: '1' },
    { beat: 10.0, durationBeats: 0.75, s: 1, f: 9, finger: '3' },
    { beat: 10.75, durationBeats: 0.25, s: 1, f: 8, finger: '2' },
    { beat: 11.0, durationBeats: 0.75, s: 1, f: 7, finger: '1' },

    // Bar 4 (A, beats 12–16, BOX 1 · 7–10 — "Rolling pull-offs")
    { beat: 12.0, durationBeats: 0.5, s: 0, f: 10, finger: '4' },
    { beat: 12.5, durationBeats: 0.5, s: 0, f: 7, legato: 'p', finger: '1' },
    { beat: 13.0, durationBeats: 0.5, s: 1, f: 7, finger: '1' },
    { beat: 13.5, durationBeats: 0.5, s: 1, f: 9, legato: 'h', finger: '3' },
    { beat: 14.5, durationBeats: 0.75, s: 2, f: 9, legato: 'h', vibrato: true, finger: '3' },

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
    { beat: 22.0, durationBeats: 1.5, s: 5, f: 21, bend: 1, finger: '3' },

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
    { startBeat: 0, endBeat: 7.5, xPct: 24, yPct: 58, text: 'Box 1 (7–10): whole-step bend G 9b11 settling into 9p7, then B 10b12 into 10p7' },
    { startBeat: 8, endBeat: 15.5, xPct: 38, yPct: 48, text: 'Bluesy descent hitting A-string 8 (F blue note) into rolling pull-offs' },
    { startBeat: 20, endBeat: 23.8, xPct: 62, yPct: 30, text: 'Jump to high Box 1 (19–22): sustained half-step bend e 21b22 (C# → D)' },
    { startBeat: 24, endBeat: 31.8, xPct: 52, yPct: 50, text: 'Pulsing bend climax e 21b22~ with 5.5 Hz vibrato resolving to 19 (B)' },
  ],
};

export const STUDY_ETUDES: StudyDocument[] = [buildBeatLockedEtude(COMFORTABLY_NUMB)];

export function getStudyEtude(id: string): StudyDocument | null {
  const found = STUDY_ETUDES.find((e) => e.id === id);
  if (!found) return null;
  return JSON.parse(JSON.stringify(found)) as StudyDocument;
}

/* ------------------------------------------------------------------ */
/* Beat-locked playback plan (one master clock for every instrument)   */
/* ------------------------------------------------------------------ */

export type EtudeDrumType = 'kick' | 'snare' | 'hat';

export interface EtudeLeadHit {
  noteId: string;
  startBeat: number;
  endBeat: number;
  startSec: number;
  endSec: number;
  note: StudyNote;
}

export interface EtudeChordHit {
  chord: string;
  startBeat: number;
  endBeat: number;
  startSec: number;
  endSec: number;
}

export interface EtudeBassHit {
  beat: number;
  durationBeats: number;
  midi: number;
  startSec: number;
  endSec: number;
}

export interface EtudeDrumHit {
  beat: number;
  type: EtudeDrumType;
  velocity: number;
  startSec: number;
}

export interface EtudePlaybackPlan {
  bpm: number;
  secPerBeat: number;
  totalBeats: number;
  bars: number;
  durationSec: number;
  lead: EtudeLeadHit[];
  chords: EtudeChordHit[];
  bass: EtudeBassHit[];
  drums: EtudeDrumHit[];
}

/** Converts a musical beat into playback time for the given BPM and speed. */
export function beatToPlaybackSec(beat: number, bpm: number, speed = 1): number {
  const safeBpm = bpm > 0 ? bpm : 120;
  const safeSpeed = speed > 0 ? speed : 1;
  return ((beat * 60) / safeBpm) / safeSpeed;
}

/**
 * Builds a pure, beat-locked playback plan from a study document.
 * Lead notes, backing chords, bass and rock kick/snare/hat all share the same
 * beat grid (`timeSec = beat * 60 / bpm`), so speed changes never cause drift.
 */
export function buildEtudePlaybackPlan(doc: StudyDocument): EtudePlaybackPlan {
  const bpm = doc.bpm > 0 ? doc.bpm : 120;
  const secPerBeat = 60 / bpm;
  const totalBeats = Math.max(1, Math.round(doc.durationSec / secPerBeat));
  const bars = Math.ceil(totalBeats / 4);
  const durationSec = totalBeats * secPerBeat;

  const beatOf = (sec: number) => Math.round((sec / secPerBeat) * 1e6) / 1e6;

  const lead: EtudeLeadHit[] = doc.notes.map((note) => ({
    noteId: note.id,
    startBeat: beatOf(note.startSec),
    endBeat: beatOf(note.endSec),
    startSec: note.startSec,
    endSec: note.endSec,
    note,
  }));

  const chords: EtudeChordHit[] = doc.chords.map((seg) => ({
    chord: seg.chord,
    startBeat: beatOf(seg.startSec),
    endBeat: beatOf(seg.endSec),
    startSec: seg.startSec,
    endSec: seg.endSec,
  }));

  const chordAtBeat = (beat: number): string => {
    for (let i = chords.length - 1; i >= 0; i--) {
      if (beat >= chords[i].startBeat - 1e-6) return chords[i].chord;
    }
    return chords[0]?.chord ?? doc.chords[0]?.chord ?? 'C';
  };

  const bass: EtudeBassHit[] = [];
  const drums: EtudeDrumHit[] = [];

  for (let bar = 0; bar < bars; bar++) {
    const barStart = bar * 4;
    const chord = chordAtBeat(barStart);
    const parsed = parseChordSymbol(chord);
    const rootPc = ((parsed?.rootPc ?? doc.keyRootPc) % 12 + 12) % 12;
    const bassMidi = 36 + rootPc + (rootPc < 4 ? 12 : 0);

    // Bass: root on beat 1 and beat 3 of each bar.
    for (const [offset, durBeats, vel] of [
      [0, 1.5, 1],
      [2, 1.5, 0.82],
    ] as const) {
      const beat = barStart + offset;
      bass.push({
        beat,
        durationBeats: durBeats,
        midi: bassMidi,
        startSec: beat * secPerBeat,
        endSec: (beat + durBeats) * secPerBeat,
      });
      void vel;
    }

    // Rock kit: hats on eighths, kick on 1, 2-and, 3; snare on 2 and 4.
    for (let sub = 0; sub < 8; sub++) {
      const beat = barStart + sub * 0.5;
      drums.push({
        beat,
        type: 'hat',
        velocity: sub % 2 === 0 ? 0.5 : 0.3,
        startSec: beat * secPerBeat,
      });
    }
    for (const [offset, velocity] of [
      [0, 0.95],
      [1.5, 0.55],
      [2, 0.8],
    ] as const) {
      const beat = barStart + offset;
      drums.push({ beat, type: 'kick', velocity, startSec: beat * secPerBeat });
    }
    for (const [offset, velocity] of [
      [1, 0.85],
      [3, 0.85],
    ] as const) {
      const beat = barStart + offset;
      drums.push({ beat, type: 'snare', velocity, startSec: beat * secPerBeat });
    }
  }

  lead.sort((a, b) => a.startBeat - b.startBeat);
  bass.sort((a, b) => a.beat - b.beat);
  drums.sort((a, b) => a.beat - b.beat);

  return { bpm, secPerBeat, totalBeats, bars, durationSec, lead, chords, bass, drums };
}

/**
 * Real DSP guitar technique audit engine for the 5-Phase Guitar Technique Coach.
 *
 * Pure TypeScript, 100% local/offline:
 * 1. Band-pass 80–1350 Hz, adaptive ambient noise floor (computeCalibratedGate),
 *    512-pt FFT spectral flatness (computeSpectralFlatness) and McLeod NSDF
 *    pitch tracking at ~15 ms hop.
 * 2. Note segmentation + alignment to an optional reference StudyDocument
 *    (or an 8th-note BPM grid for freestyle takes).
 * 3. Per-note mechanical telemetry: timing ms, pitch cents, bend peak cents,
 *    vibrato rate/depth, clarity/flatness (buzz), confidence 0–100%.
 * 4. Top-5 fix ranker with concrete biomechanics and physical cues.
 * 5. Auto-generated persisted 7-day 20-minute practice plan + Day 1/7 delta.
 *
 * Every timestamp, ms/cents error and buzz flag is computed from the take audio.
 */
import { mod12, noteName, shouldUseFlats, TUNING_PRESETS } from './theory';
import { computeCalibratedGate, computeSpectralFlatness, median } from './audioDsp';
import { assignFingerings, formatTabToken, shortTuningLabel } from './coaching';
import { optimizeFretPath, type AudioBufferLike } from './videoTabDecoder';
import type { BendSemitones, FingerNumber, StudyDocument, StudyNote } from './studyTypes';

/* ------------------------------------------------------------------ */
/* Public types                                                        */
/* ------------------------------------------------------------------ */

export interface PitchTracePoint {
  timeSec: number;
  midi: number | null;
  targetMidi: number | null;
  /** (measured midi - target midi) * 100. 0 when either side is unknown. */
  centsError: number;
}

export type AuditFlag =
  | 'bend-flat'
  | 'bend-sharp'
  | 'weak-vibrato'
  | 'buzz'
  | 'rushed'
  | 'late'
  | 'legato-uneven';

export interface AuditedNote {
  id: string;
  index: number;
  /** Take timestamp of the note attack. */
  timestampSec: number;
  endSec: number;
  durationSec: number;
  bar: number;
  beat: number;
  /** String index into `stringsMidi` (0 = lowest string). */
  string: number;
  fret: number;
  finger: FingerNumber;
  noteName: string;
  targetNoteName: string;
  /** Fretted MIDI before bend. */
  baseMidi: number;
  /** Expected sounding MIDI after bend. */
  targetMidi: number;
  /** Median measured MIDI over the note. */
  measuredMidi: number;
  /** Positive = late / dragging, negative = early / rushing vs target. */
  timingErrorMs: number;
  pitchErrorCents: number;
  bendPeakErrorCents: number | null;
  measuredBendSemitones: number;
  expectedBend: BendSemitones;
  vibratoRateHz: number;
  vibratoDepthCents: number;
  /** Mean NSDF clarity 0..1. */
  clarity: number;
  /** Mean spectral flatness 0..1 (high = buzzing / noisy). */
  spectralFlatness: number;
  /** 0..100 analysis confidence. */
  confidence: number;
  flags: AuditFlag[];
  alignedToReference: boolean;
  referenceId?: string;
  isSustained: boolean;
  legato?: 'h' | 'p';
  transitionIssue?: string;
}

export interface LowConfidenceEntry {
  noteId: string;
  timestampSec: number;
  bar: number;
  string: number;
  fret: number;
  noteName: string;
  confidence: number;
  reason: string;
}

export type FixKind =
  | 'bend-flat'
  | 'bend-sharp'
  | 'timing'
  | 'buzz'
  | 'vibrato'
  | 'legato'
  | 'pitch'
  | 'consistency';

export interface FixItem {
  rank: number;
  id: string;
  kind: FixKind;
  severity: number;
  timestampSec: number;
  bar: number;
  noteId?: string;
  label: string;
  whatHappened: string;
  rootCause: string;
  physicalFixCue: string;
}

export interface AuditSummary {
  noteCount: number;
  timingTightnessPct: number;
  pitchBendAccuracyPct: number;
  noteClarityPct: number;
  /** Mean signed timing error (positive = late / dragging). */
  avgTimingErrorMs: number;
  avgAbsTimingErrorMs: number;
  avgAbsPitchCents: number;
  avgAbsBendErrorCents: number;
  lowConfidenceCount: number;
}

export interface TechniqueAudit {
  id: string;
  title: string;
  createdAt: string;
  durationSec: number;
  bpm: number;
  stringsMidi: number[];
  capo: number;
  tuningLabel: string;
  referenceTitle?: string;
  noiseFloorRms: number;
  calibratedGate: number;
  notes: AuditedNote[];
  lowConfidence: LowConfidenceEntry[];
  pitchTrace: PitchTracePoint[];
  fixes: FixItem[];
  summary: AuditSummary;
}

export interface AuditTakeOptions {
  title?: string;
  bpm?: number;
  reference?: StudyDocument | null;
  stringsMidi?: number[];
  capo?: number;
  tuningLabel?: string;
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

/* ------------------------------------------------------------------ */
/* DSP helpers                                                         */
/* ------------------------------------------------------------------ */

const HOP_SEC = 0.015;
const BAND_LOW_HZ = 80;
const BAND_HIGH_HZ = 1350;
const CLARITY_VOICED = 0.32;
/** Seconds of audio decoded per UI yield during frame analysis. */
const FRAMES_PER_CHUNK = 48;

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error('Audit cancelled');
    err.name = 'AbortError';
    throw err;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function applyBiquad(
  samples: Float32Array,
  sampleRate: number,
  type: 'highpass' | 'lowpass',
  freqHz: number,
  q = 0.7071,
): void {
  const w0 = (2 * Math.PI * Math.min(freqHz, sampleRate * 0.45)) / sampleRate;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  let b0: number;
  let b1: number;
  let b2: number;
  if (type === 'lowpass') {
    b0 = (1 - cos) / 2;
    b1 = 1 - cos;
    b2 = (1 - cos) / 2;
  } else {
    b0 = (1 + cos) / 2;
    b1 = -(1 + cos);
    b2 = (1 + cos) / 2;
  }
  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  const nb0 = b0 / a0;
  const nb1 = b1 / a0;
  const nb2 = b2 / a0;
  const na1 = a1 / a0;
  const na2 = a2 / a0;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = nb0 * x + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    samples[i] = y;
  }
}

/** In-place iterative radix-2 FFT on a power-of-two real buffer. */
function fftInPlace(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wRe = Math.cos(angle);
    const wIm = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let curRe = 1;
      let curIm = 0;
      for (let k = 0; k < len / 2; k++) {
        const uRe = re[i + k];
        const uIm = im[i + k];
        const vRe = re[i + k + len / 2] * curRe - im[i + k + len / 2] * curIm;
        const vIm = re[i + k + len / 2] * curIm + im[i + k + len / 2] * curRe;
        re[i + k] = uRe + vRe;
        im[i + k] = uIm + vIm;
        re[i + k + len / 2] = uRe - vRe;
        im[i + k + len / 2] = uIm - vIm;
        const nextRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = nextRe;
      }
    }
  }
}

function spectralFlatnessAt(
  buffer: Float32Array,
  start: number,
  win: number,
  sampleRate: number,
): number {
  const n = 512;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = buffer[start + i];
    if (s === undefined) break;
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    re[i] = s * w;
  }
  fftInPlace(re, im);
  const mags = new Float32Array(n / 2);
  for (let k = 0; k < n / 2; k++) {
    mags[k] = Math.hypot(re[k], im[k]);
  }
  const binHz = sampleRate / n;
  const startBin = Math.max(1, Math.floor(BAND_LOW_HZ / binHz));
  const endBin = Math.min(n / 2, Math.ceil(BAND_HIGH_HZ / binHz));
  const flat = computeSpectralFlatness(mags, startBin, endBin);
  void win;
  return clamp(flat, 0, 1);
}

/**
 * McLeod NSDF pitch estimate that keeps low-clarity frames (needed to detect
 * buzzing/choked notes). Returns null only when the frame is silent or has no
 * usable periodic peak at all.
 */
function auditPitchFrame(
  buffer: Float32Array,
  start: number,
  length: number,
  sampleRate: number,
  rmsFloor: number,
): { freq: number; midi: number; clarity: number; rms: number } | null {
  let energy = 0;
  for (let i = 0; i < length; i++) {
    const v = buffer[start + i];
    if (v !== undefined) energy += v * v;
  }
  const rms = Math.sqrt(energy / Math.max(1, length));
  if (rms < rmsFloor) return null;

  const minLag = Math.max(2, Math.floor(sampleRate / 1400));
  const maxLag = Math.min(length - 32, Math.ceil(sampleRate / 75));
  if (maxLag <= minLag + 2) return null;

  const nsdf = new Float32Array(maxLag + 1);
  for (let tau = minLag; tau <= maxLag; tau++) {
    let acf = 0;
    let m = 0;
    const limit = length - tau;
    for (let i = 0; i < limit; i++) {
      const a = buffer[start + i];
      const b = buffer[start + i + tau];
      acf += a * b;
      m += a * a + b * b;
    }
    nsdf[tau] = m > 1e-9 ? (2 * acf) / m : 0;
  }

  const peaks: { tau: number; val: number }[] = [];
  let maxVal = 0;
  for (let tau = minLag + 1; tau < maxLag; tau++) {
    const v = nsdf[tau];
    if (v > 0 && v >= nsdf[tau - 1] && v >= nsdf[tau + 1]) {
      peaks.push({ tau, val: v });
      if (v > maxVal) maxVal = v;
    }
  }
  if (peaks.length === 0 || maxVal < 0.25) return null;
  const chosen = peaks.find((p) => p.val >= maxVal * 0.9) ?? peaks[0];
  const tau = chosen.tau;
  const y1 = nsdf[tau - 1] ?? 0;
  const y2 = nsdf[tau];
  const y3 = nsdf[tau + 1] ?? 0;
  const denom = y1 - 2 * y2 + y3;
  const shift = Math.abs(denom) > 1e-9 ? (0.5 * (y1 - y3)) / denom : 0;
  const refined = tau + clamp(shift, -0.5, 0.5);
  const freq = sampleRate / refined;
  if (!Number.isFinite(freq) || freq < 68 || freq > 1500) return null;
  const midi = 69 + 12 * Math.log2(freq / 440);
  return { freq, midi, clarity: clamp(chosen.val, 0, 1), rms };
}

interface AuditFrame {
  t: number;
  midi: number | null;
  clarity: number;
  rms: number;
  flatness: number;
  voiced: boolean;
}

function movingAverage(values: number[], radius: number): number[] {
  const out = new Array<number>(values.length);
  for (let i = 0; i < values.length; i++) {
    const a = Math.max(0, i - radius);
    const b = Math.min(values.length, i + radius + 1);
    let sum = 0;
    for (let j = a; j < b; j++) sum += values[j];
    out[i] = sum / (b - a);
  }
  return out;
}

interface RawSegment {
  frames: AuditFrame[];
  startSec: number;
  endSec: number;
}

function segmentFrames(frames: AuditFrame[], hopSec: number): RawSegment[] {
  const segments: RawSegment[] = [];
  let cur: AuditFrame[] = [];
  let lastVoicedT = 0;
  let pendingJump = 0;

  const finalize = () => {
    if (cur.length < 3) {
      cur = [];
      return;
    }
    const startSec = cur[0].t;
    const endSec = cur[cur.length - 1].t + hopSec;
    if (endSec - startSec >= 0.09) {
      segments.push({ frames: cur, startSec, endSec });
    }
    cur = [];
  };

  for (const f of frames) {
    if (!f.voiced) {
      if (cur.length > 0 && f.t - lastVoicedT > 0.11) finalize();
      continue;
    }
    if (cur.length === 0) {
      cur = [f];
      lastVoicedT = f.t;
      continue;
    }
    const prev = cur[cur.length - 1];
    const sinceStart = f.t - cur[0].t;
    const jump = Math.abs((f.midi ?? 0) - (prev.midi ?? 0));
    // A real new note jumps and stays at the new pitch; noisy jitter does not.
    // Low-clarity / buzzing frames never split a note on their own.
    const cleanFrame = f.clarity >= 0.78 && f.flatness <= 0.26;
    if (sinceStart > 0.06 && jump > 0.9 && cleanFrame) {
      pendingJump += 1;
      if (pendingJump >= 2) {
        finalize();
        cur = [f];
        pendingJump = 0;
      } else {
        cur.push(f);
      }
      lastVoicedT = f.t;
    } else {
      pendingJump = 0;
      cur.push(f);
      lastVoicedT = f.t;
    }
  }
  finalize();
  return segments;
}

function vibratoMetrics(frames: AuditFrame[], hopSec: number): { rateHz: number; depthCents: number } {
  const midis = frames.map((f) => f.midi ?? 0);
  if (midis.length < 6) return { rateHz: 0, depthCents: 0 };
  const smooth = movingAverage(midis, Math.max(2, Math.round(0.11 / hopSec)));
  const det = midis.map((m, i) => m - smooth[i]);
  let maxD = -Infinity;
  let minD = Infinity;
  for (const d of det) {
    if (d > maxD) maxD = d;
    if (d < minD) minD = d;
  }
  const depthCents = ((maxD - minD) / 2) * 100;
  let crossings = 0;
  let lastSign = 0;
  for (const d of det) {
    const sign = d > 0.02 ? 1 : d < -0.02 ? -1 : 0;
    if (sign !== 0) {
      if (lastSign !== 0 && sign !== lastSign) crossings += 1;
      lastSign = sign;
    }
  }
  const dur = Math.max(0.05, (midis.length - 1) * hopSec);
  const rateHz = crossings / 2 / dur;
  return { rateHz: round2(rateHz), depthCents: round1(Math.max(0, depthCents)) };
}

/* ------------------------------------------------------------------ */
/* Note alignment & analysis                                           */
/* ------------------------------------------------------------------ */

function preferFlatsFor(doc: StudyDocument | null | undefined): boolean {
  if (!doc) return false;
  return shouldUseFlats(doc.keyRootPc, doc.keyIsMinor);
}

function gridPosition(startSec: number, beatSec: number): { bar: number; beat: number; quantizedSec: number } {
  const eighth = beatSec / 2;
  const quantizedSec = Math.round(startSec / eighth) * eighth;
  const beatIndex = Math.floor(quantizedSec / beatSec + 1e-6);
  const bar = Math.floor(beatIndex / 4) + 1;
  const beat = ((beatIndex % 4) + 4) % 4 + 1;
  return { bar, beat, quantizedSec };
}

function physicalCueFor(kind: FixKind, ctx: { fret?: number; string?: number }): { cause: string; cue: string } {
  switch (kind) {
    case 'bend-flat':
      return {
        cause:
          'The bending fingers are collapsing at the middle knuckle and pushing with the fingertip instead of rotating the wrist, so the bend stalls short of the target note.',
        cue: `Pinch the string between your thumb and fingers 2+3 and rotate your wrist toward the floor until you hear ${ctx.fret !== undefined ? `fret ${ctx.fret}'s target pitch` : 'the target pitch'} lock in.`,
      };
    case 'bend-sharp':
      return {
        cause:
          'Too much wrist rotation past the target pitch — the hand keeps bending after the note has already arrived.',
        cue: `Bend up slowly and stop the instant the target note appears in your ear${ctx.fret !== undefined ? ` (check fret ${ctx.fret})` : ''}; let your ears set the bend height, not your arm.`,
      };
    case 'timing':
      return {
        cause:
          'The fretting finger is either landing early before the click (flying fingers / anticipation) or sitting too far behind the fret wire so the note speaks late; excess grip tension slows the change.',
        cue: 'Keep the fingertip just behind the fret wire and let the picking hand wait for the click in your heel before it strikes.',
      };
    case 'buzz':
      return {
        cause:
          'The fingertip is too far behind the fret wire or pressing unevenly, so the string chokes and buzzes against the fret instead of ringing clean.',
        cue: `Place the fingertip right next to the fret wire${ctx.fret !== undefined ? ` on fret ${ctx.fret}` : ''} and press only until the note rings clear — release the extra squeeze.`,
      };
    case 'vibrato':
      return {
        cause:
          'Vibrato is missing or squeezed from the fingers instead of the wrist, so the hand locks up and the sustained note goes flat and dead.',
        cue: 'Anchor the fingertip on the string and rock your wrist like slowly turning a doorknob — keep the same light pressure through the whole sustain.',
      };
    case 'legato':
      return {
        cause:
          'The hammer-on / pull-off finger lifts too far off the string or lands unevenly from a tense arm, so the second note breaks or arrives late.',
        cue: 'Keep the finger low to the string and flick from the knuckle — let the fretting hand do the whole job while the picking hand stays quiet.',
      };
    case 'pitch':
      return {
        cause:
          'Grip pressure or finger angle is bending the note off pitch — the string is being pulled sideways toward the palm.',
        cue: 'Straighten the finger and press straight down toward the fretboard until the note sits dead-centre in tune.',
      };
    default:
      return {
        cause:
          'Uneven hand tension between repetitions — the grip resets differently on each pass, so the same bar lands differently every time.',
        cue: 'Start every pass with a loose shoulder and light thumb pressure; feel the same easy grip on pass one and pass ten.',
      };
  }
}

type FixCandidate = Omit<FixItem, 'rank' | 'rootCause' | 'physicalFixCue'> & { fret?: number };

function buildFix(rank: number, base: FixCandidate): FixItem {
  const { fret, ...rest } = base;
  const { cause, cue } = physicalCueFor(base.kind, { fret });
  return { ...rest, rank, rootCause: cause, physicalFixCue: cue };
}

export interface RankFixesContext {
  bpm: number;
  preferFlats?: boolean;
}

/**
 * Rank the Top 5 highest-impact mechanical problems straight from the measured
 * per-note telemetry. Never runs without real note measurements.
 */
export function rankTopFiveFixes(notes: AuditedNote[], ctx: RankFixesContext): FixItem[] {
  void ctx;
  const candidates: FixCandidate[] = [];

  for (const n of notes) {
    const ts = round2(n.timestampSec);
    const fretExpr = `${n.fret}b${n.fret + n.expectedBend}`;
    if (n.expectedBend > 0 && n.bendPeakErrorCents !== null) {
      if (n.bendPeakErrorCents < -15) {
        candidates.push({
          id: `fix-${n.id}-bend-flat`,
          kind: 'bend-flat',
          severity: clamp(55 + Math.abs(n.bendPeakErrorCents) * 1.4 + (n.confidence < 85 ? 5 : 0), 0, 100),
          timestampSec: ts,
          bar: n.bar,
          noteId: n.id,
          label: `Bend flat · ${fretExpr}`,
          fret: n.fret,
          whatHappened: `Bend at ${ts.toFixed(2)}s stopped ${Math.round(Math.abs(n.bendPeakErrorCents))}¢ flat of ${n.targetNoteName} (${fretExpr}).`,
        });
      } else if (n.bendPeakErrorCents > 15) {
        candidates.push({
          id: `fix-${n.id}-bend-sharp`,
          kind: 'bend-sharp',
          severity: clamp(50 + Math.abs(n.bendPeakErrorCents) * 1.3, 0, 100),
          timestampSec: ts,
          bar: n.bar,
          noteId: n.id,
          label: `Bend sharp · ${fretExpr}`,
          fret: n.fret,
          whatHappened: `Bend at ${ts.toFixed(2)}s overshot ${n.targetNoteName} by ${Math.round(n.bendPeakErrorCents)}¢ (${fretExpr}).`,
        });
      }
    }
    if (n.flags.includes('buzz')) {
      candidates.push({
        id: `fix-${n.id}-buzz`,
        kind: 'buzz',
        severity: clamp(60 + (0.78 - n.clarity) * 140 + Math.max(0, n.spectralFlatness - 0.26) * 80, 0, 100),
        timestampSec: ts,
        bar: n.bar,
        noteId: n.id,
        label: `Buzz / choke · fret ${n.fret}`,
        fret: n.fret,
        whatHappened: `Choked/buzzing note on fret ${n.fret} at ${ts.toFixed(2)}s (clarity ${n.clarity.toFixed(2)}, flatness ${n.spectralFlatness.toFixed(2)}).`,
      });
    }
    if (n.legato && n.transitionIssue) {
      candidates.push({
        id: `fix-${n.id}-legato`,
        kind: 'legato',
        severity: clamp(52 + Math.abs(n.timingErrorMs) * 0.5, 0, 100),
        timestampSec: ts,
        bar: n.bar,
        noteId: n.id,
        label: `Legato transition · ${n.fret}`,
        fret: n.fret,
        whatHappened: `Broken legato transition / uneven timing on ${n.fret}${n.legato === 'p' ? 'p' : 'h'} at ${ts.toFixed(2)}s (${n.transitionIssue}).`,
      });
    }
    if (Math.abs(n.timingErrorMs) >= 25 && !n.legato) {
      const rushed = n.timingErrorMs < 0;
      candidates.push({
        id: `fix-${n.id}-timing`,
        kind: 'timing',
        severity: clamp(28 + (Math.abs(n.timingErrorMs) - 20) * 1.5 + (n.expectedBend > 0 ? 6 : 0), 0, 100),
        timestampSec: ts,
        bar: n.bar,
        noteId: n.id,
        label: rushed ? 'Rushed attack' : 'Late attack',
        fret: n.fret,
        whatHappened: rushed
          ? `Attack rushed beat ${n.beat} by ${Math.round(n.timingErrorMs)}ms at ${ts.toFixed(2)}s.`
          : `Attack dragged beat ${n.beat} by +${Math.round(n.timingErrorMs)}ms at ${ts.toFixed(2)}s.`,
      });
    }
    if (n.isSustained && n.vibratoDepthCents < 15) {
      candidates.push({
        id: `fix-${n.id}-vibrato`,
        kind: 'vibrato',
        severity: clamp(35 + (15 - n.vibratoDepthCents) * 1.1 + Math.min(22, n.durationSec * 18), 0, 100),
        timestampSec: ts,
        bar: n.bar,
        noteId: n.id,
        label: `Missing vibrato · ${n.noteName}`,
        fret: n.fret,
        whatHappened: `Flat sustained note — missing vibrato over ${n.durationSec.toFixed(1)}s (depth ${Math.round(n.vibratoDepthCents)}¢ < 15¢ target) at ${ts.toFixed(2)}s.`,
      });
    }
    if (n.expectedBend === 0 && !n.flags.includes('buzz') && Math.abs(n.pitchErrorCents) > 20) {
      const sharp = n.pitchErrorCents > 0;
      candidates.push({
        id: `fix-${n.id}-pitch`,
        kind: 'pitch',
        severity: clamp(30 + Math.abs(n.pitchErrorCents) * 1.1, 0, 100),
        timestampSec: ts,
        bar: n.bar,
        noteId: n.id,
        label: `Out of tune · ${n.noteName}`,
        fret: n.fret,
        whatHappened: `${n.noteName} at ${ts.toFixed(2)}s sits ${Math.round(Math.abs(n.pitchErrorCents))}¢ ${sharp ? 'sharp' : 'flat'} of ${n.targetNoteName}.`,
      });
    }
  }

  candidates.sort((a, b) => b.severity - a.severity || a.timestampSec - b.timestampSec);
  return candidates.slice(0, 5).map((c, idx) => buildFix(idx + 1, c));
}

/* ------------------------------------------------------------------ */
/* Main audit                                                          */
/* ------------------------------------------------------------------ */

interface MeasuredEvent {
  startSec: number;
  endSec: number;
  frames: AuditFrame[];
  measuredMidi: number;
  headMidi: number;
  peakMidi: number;
  clarity: number;
  flatness: number;
}

function measureSegment(seg: RawSegment, hopSec: number): MeasuredEvent | null {
  const fr = seg.frames;
  const midis = fr.map((f) => f.midi ?? 0);
  const smooth = movingAverage(midis, 1);
  // Onset/end are taken from the RMS rise so the 58 ms analysis window does not
  // make every attack read ~15 ms early.
  const rmsMax = Math.max(...fr.map((f) => f.rms));
  const rmsThresh = Math.max(1e-5, rmsMax * 0.45);
  let first = 0;
  while (first < fr.length - 1 && fr[first].rms < rmsThresh) first++;
  let last = fr.length - 1;
  while (last > first && fr[last].rms < rmsThresh) last--;
  const startSec = fr[first].t;
  const endSec = fr[last].t + hopSec / 2;
  const durationSec = Math.max(0.01, endSec - startSec);
  const headCount = Math.max(2, Math.min(5, Math.ceil(fr.length * 0.22)));
  const headMidi = median(midis.slice(first, first + headCount));
  const peakMidi = Math.max(...smooth);
  const rise = peakMidi - headMidi;
  const isBendMeasured = rise >= 0.5 && durationSec >= 0.12;
  const steadyStart = isBendMeasured ? first : first + Math.floor((last - first + 1) * 0.2);
  const steadyEnd = isBendMeasured
    ? first + headCount
    : Math.max(steadyStart + 1, first + Math.floor((last - first + 1) * 0.8));
  const steadyMidis = midis.slice(steadyStart, Math.max(steadyStart + 1, steadyEnd));
  const steadyMidi = median(steadyMidis);
  const clarity = fr.reduce((s, f) => s + f.clarity, 0) / fr.length;
  const flatness = fr.reduce((s, f) => s + f.flatness, 0) / fr.length;
  void steadyMidi;
  return {
    startSec,
    endSec,
    frames: fr,
    measuredMidi: median(midis),
    headMidi,
    peakMidi,
    clarity,
    flatness,
  };
}

function framePitchSummary(ev: MeasuredEvent): { measuredBend: BendSemitones; baseMidi: number } {
  const rise = ev.peakMidi - ev.headMidi;
  const measuredBend: BendSemitones = rise >= 0.5 ? (rise >= 1.45 ? 2 : 1) : 0;
  return { measuredBend, baseMidi: Math.round(ev.headMidi) };
}

export async function auditGuitarTake(
  buffer: AudioBufferLike,
  options: AuditTakeOptions = {},
): Promise<TechniqueAudit> {
  assertNotAborted(options.signal);
  if (!buffer || buffer.numberOfChannels < 1 || buffer.length < 64) {
    throw new RangeError('Audio buffer is empty.');
  }
  const sampleRate = buffer.sampleRate;
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new RangeError('Invalid audio sample rate.');
  }
  const onProgress = options.onProgress ?? (() => undefined);
  const signal = options.signal;
  const reference = options.reference ?? null;
  const stringsMidi = options.stringsMidi
    ? [...options.stringsMidi]
    : reference
      ? [...reference.stringsMidi]
      : [...TUNING_PRESETS[0].stringsMidi];
  const capo = options.capo ?? reference?.capo ?? 0;
  const bpm = Math.max(30, Math.min(300, options.bpm ?? reference?.bpm ?? 100));
  const beatSec = 60 / bpm;
  const durationSec = buffer.length / sampleRate;
  const tuningLabel = options.tuningLabel ?? reference?.tuningLabel ?? shortTuningLabel('standard');
  const preferFlats = preferFlatsFor(reference);

  /* 1. Mix to mono + band-pass 80–1350 Hz + decimate to ~8.8 kHz. */
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < buffer.length; i++) mono[i] += ch[i] / buffer.numberOfChannels;
  }
  applyBiquad(mono, sampleRate, 'highpass', BAND_LOW_HZ, 0.7071);
  applyBiquad(mono, sampleRate, 'lowpass', BAND_HIGH_HZ, 0.7071);
  const decimation = Math.max(1, Math.floor(sampleRate / 8820));
  const srDec = sampleRate / decimation;
  const decimated = new Float32Array(Math.floor(mono.length / decimation));
  for (let i = 0; i < decimated.length; i++) decimated[i] = mono[i * decimation];
  onProgress(0.05);
  await yieldToUi();

  /* 2. Adaptive ambient noise floor from the quietest 20% of frames. */
  const WIN = 512;
  const hop = Math.max(1, Math.round(HOP_SEC * srDec));
  const hopSec = hop / srDec;
  const frameStarts: number[] = [];
  for (let s = 0; s + WIN <= decimated.length; s += hop) frameStarts.push(s);
  if (frameStarts.length === 0) {
    throw new RangeError('Audio buffer is too short to audit.');
  }
  const rawRms: number[] = [];
  for (const s of frameStarts) {
    let e = 0;
    for (let i = 0; i < WIN; i++) {
      const v = decimated[s + i] ?? 0;
      e += v * v;
    }
    rawRms.push(Math.sqrt(e / WIN));
  }
  const sortedRms = [...rawRms].sort((a, b) => a - b);
  const quietCount = Math.max(1, Math.floor(sortedRms.length * 0.2));
  const noiseFloorRms = median(sortedRms.slice(0, quietCount));
  const calibratedGate = computeCalibratedGate(noiseFloorRms);
  const rmsFloor = calibratedGate * 0.85;

  /* 3. Per-frame NSDF pitch + 512-pt FFT spectral flatness. */
  const frames: AuditFrame[] = [];
  for (let fi = 0; fi < frameStarts.length; fi++) {
    if (fi % FRAMES_PER_CHUNK === FRAMES_PER_CHUNK - 1) {
      assertNotAborted(signal);
      onProgress(0.08 + (fi / frameStarts.length) * 0.55);
      await yieldToUi();
    }
    const s = frameStarts[fi];
    const t = (s + WIN / 2) / srDec;
    const pitch = auditPitchFrame(decimated, s, WIN, srDec, rmsFloor);
    const flatness = spectralFlatnessAt(decimated, s, WIN, srDec);
    const rms = rawRms[fi];
    if (!pitch) {
      frames.push({ t, midi: null, clarity: 0, rms, flatness, voiced: false });
    } else {
      const voiced = pitch.clarity >= CLARITY_VOICED && rms >= calibratedGate * 0.6;
      frames.push({ t, midi: pitch.midi, clarity: pitch.clarity, rms, flatness, voiced });
    }
  }
  assertNotAborted(signal);
  onProgress(0.66);
  await yieldToUi();

  /* 4. Segment note events. */
  const segments = segmentFrames(frames, hopSec);
  const events: MeasuredEvent[] = [];
  for (const seg of segments) {
    const ev = measureSegment(seg, hopSec);
    if (ev) events.push(ev);
  }

  /* 5. Align to reference notes (or 8th-note BPM grid) and measure telemetry. */
  const refWithFingers: StudyNote[] = reference
    ? assignFingerings(reference.notes, reference.stringsMidi, reference.capo)
    : [];
  const refById = new Map(refWithFingers.map((n) => [n.id, n]));
  const usedRef = new Set<string>();

  const audited: AuditedNote[] = [];
  const preferFlatsForNote = (midi: number) => shouldUseFlats(mod12(midi), false) || preferFlats;

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const { measuredBend, baseMidi: rawBase } = framePitchSummary(ev);
    const durationSecNote = Math.max(0.05, ev.endSec - ev.startSec);

    // Find nearest unused reference note within a musical window.
    let closestRef: StudyNote | null = null;
    if (refWithFingers.length > 0) {
      let bestDist = Math.max(0.35, beatSec * 0.75);
      for (const rn of refWithFingers) {
        if (usedRef.has(rn.id)) continue;
        const dist = Math.abs(rn.startSec - ev.startSec);
        if (dist < bestDist) {
          bestDist = dist;
          closestRef = rn;
        }
      }
      if (closestRef) usedRef.add(closestRef.id);
    }

    let baseMidi: number;
    let expectedBend: BendSemitones;
    let stringIndex: number;
    let fret: number;
    let finger: FingerNumber;
    let targetMidi: number;
    let expectedStartSec: number;
    let legato: 'h' | 'p' | undefined;

    if (closestRef) {
      const refFn = refById.get(closestRef.id) ?? closestRef;
      baseMidi = refFn.baseMidi;
      expectedBend = refFn.bend;
      targetMidi = refFn.midi;
      stringIndex = refFn.stringIndex;
      fret = refFn.fret;
      finger = refFn.finger ?? '1';
      expectedStartSec = refFn.startSec;
      legato = refFn.legato;
    } else {
      expectedBend = measuredBend;
      baseMidi = expectedBend > 0 ? Math.round(ev.headMidi) : rawBase;
      targetMidi = baseMidi + expectedBend;
      const pos = optimizeFretPath([baseMidi], stringsMidi, capo, 24)[0] ?? { stringIndex: 0, fret: 0 };
      const fingerNote: StudyNote = {
        id: `tmp-${i}`,
        startSec: ev.startSec,
        endSec: ev.endSec,
        midi: targetMidi,
        baseMidi,
        stringIndex: pos.stringIndex,
        fret: pos.fret,
        bend: expectedBend,
      };
      const fingered = assignFingerings([fingerNote], stringsMidi, capo)[0];
      stringIndex = pos.stringIndex;
      fret = pos.fret;
      finger = fingered?.finger ?? '1';
      legato = undefined;
      const grid = gridPosition(ev.startSec, beatSec);
      expectedStartSec = grid.quantizedSec;
    }

    const gridInfo = gridPosition(expectedStartSec, beatSec);
    const timingErrorMs = Math.round((ev.startSec - expectedStartSec) * 1000);

    /* Pitch error */
    const midisForPitch = ev.frames.map((f) => f.midi ?? 0);
    const headCount = Math.max(2, Math.min(5, Math.ceil(ev.frames.length * 0.22)));
    const pitchMidi = expectedBend > 0
      ? median(midisForPitch.slice(0, headCount))
      : median(midisForPitch.slice(Math.floor(midisForPitch.length * 0.2), Math.max(1, Math.floor(midisForPitch.length * 0.8))));
    const pitchErrorCents = round1((pitchMidi - baseMidi) * 100);

    /* Bend peak error */
    let bendPeakErrorCents: number | null = null;
    if (expectedBend > 0) {
      bendPeakErrorCents = round1((ev.peakMidi - targetMidi) * 100);
    } else if (measuredBend > 0) {
      bendPeakErrorCents = round1((ev.peakMidi - (baseMidi + measuredBend)) * 100);
    }

    /* Vibrato */
    const vib = vibratoMetrics(ev.frames, hopSec);
    const isSustained = durationSecNote > 0.65;

    /* Confidence 0–100 */
    const tonalScore = clamp(1 - ev.flatness / 0.35, 0, 1);
    const durationScore = Math.min(1, durationSecNote / 0.18);
    const alignmentScore = closestRef
      ? 0.85 + 0.15 * Math.exp(-Math.abs(timingErrorMs) / 300)
      : 0.72;
    const rawConfidence =
      0.5 * clamp(ev.clarity, 0, 1) + 0.25 * tonalScore + 0.15 * durationScore + 0.1 * alignmentScore;
    const confidence = clamp(Math.round(rawConfidence * 100), 0, 100);

    /* Flags */
    const flags: AuditFlag[] = [];
    if (expectedBend > 0 && bendPeakErrorCents !== null) {
      if (bendPeakErrorCents < -15) flags.push('bend-flat');
      else if (bendPeakErrorCents > 15) flags.push('bend-sharp');
    }
    if (ev.clarity < 0.78 || ev.flatness > 0.26) flags.push('buzz');
    if (isSustained && vib.depthCents < 15) flags.push('weak-vibrato');
    if (timingErrorMs <= -25) flags.push('rushed');
    if (timingErrorMs >= 25) flags.push('late');

    /* Legato transition check */
    let transitionIssue: string | undefined;
    if (legato) {
      const prev = audited[i - 1];
      if (prev) {
        const gapMs = Math.round((ev.startSec - prev.endSec) * 1000);
        if (Math.abs(timingErrorMs) > 30) {
          transitionIssue = `${Math.abs(timingErrorMs)}ms off the beat`;
        } else if (gapMs > 70) {
          transitionIssue = `${gapMs}ms gap before the note`;
        } else if (ev.clarity < 0.78 || prev.clarity < 0.78) {
          transitionIssue = `clarity dropped to ${ev.clarity.toFixed(2)}`;
        }
        if (transitionIssue) flags.push('legato-uneven');
      }
    }

    const noteNameStr = noteName(mod12(baseMidi), preferFlatsForNote(baseMidi));
    const targetNoteNameStr = noteName(mod12(targetMidi), preferFlatsForNote(targetMidi));

    audited.push({
      id: `audit-${i}`,
      index: i,
      timestampSec: round2(ev.startSec),
      endSec: round2(ev.endSec),
      durationSec: round2(durationSecNote),
      bar: gridInfo.bar,
      beat: gridInfo.beat,
      string: stringIndex,
      fret,
      finger,
      noteName: noteNameStr,
      targetNoteName: targetNoteNameStr,
      baseMidi,
      targetMidi,
      measuredMidi: round2(ev.measuredMidi),
      timingErrorMs,
      pitchErrorCents,
      bendPeakErrorCents,
      measuredBendSemitones: measuredBend,
      expectedBend,
      vibratoRateHz: vib.rateHz,
      vibratoDepthCents: vib.depthCents,
      clarity: round2(ev.clarity),
      spectralFlatness: round2(ev.flatness),
      confidence,
      flags,
      alignedToReference: Boolean(closestRef),
      referenceId: closestRef?.id,
      isSustained,
      legato,
      transitionIssue,
    });
  }

  onProgress(0.78);
  await yieldToUi();

  /* 6. Dense pitch trace (~30–60 points/sec: every 2nd 15 ms frame). */
  const sortedAudited = [...audited].sort((a, b) => a.timestampSec - b.timestampSec);
  const targetAt = (t: number): number | null => {
    let current: number | null = null;
    for (const n of sortedAudited) {
      if (t >= n.timestampSec - 0.02 && t <= n.endSec + 0.05) {
        current = n.targetMidi;
        break;
      }
      if (n.timestampSec - 0.02 > t) {
        // Between notes: hold the upcoming target for the next 250 ms.
        if (n.timestampSec - t < 0.25) current = n.targetMidi;
        break;
      }
    }
    return current;
  };
  const activeAudited = (t: number): AuditedNote | null => {
    for (const n of sortedAudited) {
      if (t >= n.timestampSec - 0.02 && t <= n.endSec + 0.03) return n;
    }
    return null;
  };
  const pitchTrace: PitchTracePoint[] = [];
  for (let fi = 0; fi < frames.length; fi += 2) {
    const f = frames[fi];
    const targetMidi = targetAt(f.t);
    const active = activeAudited(f.t);
    const target = active ? active.targetMidi : targetMidi;
    const midi = f.midi !== null && f.voiced ? round2(f.midi) : null;
    const centsError = midi !== null && target !== null ? round1((midi - target) * 100) : 0;
    pitchTrace.push({ timeSec: round2(f.t), midi, targetMidi: target, centsError });
  }

  /* 7. Summary metrics, low-confidence list, top-5 fixes. */
  const noteCount = sortedAudited.length;
  const avgTimingErrorMs = noteCount > 0
    ? round1(sortedAudited.reduce((s, n) => s + n.timingErrorMs, 0) / noteCount)
    : 0;
  const avgAbsTimingErrorMs = noteCount > 0
    ? round1(sortedAudited.reduce((s, n) => s + Math.abs(n.timingErrorMs), 0) / noteCount)
    : 0;
  const avgAbsPitchCents = noteCount > 0
    ? round1(sortedAudited.reduce((s, n) => s + Math.abs(n.pitchErrorCents), 0) / noteCount)
    : 0;
  const bendNotes = sortedAudited.filter((n) => n.expectedBend > 0 && n.bendPeakErrorCents !== null);
  const avgAbsBendErrorCents = bendNotes.length > 0
    ? round1(bendNotes.reduce((s, n) => s + Math.abs(n.bendPeakErrorCents ?? 0), 0) / bendNotes.length)
    : 0;
  const accuracyErrors = bendNotes.length > 0
    ? bendNotes.map((n) => Math.abs(n.bendPeakErrorCents ?? 0))
    : sortedAudited.map((n) => Math.abs(n.pitchErrorCents));
  const pitchBendAccuracyPct = accuracyErrors.length > 0
    ? clamp(Math.round(100 * (1 - accuracyErrors.reduce((s, v) => s + v, 0) / accuracyErrors.length / 100)), 0, 100)
    : 100;
  const noteClarityPct = noteCount > 0
    ? clamp(Math.round(100 * sortedAudited.reduce((s, n) => s + n.clarity, 0) / noteCount), 0, 100)
    : 0;
  const timingTightnessPct = clamp(Math.round(100 * (1 - avgAbsTimingErrorMs / 120)), 0, 100);

  const lowConfidence: LowConfidenceEntry[] = sortedAudited
    .filter((n) => n.confidence < 85)
    .map((n) => {
      const reasons: string[] = [];
      if (n.clarity < 0.78) reasons.push(`clarity ${n.clarity.toFixed(2)} below 0.78`);
      if (n.spectralFlatness > 0.26) reasons.push(`flatness ${n.spectralFlatness.toFixed(2)} above 0.26`);
      if (n.durationSec < 0.15) reasons.push(`short note (${(n.durationSec * 1000).toFixed(0)}ms)`);
      if (!n.alignedToReference) reasons.push('freestyle grid alignment only');
      if (reasons.length === 0) reasons.push('mixed low-scoring frames');
      return {
        noteId: n.id,
        timestampSec: n.timestampSec,
        bar: n.bar,
        string: n.string,
        fret: n.fret,
        noteName: n.noteName,
        confidence: n.confidence,
        reason: reasons.join('; '),
      };
    });

  const summary: AuditSummary = {
    noteCount,
    timingTightnessPct,
    pitchBendAccuracyPct,
    noteClarityPct,
    avgTimingErrorMs,
    avgAbsTimingErrorMs,
    avgAbsPitchCents,
    avgAbsBendErrorCents,
    lowConfidenceCount: lowConfidence.length,
  };

  const fixes = rankTopFiveFixes(sortedAudited, { bpm, preferFlats });

  onProgress(1);
  return {
    id: `audit-${Date.now()}`,
    title: options.title ?? reference?.title ?? 'Coach Take',
    createdAt: new Date().toISOString(),
    durationSec: round2(durationSec),
    bpm,
    stringsMidi,
    capo,
    tuningLabel,
    referenceTitle: reference?.title,
    noiseFloorRms: round2(noiseFloorRms * 1000) / 1000,
    calibratedGate: round2(calibratedGate * 1000) / 1000,
    notes: sortedAudited,
    lowConfidence,
    pitchTrace,
    fixes,
    summary,
  };
}

/* ------------------------------------------------------------------ */
/* 7-Day practice plan                                                 */
/* ------------------------------------------------------------------ */

export interface PlanDay {
  day: number;
  title: string;
  focus: string;
  barLabel: string;
  barStart: number;
  barEnd: number;
  loopStartSec: number;
  loopEndSec: number;
  startBpm: number;
  targetBpm: number;
  currentBpm: number;
  /** Clean reps in a row toward the 3-rep gate (0..3). */
  reps: number;
  durationMin: number;
  cue: string;
  fixId: string;
  kind: FixKind | 'comparison';
  filmingSpec?: string;
}

export interface PlanWarmup {
  durationMin: number;
  fretZoneLabel: string;
  steps: string[];
  cue: string;
}

export interface PracticePlan {
  id: string;
  createdAt: string;
  sourceTitle: string;
  bpm: number;
  totalBars: number;
  warmup: PlanWarmup;
  /** Days 1–6 loop cards. */
  days: PlanDay[];
  /** Day 7 side-by-side comparison take. */
  day7: PlanDay;
  fixes: FixItem[];
}

export interface BuildPlanOptions {
  createdAt?: string;
  totalBars?: number;
}

function fixCue(fix: FixItem): string {
  return fix.physicalFixCue;
}

export function buildSevenDayPlan(audit: TechniqueAudit, opts: BuildPlanOptions = {}): PracticePlan {
  const bpm = Math.max(30, Math.min(300, audit.bpm));
  const barSec = (4 * 60) / bpm;
  const startBpm = Math.max(30, Math.round(bpm * 0.6));
  const maxNoteBar = audit.notes.reduce((m, n) => Math.max(m, n.bar), 1);
  const estimatedBars = Math.max(1, Math.ceil(audit.durationSec / barSec));
  const totalBars = Math.max(1, opts.totalBars ?? Math.max(maxNoteBar, Math.min(estimatedBars, maxNoteBar + 2)));

  const positiveFrets = audit.notes.map((n) => n.fret).filter((f) => f > 0);
  const minFret = positiveFrets.length > 0 ? Math.min(...positiveFrets) : 0;
  const maxFret = positiveFrets.length > 0 ? Math.max(...positiveFrets) : Math.max(4, minFret + 4);
  const fretZoneLabel = `${minFret}–${maxFret}`;

  const fixes: FixItem[] = audit.fixes.length > 0
    ? audit.fixes
    : [
        {
          rank: 1,
          id: 'fix-consistency',
          kind: 'consistency',
          severity: 40,
          timestampSec: audit.notes[0]?.timestampSec ?? 0,
          bar: 1,
          label: 'Consistency · full take',
          whatHappened: `No single high-severity mechanical fault was detected across ${audit.notes.length} notes — build repeatable consistency across the take.`,
          rootCause: physicalCueFor('consistency', {}).cause,
          physicalFixCue: physicalCueFor('consistency', {}).cue,
        },
      ];

  const weakestKind = fixes[0].kind;
  const techniqueName: Record<string, string> = {
    'bend-flat': 'bend pitch accuracy',
    'bend-sharp': 'bend control',
    timing: 'attack timing',
    buzz: 'clean fretting pressure',
    vibrato: 'wrist vibrato',
    legato: 'legato evenness',
    pitch: 'note intonation',
    consistency: 'clean repetition',
  };
  const weakestLabel = techniqueName[weakestKind] ?? 'clean repetition';

  const warmup: PlanWarmup = {
    durationMin: 2,
    fretZoneLabel,
    steps: [
      `0:00–0:30 — Slow chromatic walk in frets ${fretZoneLabel}, one finger per fret, light pressure.`,
      `0:30–1:00 — Slow half/whole bends in the target box (${fixes[0].label}), checking each bend peak by ear.`,
      `1:00–1:30 — Wrist vibrato pulses on a sustained note in frets ${fretZoneLabel} (aim 5–6 Hz, 20¢+ depth).`,
      `1:30–2:00 — Hammer-on / pull-off pairs and clean single-note attacks at ${startBpm} BPM.`,
    ],
    cue: `Target zone: frets ${fretZoneLabel} · Weakest technique: ${weakestLabel}. Loose thumb, fingertips just behind the fret wire.`,
  };

  const makeDay = (dayNum: number, fix: FixItem, overrides: Partial<PlanDay> = {}): PlanDay => {
    const barStart = Math.max(1, Math.min(totalBars, fix.bar));
    const barEnd = Math.min(totalBars, Math.max(barStart, barStart + 1));
    const loopStartSec = round2((barStart - 1) * barSec);
    const loopEndSec = round2(barEnd * barSec);
    return {
      day: dayNum,
      title: `Day ${dayNum} — ${fix.label}`,
      focus: fix.whatHappened,
      barLabel: barStart === barEnd ? `Bar ${barStart}` : `Bars ${barStart}–${barEnd}`,
      barStart,
      barEnd,
      loopStartSec,
      loopEndSec,
      startBpm,
      targetBpm: bpm,
      currentBpm: startBpm,
      reps: 0,
      durationMin: 20,
      cue: fixCue(fix),
      fixId: fix.id,
      kind: fix.kind,
      ...overrides,
    };
  };

  const days: PlanDay[] = [];
  for (let d = 1; d <= 6; d++) {
    const fix = fixes[(d - 1) % fixes.length];
    const day = makeDay(d, fix);
    // Spread repeated fixes over consecutive problem bars.
    if (d > fixes.length) {
      const shift = Math.floor((d - 1) / fixes.length);
      const barStart = Math.max(1, Math.min(totalBars, fix.bar + shift));
      const barEnd = Math.min(totalBars, barStart + 1);
      day.barStart = barStart;
      day.barEnd = barEnd;
      day.barLabel = barStart === barEnd ? `Bar ${barStart}` : `Bars ${barStart}–${barEnd}`;
      day.loopStartSec = round2((barStart - 1) * barSec);
      day.loopEndSec = round2(barEnd * barSec);
    }
    days.push(day);
  }

  const day1 = days[0];
  const day7: PlanDay = {
    day: 7,
    title: 'Day 7 — Side-by-Side Comparison Take',
    focus: `Re-film ${day1.barLabel} at ${bpm} BPM and compare timing, bend cents and clarity against Day 1.`,
    barLabel: day1.barLabel,
    barStart: day1.barStart,
    barEnd: day1.barEnd,
    loopStartSec: day1.loopStartSec,
    loopEndSec: day1.loopEndSec,
    startBpm: day1.startBpm,
    targetBpm: bpm,
    currentBpm: bpm,
    reps: 0,
    durationMin: 20,
    cue: `Play ${day1.barLabel} 3 clean passes in a row at ${bpm} BPM with the exact same camera, lighting and guitar-to-backing balance as Day 1.`,
    fixId: 'day7-comparison',
    kind: 'comparison',
    filmingSpec: `Camera 2.5–3 ft at fret height · front lighting · full neck + picking hand in frame · 3:1 guitar-to-backing level · tuned to ${audit.tuningLabel} · 4-beat count-in · play ${day1.barLabel} at ${bpm} BPM (3 clean passes).`,
  };

  return {
    id: `plan-${audit.id}`,
    createdAt: opts.createdAt ?? new Date().toISOString(),
    sourceTitle: audit.title,
    bpm,
    totalBars,
    warmup,
    days,
    day7,
    fixes,
  };
}

/**
 * Record one clean repetition on a day's 3-clean-reps gate.
 * Only after 3 clean reps in a row does the day unlock the next +5% / +5 BPM
 * increment (capped at targetBpm); the rep counter then resets toward the next step.
 */
export function recordCleanRep(plan: PracticePlan, dayNumber: number): PracticePlan {
  const step = Math.max(1, Math.round(plan.bpm * 0.05));
  const advance = (day: PlanDay): PlanDay => {
    if (day.day !== dayNumber) return day;
    if (day.day === 7) return { ...day, reps: Math.min(3, day.reps + 1) };
    const nextReps = day.reps + 1;
    if (nextReps < 3) return { ...day, reps: nextReps };
    if (day.currentBpm < day.targetBpm) {
      return { ...day, currentBpm: Math.min(day.targetBpm, day.currentBpm + step), reps: 0 };
    }
    return { ...day, currentBpm: day.targetBpm, reps: 3 };
  };
  return {
    ...plan,
    days: plan.days.map(advance),
    day7: advance(plan.day7),
  };
}

export function resetDayReps(plan: PracticePlan, dayNumber: number): PracticePlan {
  return {
    ...plan,
    days: plan.days.map((d) => (d.day === dayNumber ? { ...d, reps: 0 } : d)),
    day7: plan.day7.day === dayNumber ? { ...plan.day7, reps: 0 } : plan.day7,
  };
}

export function serializePracticePlan(plan: PracticePlan): string {
  return JSON.stringify(plan);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isPlanDay(v: unknown): v is PlanDay {
  if (typeof v !== 'object' || v === null) return false;
  const d = v as Record<string, unknown>;
  return (
    isFiniteNum(d.day) &&
    typeof d.title === 'string' &&
    typeof d.barLabel === 'string' &&
    isFiniteNum(d.barStart) &&
    isFiniteNum(d.barEnd) &&
    isFiniteNum(d.loopStartSec) &&
    isFiniteNum(d.loopEndSec) &&
    isFiniteNum(d.startBpm) &&
    isFiniteNum(d.targetBpm) &&
    isFiniteNum(d.currentBpm) &&
    isFiniteNum(d.reps) &&
    typeof d.cue === 'string'
  );
}

export function parsePracticePlan(input: string | unknown): PracticePlan | null {
  let value: unknown = input;
  if (typeof input === 'string') {
    try {
      value = JSON.parse(input);
    } catch {
      return null;
    }
  }
  if (typeof value !== 'object' || value === null) return null;
  const p = value as Record<string, unknown>;
  if (
    typeof p.id !== 'string' ||
    !isFiniteNum(p.bpm) ||
    !isFiniteNum(p.totalBars) ||
    !Array.isArray(p.days) ||
    p.days.length === 0 ||
    !p.days.every(isPlanDay) ||
    !isPlanDay(p.day7) ||
    typeof p.warmup !== 'object' ||
    p.warmup === null ||
    !Array.isArray(p.fixes)
  ) {
    return null;
  }
  const w = p.warmup as Record<string, unknown>;
  if (!isFiniteNum(w.durationMin) || !Array.isArray(w.steps)) return null;
  return {
    id: p.id,
    createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
    sourceTitle: typeof p.sourceTitle === 'string' ? p.sourceTitle : 'Coach Take',
    bpm: p.bpm,
    totalBars: p.totalBars,
    warmup: {
      durationMin: w.durationMin,
      fretZoneLabel: typeof w.fretZoneLabel === 'string' ? w.fretZoneLabel : '0–12',
      steps: (w.steps as unknown[]).filter((s): s is string => typeof s === 'string'),
      cue: typeof w.cue === 'string' ? w.cue : '',
    },
    days: p.days as PlanDay[],
    day7: p.day7 as PlanDay,
    fixes: p.fixes as FixItem[],
  };
}

export const COACH_PLAN_STORAGE_KEY = 'fretlab_coach_plan';

/* ------------------------------------------------------------------ */
/* Day 1 vs Day 7 comparison                                           */
/* ------------------------------------------------------------------ */

export interface TakeDelta {
  timingGainMs: number;
  timingTightnessGainPct: number;
  centsGain: number;
  bendAccuracyGainPct: number;
  clarityGainPct: number;
  day1: AuditSummary;
  day7: AuditSummary;
}

/** Positive deltas always mean the Day 7 take improved over Day 1. */
export function computeTakeDelta(day1: TechniqueAudit, day7: TechniqueAudit): TakeDelta {
  return {
    timingGainMs: round1(day1.summary.avgAbsTimingErrorMs - day7.summary.avgAbsTimingErrorMs),
    timingTightnessGainPct: day7.summary.timingTightnessPct - day1.summary.timingTightnessPct,
    centsGain: round1(day1.summary.avgAbsPitchCents - day7.summary.avgAbsPitchCents),
    bendAccuracyGainPct: day7.summary.pitchBendAccuracyPct - day1.summary.pitchBendAccuracyPct,
    clarityGainPct: day7.summary.noteClarityPct - day1.summary.noteClarityPct,
    day1: day1.summary,
    day7: day7.summary,
  };
}

/* ------------------------------------------------------------------ */
/* Conversion + ASCII TAB                                              */
/* ------------------------------------------------------------------ */

export function auditedToStudyNotes(audit: TechniqueAudit): StudyNote[] {
  return audit.notes.map((n) => ({
    id: n.id,
    startSec: n.timestampSec,
    endSec: Math.max(n.timestampSec + 0.08, n.endSec),
    midi: n.targetMidi,
    baseMidi: n.baseMidi,
    stringIndex: n.string,
    fret: n.fret,
    bend: n.expectedBend,
    vibrato: n.vibratoDepthCents >= 15 || undefined,
    legato: n.legato,
    finger: n.finger,
    confidence: round2(n.confidence / 100),
  }));
}

const STRING_LABELS = ['E', 'B', 'G', 'D', 'A', 'E'];

/** Build a copyable bar-aligned ASCII TAB with tempo header from audited notes. */
export function formatAuditAsciiTab(notes: AuditedNote[], bpm: number, title = 'Coach Take'): string {
  const lines = [`${title}`, `BPM: ${bpm} · 4/4 · FretLab Coach Audit`, ''];
  if (notes.length === 0) {
    lines.push('(no notes detected)');
    return lines.join('\n');
  }
  const beatSec = 60 / bpm;
  const barSec = beatSec * 4;
  const byBar = new Map<number, AuditedNote[]>();
  for (const n of notes) {
    const list = byBar.get(n.bar) ?? [];
    list.push(n);
    byBar.set(n.bar, list);
  }
  const bars = [...byBar.keys()].sort((a, b) => a - b);
  const ROWS = 6;
  for (const bar of bars) {
    const barNotes = byBar.get(bar) ?? [];
    const grid: string[][] = Array.from({ length: ROWS }, () => new Array<string>(22).fill('-'));
    for (const n of barNotes) {
      const offset = Math.max(0, n.timestampSec - (bar - 1) * barSec);
      const sixteenth = clamp(Math.round((offset / barSec) * 16), 0, 15);
      const token = formatTabToken(auditedToStudyNotesSingle(n), null);
      for (let c = 0; c < token.length && sixteenth * 1 + c < 16; c++) {
        const col = 1 + sixteenth + c;
        if (col < grid[0].length) grid[ROWS - 1 - clamp(n.string, 0, 5)][col] = token[c];
      }
    }
    const barBlock: string[] = [];
    for (let r = 0; r < ROWS; r++) {
      const label = STRING_LABELS[r] ?? 'E';
      barBlock.push(`${label}|${grid[r].join('')}|`);
    }
    lines.push(`Bar ${bar}`, ...barBlock, '');
  }
  return lines.join('\n');
}

function auditedToStudyNotesSingle(n: AuditedNote): StudyNote {
  return {
    id: n.id,
    startSec: n.timestampSec,
    endSec: Math.max(n.timestampSec + 0.08, n.endSec),
    midi: n.targetMidi,
    baseMidi: n.baseMidi,
    stringIndex: n.string,
    fret: n.fret,
    bend: n.expectedBend,
    vibrato: n.vibratoDepthCents >= 15 || undefined,
    legato: n.legato,
  };
}

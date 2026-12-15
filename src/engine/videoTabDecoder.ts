/**
 * Real local Audio/Video -> Guitar TAB decoder.
 *
 * Pure TypeScript, 100% offline:
 * 1. Band-pass focus (75 Hz – 1400 Hz) + McLeod NSDF sliding-window pitch
 *    tracking (~20 ms hop, ~58 ms window) on decimated audio.
 * 2. First-difference onset segmentation into note events.
 * 3. Continuous pitch-contour technique detection: half/whole-step bends
 *    (+ release), vibrato, slide-ins, and same-string hammer-ons/pull-offs.
 * 4. Viterbi / dynamic-programming fretboard path optimizer that minimizes
 *    hand jumps and keeps phrases in clean 4–5 fret boxes.
 * 5. Combined harmony pass via `trackAnalyzer.ts` (8192-pt FFT chromagram,
 *    Krumhansl key, onset BPM) then phrase boxes, CAGED shapes, chords,
 *    fingerings and coaching via `coaching.ts`.
 *
 * Chunked async with progress + AbortSignal so multi-minute songs never
 * freeze the UI.
 */
import { mod12, noteName, parseChordSymbol, shouldUseFlats, TUNING_PRESETS } from './theory';
import { analyzeTrackPcm, type ChordSegment, type TrackAnalysis } from './trackAnalyzer';
import {
  computeBoxInfo,
  organizeStudy,
  shapeForSoundingChord,
  shortTuningLabel,
} from './coaching';
import type {
  BendSemitones,
  StudyDocument,
  StudyNote,
} from './studyTypes';

export interface AudioBufferLike {
  sampleRate: number;
  numberOfChannels: number;
  length: number;
  duration?: number;
  getChannelData(channel: number): Float32Array;
}

export interface DecodeTabOptions {
  title?: string;
  subtitle?: string;
  tuningId?: string;
  tuningLabel?: string;
  stringsMidi?: number[];
  capo?: number;
  maxFret?: number;
  /** Default true: run trackAnalyzer for chords/key/BPM (needs ≥1s audio). */
  analyzeHarmony?: boolean;
  /** 'isolated-guitar' decodes notes + TAB + chords; 'full-band-mix' extracts chords/key/BPM cleanly without polyphonic fret guessing. */
  mode?: 'isolated-guitar' | 'full-band-mix';
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

export interface FretPosition {
  stringIndex: number;
  fret: number;
}

/* ------------------------------------------------------------------ */
/* DSP helpers                                                         */
/* ------------------------------------------------------------------ */

function abortError(): Error {
  const err = new Error('Decoding cancelled');
  err.name = 'AbortError';
  return err;
}

function assertNotAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw abortError();
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/** RBJ biquad applied in place over a mono signal (Direct Form I). */
function applyBiquad(samples: Float32Array, sampleRate: number, type: 'highpass' | 'lowpass', freqHz: number, q = 0.7071) {
  const w0 = (2 * Math.PI * Math.min(freqHz, sampleRate * 0.45)) / sampleRate;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  let b0: number, b1: number, b2: number;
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

/**
 * Sliding-window McLeod NSDF pitch estimate on a decimated frame.
 * Returns fractional MIDI, clarity and RMS, or null when unvoiced.
 */
export function nsdfPitchFrame(
  buffer: Float32Array,
  start: number,
  length: number,
  sampleRate: number,
  rmsThreshold: number,
  minHz = 75,
  maxHz = 1400,
): { freq: number; midi: number; clarity: number; rms: number } | null {
  let energy = 0;
  for (let i = 0; i < length; i++) {
    const v = buffer[start + i];
    if (v !== undefined) energy += v * v;
  }
  const rms = Math.sqrt(energy / Math.max(1, length));
  if (rms < rmsThreshold) return null;

  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(length - 32, Math.ceil(sampleRate / minHz));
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
  if (peaks.length === 0 || maxVal < 0.84) return null;
  const chosen = peaks.find((p) => p.val >= maxVal * 0.88) ?? peaks[0];
  if (chosen.val < 0.84) return null;
  const tau = chosen.tau;
  const y1 = nsdf[tau - 1] ?? 0;
  const y2 = nsdf[tau];
  const y3 = nsdf[tau + 1] ?? 0;
  const denom = y1 - 2 * y2 + y3;
  const shift = Math.abs(denom) > 1e-9 ? (0.5 * (y1 - y3)) / denom : 0;
  const refined = tau + Math.max(-0.5, Math.min(0.5, shift));
  const freq = sampleRate / refined;
  if (freq < minHz * 0.92 || freq > maxHz * 1.08) return null;
  const midi = 69 + 12 * Math.log2(freq / 440);
  return { freq, midi, clarity: chosen.val, rms };
}

interface PitchFrame {
  t: number;
  midi: number;
  clarity: number;
  rms: number;
  voiced: boolean;
}

interface RawEvent {
  startSec: number;
  endSec: number;
  baseMidi: number;
  targetMidi: number;
  bend: BendSemitones;
  bendRelease: boolean;
  vibrato: boolean;
  slide?: '/' | '\\';
  confidence: number;
  firstRms: number;
  lastRms: number;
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

const HOP_SEC = 0.02;

function extractEvents(frames: PitchFrame[], hopSec: number): RawEvent[] {
  const events: RawEvent[] = [];
  let cur: PitchFrame[] | null = null;
  let lastVoicedT = 0;

  const finalize = () => {
    if (!cur || cur.length === 0) return;
    const fr = cur;
    cur = null;
    if (fr.length < 3) return;
    const durationSec = fr[fr.length - 1].t - fr[0].t + hopSec;
    if (durationSec < 0.11) return;

    const midis = fr.map((f) => f.midi);
    const smooth = movingAverage(midis, 1);
    const headCount = Math.max(1, Math.min(3, Math.ceil(fr.length * 0.3)));
    const headMidi = median(midis.slice(0, headCount));
    const peak = Math.max(...smooth);
    const tailCount = Math.max(1, Math.min(3, Math.ceil(fr.length * 0.25)));
    const tailMidi = median(midis.slice(fr.length - tailCount));
    const overallMedian = median(midis);

    let riseIdx = -1;
    for (let i = 0; i < smooth.length; i++) {
      if (smooth[i] >= headMidi + 0.45) {
        riseIdx = i;
        break;
      }
    }
    const riseStartTime = riseIdx >= 0 ? fr[riseIdx].t - fr[0].t : Number.POSITIVE_INFINITY;
    const rise = peak - headMidi;

    let bend: BendSemitones = 0;
    let bendRelease = false;
    if (rise >= 0.65 && rise <= 2.5 && durationSec >= 0.12 && riseIdx > 0 && riseStartTime >= 0.04) {
      bend = rise >= 1.45 ? 2 : 1;
      bendRelease = tailMidi - headMidi < bend * 0.45;
    }

    let slide: '/' | '\\' | undefined;
    let baseMidiFloat = bend > 0 ? headMidi : overallMedian;
    if (bend === 0) {
      const startMidi = median(midis.slice(0, Math.min(2, fr.length)));
      const endMidi = median(midis.slice(Math.max(0, fr.length - 3)));
      const glide = endMidi - startMidi;
      const earlyRise = riseIdx >= 0 && fr[Math.min(riseIdx, fr.length - 1)].t - fr[0].t < 0.06;
      if (glide >= 1.5 && glide <= 9 && durationSec >= 0.14 && earlyRise) {
        slide = '/';
        baseMidiFloat = endMidi;
      }
    }

    // Vibrato: moving-average detrended pitch oscillation (4–8 Hz, ≥25 cents).
    let vibrato = false;
    if (fr.length >= 8 && durationSec >= 0.2) {
      const det: number[] = [];
      const half = Math.max(2, Math.round(0.12 / hopSec));
      for (let i = 0; i < midis.length; i++) {
        const a = Math.max(0, i - half);
        const b = Math.min(midis.length, i + half + 1);
        let sum = 0;
        for (let j = a; j < b; j++) sum += midis[j];
        det.push(midis[i] - sum / (b - a));
      }
      const maxD = Math.max(...det);
      const minD = Math.min(...det);
      const depth = (maxD - minD) / 2;
      let crossings = 0;
      let lastSign = 0;
      for (const d of det) {
        const sign = d > 0.04 ? 1 : d < -0.04 ? -1 : 0;
        if (sign !== 0) {
          if (lastSign !== 0 && sign !== lastSign) crossings += 1;
          lastSign = sign;
        }
      }
      if (depth >= 0.22 && crossings >= 2) vibrato = true;
    }

    const baseMidi = Math.round(baseMidiFloat);
    const targetMidi = bend > 0 ? baseMidi + bend : baseMidi;
    const confidence = fr.reduce((sum, f) => sum + f.clarity, 0) / fr.length;
    if (confidence < 0.84) return;
    const firstRms = (fr[0].rms + (fr[1]?.rms ?? fr[0].rms)) / 2;
    const lastRms = (fr[fr.length - 1].rms + (fr[fr.length - 2]?.rms ?? fr[fr.length - 1].rms)) / 2;

    events.push({
      startSec: fr[0].t,
      endSec: Math.min(fr[fr.length - 1].t + hopSec, fr[fr.length - 1].t + hopSec),
      baseMidi,
      targetMidi,
      bend,
      bendRelease,
      vibrato,
      slide,
      confidence,
      firstRms,
      lastRms,
    });
  };

  for (const f of frames) {
    if (!f.voiced) {
      if (cur && f.t - lastVoicedT > 0.075) finalize();
      continue;
    }
    if (!cur) {
      cur = [f];
      lastVoicedT = f.t;
      continue;
    }
    const prev = cur[cur.length - 1];
    const sinceStart = f.t - cur[0].t;
    const jump = Math.abs(f.midi - prev.midi);
    const energySpike = f.rms - prev.rms;
    const relSpike = energySpike / Math.max(prev.rms, 1e-4);
    const baseSoFar = median(cur.map((x) => x.midi));
    const shifted = Math.abs(f.midi - baseSoFar);
    const isNew =
      sinceStart > 0.05 &&
      (jump > 0.9 ||
        (relSpike > 0.3 && energySpike > 0.006 && shifted > 0.35) ||
        (relSpike > 0.6 && energySpike > 0.012 && sinceStart > 0.085));
    if (isNew) {
      finalize();
      cur = [f];
      lastVoicedT = f.t;
    } else {
      cur.push(f);
      lastVoicedT = f.t;
    }
  }
  finalize();
  // Merge jitter micro-splits on the same pitch separated by <= 80 ms
  const merged: RawEvent[] = [];
  for (const ev of events) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.baseMidi === ev.baseMidi &&
      prev.bend === 0 &&
      ev.bend === 0 &&
      !ev.slide &&
      ev.startSec - prev.endSec <= 0.08
    ) {
      prev.endSec = Math.max(prev.endSec, ev.endSec);
      prev.vibrato = prev.vibrato || ev.vibrato;
      prev.confidence = (prev.confidence + ev.confidence) / 2;
      prev.lastRms = ev.lastRms;
    } else {
      merged.push(ev);
    }
  }
  return merged;
}

/* ------------------------------------------------------------------ */
/* Viterbi / DP fretboard path optimizer                               */
/* ------------------------------------------------------------------ */

/**
 * Map a MIDI note sequence onto the active tuning with a Viterbi / DP path
 * that minimizes hand jumps, open-string awkwardness and box breaks.
 */
export function optimizeFretPath(
  midis: number[],
  stringsMidi: number[],
  capo = 0,
  maxFret = 24,
): FretPosition[] {
  if (midis.length === 0 || stringsMidi.length === 0) return [];
  const candidatesList: FretPosition[][] = midis.map((midi) => {
    const candidates: FretPosition[] = [];
    for (let s = 0; s < stringsMidi.length; s++) {
      const fret = midi - (stringsMidi[s] + capo);
      if (fret >= 0 && fret <= maxFret) {
        candidates.push({ stringIndex: s, fret });
      }
    }
    if (candidates.length === 0) {
      // Out of neck range: clamp to the nearest playable position.
      let best: FretPosition = { stringIndex: stringsMidi.length - 1, fret: maxFret };
      let bestErr = Number.POSITIVE_INFINITY;
      for (let s = 0; s < stringsMidi.length; s++) {
        const raw = midi - (stringsMidi[s] + capo);
        const fret = Math.max(0, Math.min(maxFret, raw));
        const err = Math.abs(raw - fret) + 0.05 * s;
        if (err < bestErr) {
          bestErr = err;
          best = { stringIndex: s, fret };
        }
      }
      candidates.push(best);
    }
    return candidates;
  });

  interface Node extends FretPosition {
    cost: number;
    prev: Node | null;
  }
  const baseCost = (c: FretPosition, isFirst: boolean): number => {
    let cost = c.fret === 0 ? 0.45 : c.fret * 0.02;
    if (c.fret > 18) cost += (c.fret - 18) * 0.03;
    if (!isFirst && c.fret === 0) cost += 0.1;
    return cost;
  };

  let layer: Node[] = candidatesList[0].map((c) => ({
    ...c,
    cost: baseCost(c, true),
    prev: null,
  }));

  for (let i = 1; i < candidatesList.length; i++) {
    const next: Node[] = [];
    for (const c of candidatesList[i]) {
      let bestCost = Number.POSITIVE_INFINITY;
      let bestPrev: Node | null = null;
      for (const p of layer) {
        const jump = Math.abs(c.fret - p.fret);
        let trans = jump <= 4 ? jump * 0.4 : 1.6 + (jump - 4) * 1.5;
        trans += Math.abs(c.stringIndex - p.stringIndex) * 0.18;
        if (c.fret === 0 && p.fret > 5) trans += 1.2;
        if (p.fret === 0 && c.fret > 5) trans += 0.5;
        trans += baseCost(c, false);
        const total = p.cost + trans;
        if (total < bestCost) {
          bestCost = total;
          bestPrev = p;
        }
      }
      next.push({ ...c, cost: bestCost, prev: bestPrev });
    }
    layer = next;
  }

  let bestNode = layer[0];
  for (const node of layer) if (node.cost < bestNode.cost) bestNode = node;
  const path: FretPosition[] = [];
  let cursor: Node | null = bestNode;
  while (cursor) {
    path.push({ stringIndex: cursor.stringIndex, fret: cursor.fret });
    cursor = cursor.prev;
  }
  path.reverse();
  return path;
}

/* ------------------------------------------------------------------ */
/* Fallback key estimation                                             */
/* ------------------------------------------------------------------ */

function fallbackKey(events: RawEvent[]): { rootPc: number; isMinor: boolean } {
  const weights = new Array<number>(12).fill(0);
  for (const ev of events) {
    weights[mod12(ev.baseMidi)] += Math.max(0.1, ev.endSec - ev.startSec);
  }
  let rootPc = 0;
  let best = -1;
  for (let pc = 0; pc < 12; pc++) {
    if (weights[pc] > best) {
      best = weights[pc];
      rootPc = pc;
    }
  }
  const minorThird = weights[mod12(rootPc + 3)];
  const majorThird = weights[mod12(rootPc + 4)];
  return { rootPc, isMinor: minorThird > majorThird };
}

/* ------------------------------------------------------------------ */
/* Main decoder                                                        */
/* ------------------------------------------------------------------ */

export async function decodeAudioBufferToTab(
  buffer: AudioBufferLike,
  options: DecodeTabOptions = {},
): Promise<StudyDocument> {
  assertNotAborted(options.signal);
  if (!buffer || buffer.numberOfChannels < 1 || buffer.length < 64) {
    throw new RangeError('Audio buffer is empty.');
  }
  const sampleRate = buffer.sampleRate;
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new RangeError('Invalid audio sample rate.');
  }
  const durationSec = buffer.length / sampleRate;
  const stringsMidi = options.stringsMidi ? [...options.stringsMidi] : [...TUNING_PRESETS[0].stringsMidi];
  const capo = options.capo ?? 0;
  const maxFret = options.maxFret ?? 24;
  const tuningId = options.tuningId ?? 'standard';
  const tuningLabel = options.tuningLabel ?? shortTuningLabel(tuningId);
  const title = options.title ?? 'Decoded Track';
  const onProgress = options.onProgress ?? (() => undefined);
  const signal = options.signal;

  const decodeMode = options.mode ?? 'isolated-guitar';
  let events: RawEvent[] = [];
  let rawNotes: StudyNote[] = [];

  if (decodeMode === 'isolated-guitar') {
    // 1. Mix to mono.
    const mono = new Float32Array(buffer.length);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const ch = buffer.getChannelData(c);
      for (let i = 0; i < buffer.length; i++) mono[i] += ch[i] / buffer.numberOfChannels;
    }
    onProgress(0.02);

    // 2. Band-pass focus 75 Hz – 1400 Hz, then decimate to ~8.8 kHz.
    applyBiquad(mono, sampleRate, 'highpass', 75, 0.7071);
    applyBiquad(mono, sampleRate, 'lowpass', 1400, 0.7071);
    const decimation = Math.max(1, Math.floor(sampleRate / 8820));
    const srDec = sampleRate / decimation;
    const decimated = new Float32Array(Math.floor(mono.length / decimation));
    for (let i = 0; i < decimated.length; i++) {
      decimated[i] = mono[i * decimation];
    }

    const WIN = 512;
    const hop = Math.max(1, Math.round(HOP_SEC * srDec));
    const hopSec = hop / srDec;
    let globalEnergy = 0;
    for (let i = 0; i < mono.length; i += 7) globalEnergy += mono[i] * mono[i];
    const globalRms = Math.sqrt(globalEnergy / Math.max(1, Math.ceil(mono.length / 7)));
    const rmsThreshold = Math.max(0.006, globalRms * 0.14);

    // 3. Sliding-window McLeod NSDF pitch frames.
    const frames: PitchFrame[] = [];
    const frameStarts: number[] = [];
    for (let s = 0; s + WIN <= decimated.length; s += hop) frameStarts.push(s);
    for (let fi = 0; fi < frameStarts.length; fi++) {
      if (fi % 64 === 63) {
        assertNotAborted(signal);
        onProgress(0.02 + (fi / Math.max(1, frameStarts.length)) * 0.68);
        await yieldToUi();
      }
      const start = frameStarts[fi];
      const pitch = nsdfPitchFrame(decimated, start, WIN, srDec, rmsThreshold, 75, 1400);
      const t = (start + WIN / 2) / srDec;
      if (pitch) {
        frames.push({ t, midi: pitch.midi, clarity: pitch.clarity, rms: pitch.rms, voiced: true });
      } else {
        frames.push({ t, midi: 0, clarity: 0, rms: 0, voiced: false });
      }
    }
    assertNotAborted(signal);
    onProgress(0.72);
    await yieldToUi();

    // 4. Onset segmentation + continuous contour technique detection.
    events = extractEvents(frames, hopSec);

    // 5. Fretboard path optimization (base/fretted MIDI).
    const path = optimizeFretPath(events.map((e) => e.baseMidi), stringsMidi, capo, maxFret);

    rawNotes = events.map((ev, i) => ({
      id: `decoded-${i}`,
      startSec: Math.max(0, Math.round(ev.startSec * 1000) / 1000),
      endSec: Math.min(durationSec, Math.max(ev.startSec + 0.11, Math.round(ev.endSec * 1000) / 1000)),
      midi: ev.targetMidi,
      baseMidi: ev.baseMidi,
      stringIndex: path[i]?.stringIndex ?? 0,
      fret: path[i]?.fret ?? 0,
      bend: ev.bend,
      bendRelease: ev.bendRelease || undefined,
      vibrato: ev.vibrato || undefined,
      slide: ev.slide,
      confidence: Math.round(ev.confidence * 100) / 100,
    }));

    // Legato detection: rapid (≤180ms onset-to-onset) same-string pitch steps
    for (let i = 1; i < rawNotes.length; i++) {
      const prev = rawNotes[i - 1];
      const cur = rawNotes[i];
      const prevEv = events[i - 1];
      const curEv = events[i];
      const gap = cur.startSec - prev.endSec;
      const onsetDelta = cur.startSec - prev.startSec;
      const step = cur.baseMidi - prev.midi;
      const lowTransient = curEv.firstRms <= prevEv.lastRms * 1.2 + 0.008;
      if (
        onsetDelta > 0 &&
        onsetDelta <= 0.18 &&
        gap >= -0.03 &&
        gap <= 0.05 &&
        cur.stringIndex === prev.stringIndex &&
        cur.bend === 0 &&
        !cur.slide &&
        Math.abs(step) >= 1 &&
        Math.abs(step) <= 4 &&
        lowTransient
      ) {
        cur.legato = step > 0 ? 'h' : 'p';
      }
    }
  } else {
    onProgress(0.45);
    await yieldToUi();
  }

  assertNotAborted(signal);
  onProgress(0.76);

  // 6. Harmony & structure pass with trackAnalyzer (chunked, cancellable).
  let analysis: TrackAnalysis | null = null;
  if (options.analyzeHarmony !== false && durationSec >= 1) {
    try {
      const channels: Float32Array[] = [];
      for (let c = 0; c < buffer.numberOfChannels; c++) {
        channels.push(Float32Array.from(buffer.getChannelData(c)));
      }
      analysis = await analyzeTrackPcm(channels, sampleRate, {
        signal,
        onProgress: (p) => onProgress(0.76 + Math.max(0, Math.min(1, p)) * 0.2),
      });
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw error;
      analysis = null;
    }
  }
  assertNotAborted(signal);
  onProgress(0.97);
  await yieldToUi();

  const preferFlatsFromKey = analysis ? shouldUseFlats(analysis.keyRootPc, analysis.keyIsMinor) : false;
  let rootPc: number;
  let isMinor: boolean;
  let keyName: string;
  if (analysis) {
    rootPc = analysis.keyRootPc;
    isMinor = analysis.keyIsMinor;
    keyName = analysis.keyName;
  } else {
    const fallback = fallbackKey(events);
    rootPc = fallback.rootPc;
    isMinor = fallback.isMinor;
    keyName = `${noteName(rootPc, shouldUseFlats(rootPc, isMinor))} ${isMinor ? 'minor' : 'major'}`;
  }
  const bpm = analysis && analysis.bpm >= 40 ? analysis.bpm : 100;

  const chords: ChordSegment[] = analysis && analysis.chords.length > 0
    ? analysis.chords
    : [{
        chord: `${noteName(rootPc, preferFlatsFromKey || shouldUseFlats(rootPc, isMinor))}${isMinor ? 'm' : ''}`,
        startSec: 0,
        endSec: durationSec,
        confidence: 40,
      }];

  // 7. Organize phrases, boxes, shapes, fingerings, and coaching.
  const { notes, phrases } = organizeStudy(rawNotes, {
    stringsMidi,
    capo,
    rootPc,
    isMinor,
    tuningLabel,
    chords,
    totalDurationSec: durationSec,
    preferFlats: preferFlatsFromKey || shouldUseFlats(rootPc, isMinor),
    bpm,
  });
  rawNotes = notes;

  // Ensure every phrase has a valid shape for its first chord.
  for (const phrase of phrases) {
    if (!phrase.shape) {
      const parsed = parseChordSymbol(phrase.chord);
      if (parsed) {
        phrase.shape = shapeForSoundingChord(parsed.rootPc, stringsMidi, capo, phrase.box * 4).shape;
      }
    }
  }

  // Extra hint: clamp box fallback for very short clips with no phrases.
  void computeBoxInfo;
  onProgress(1);

  return {
    id: `study-${Date.now()}`,
    title,
    subtitle: options.subtitle,
    sourceKind: 'decoded',
    durationSec,
    bpm,
    tuningId,
    tuningLabel,
    stringsMidi,
    capo,
    keyRootPc: rootPc,
    keyIsMinor: isMinor,
    keyName,
    scaleId: isMinor ? 'natural-minor' : 'major',
    chords,
    notes: rawNotes,
    phrases,
    callouts: [],
  };
}

/**
 * Offline track analyzer: scans decoded PCM with sliding 8192-point FFT
 * chromagrams (reusing the live room's chord matcher + smoothing feedback),
 * onset energy-flux BPM estimation, and Krumhansl key-profile correlation.
 * Runs in chunked async slices with progress + cancellation so long tracks
 * never freeze the UI. 100% local — no network, no external models.
 */
import { analyzeChromagram } from './audioDetection';
import { noteName } from './theory';

export interface ChordSegment {
  chord: string;
  startSec: number;
  endSec: number;
  confidence: number;
}

export interface TrackAnalysis {
  bpm: number;
  bpmConfidence: number;
  keyRootPc: number;
  keyIsMinor: boolean;
  keyName: string;
  keyConfidence: number;
  chords: ChordSegment[];
  durationSec: number;
}

export interface TrackAnalyzeOptions {
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

const FFT_SIZE = 8192;
const HOP = 4096;

function assertNotAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Track analysis cancelled', 'AbortError');
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Iterative radix-2 FFT magnitudes for a power-of-two real input. */
function fftMagnitudes(real: Float32Array): Float64Array {
  const n = real.length;
  const re = Float64Array.from(real);
  const im = new Float64Array(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cwr = 1;
      let cwi = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * cwr - im[i + k + len / 2] * cwi;
        const vi = re[i + k + len / 2] * cwi + im[i + k + len / 2] * cwr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
        const nwr = cwr * wr - cwi * wi;
        cwi = cwr * wi + cwi * wr;
        cwr = nwr;
      }
    }
  }
  const mags = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) mags[i] = Math.hypot(re[i], im[i]);
  return mags;
}

/** Windowed FFT -> analyser-style byte bins (relative dB over a 60 dB range). */
function windowToBytes(mono: Float32Array, start: number, sampleRate: number): Uint8Array {
  const frame = new Float32Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) {
    const idx = start + i;
    const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1));
    frame[i] = (idx < mono.length ? mono[idx] : 0) * win;
  }
  const mags = fftMagnitudes(frame);
  let peak = 0;
  for (const m of mags) peak = Math.max(peak, m);
  const bins = new Uint8Array(FFT_SIZE / 2);
  if (peak <= 0) return bins;
  for (let i = 0; i < bins.length; i++) {
    const relDb = mags[i] > 0 ? 20 * Math.log10(mags[i] / peak) : -120;
    bins[i] = Math.max(0, Math.min(255, Math.round(((relDb + 60) / 60) * 255)));
  }
  void sampleRate;
  return bins;
}

/** Onset energy-flux autocorrelation -> BPM (40..240) with confidence 0..99. */
function estimateBpmFromOnsets(mono: Float32Array, sampleRate: number): { bpm: number; confidence: number } {
  const frame = 512;
  const frameCount = Math.floor(mono.length / frame);
  if (frameCount < 32) return { bpm: 0, confidence: 0 };
  // First-difference pre-emphasis: transient onsets (kicks/hats/attacks)
  // dominate the flux while sustained chord tones are suppressed, which
  // keeps the true beat lag dominant in the autocorrelation.
  const flux = new Float64Array(frameCount);
  let prevRms = 0;
  for (let f = 0; f < frameCount; f++) {
    let sum = 0;
    const base = f * frame;
    for (let i = 0; i < frame; i++) {
      const idx = base + i;
      const v = idx > 0 ? mono[idx] - mono[idx - 1] : 0;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / frame);
    flux[f] = Math.max(0, rms - prevRms);
    prevRms = rms;
  }
  const mean = flux.reduce((a, b) => a + b, 0) / frameCount;
  for (let f = 0; f < frameCount; f++) flux[f] -= mean;

  const fps = sampleRate / frame;
  const minLag = Math.max(2, Math.round((60 / 240) * fps));
  const maxLag = Math.min(frameCount - 2, Math.round((60 / 40) * fps));
  if (maxLag <= minLag) return { bpm: 0, confidence: 0 };

  let lag0 = 0;
  for (const v of flux) lag0 += v * v;
  if (lag0 <= 0) return { bpm: 0, confidence: 0 };

  let bestLag = minLag;
  let bestScore = -Infinity;
  const scores = new Float64Array(maxLag + 1);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let acc = 0;
    for (let f = 0; f + lag < frameCount; f++) acc += flux[f] * flux[f + lag];
    scores[lag] = acc / lag0;
    if (scores[lag] > bestScore) {
      bestScore = scores[lag];
      bestLag = lag;
    }
  }
  // Argmax lag wins; multiples of the true period correlate almost as
  // strongly, so no octave preference heuristics are applied on top.
  let refined = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const left = scores[bestLag - 1];
    const center = scores[bestLag];
    const right = scores[bestLag + 1];
    const denom = left - 2 * center + right;
    const shift = Math.abs(denom) > 1e-12 ? 0.5 * (left - right) / denom : 0;
    refined = bestLag + Math.max(-0.5, Math.min(0.5, shift));
  }
  const bpm = Math.round((60 / refined) * fps);
  const confidence = Math.max(0, Math.min(99, Math.round(bestScore * 100)));
  return { bpm: Math.max(40, Math.min(240, bpm)), confidence };
}

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.52, 2.28, 2.45];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function pearson(a: number[], b: number[]): number {
  const meanA = a.reduce((s, v) => s + v, 0) / a.length;
  const meanB = b.reduce((s, v) => s + v, 0) / b.length;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < a.length; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  return denA > 0 && denB > 0 ? num / Math.sqrt(denA * denB) : 0;
}

function estimateKey(chromaSum: number[]): { rootPc: number; isMinor: boolean; confidence: number } {
  let best = { rootPc: 0, isMinor: false, score: -Infinity };
  let second = -Infinity;
  for (let root = 0; root < 12; root++) {
    for (const isMinor of [false, true]) {
      const profile = isMinor ? MINOR_PROFILE : MAJOR_PROFILE;
      const rotated = profile.map((_, i) => profile[(i - root + 12) % 12]);
      const score = pearson(chromaSum, rotated);
      if (score > best.score) {
        second = best.score;
        best = { rootPc: root, isMinor, score };
      } else if (score > second) {
        second = score;
      }
    }
  }
  const margin = Math.max(0, best.score - (second === -Infinity ? 0 : second));
  const confidence = Math.max(5, Math.min(99, Math.round(best.score * 70 + margin * 60)));
  return { rootPc: best.rootPc, isMinor: best.isMinor, confidence };
}

/** Full offline analysis of decoded PCM channels. */
export async function analyzeTrackPcm(
  channels: Float32Array[],
  sampleRate: number,
  options: TrackAnalyzeOptions = {},
): Promise<TrackAnalysis> {
  assertNotAborted(options.signal);
  if (channels.length === 0 || channels[0].length === 0) {
    throw new RangeError('Audio track is empty.');
  }
  const inLen = channels[0].length;
  for (const ch of channels) {
    if (ch.length !== inLen) throw new RangeError('All channels must have equal length');
  }
  const durationSec = inLen / sampleRate;
  if (durationSec < 1) throw new RangeError('Track is too short to analyze (needs at least 1 second).');

  const mono = new Float32Array(inLen);
  for (const ch of channels) {
    for (let i = 0; i < inLen; i++) mono[i] += ch[i] / channels.length;
  }

  const starts: number[] = [];
  for (let s = 0; s + FFT_SIZE <= inLen; s += HOP) starts.push(s);
  if (starts.length === 0) starts.push(0);

  let smoothed = new Array<number>(12).fill(0);
  const chromaSum = new Array<number>(12).fill(0);
  const windowChords: ({ chord: string; confidence: number } | null)[] = [];

  for (let w = 0; w < starts.length; w++) {
    assertNotAborted(options.signal);
    const bins = windowToBytes(mono, starts[w], sampleRate);
    const result = analyzeChromagram(bins, sampleRate, FFT_SIZE, smoothed, false);
    smoothed = result.nextChroma;
    const peak = Math.max(...smoothed, 1e-9);
    for (let pc = 0; pc < 12; pc++) chromaSum[pc] += smoothed[pc] / peak;
    windowChords.push(result.match ? { chord: result.match.chord, confidence: result.match.confidence } : null);
    if (w % 8 === 7) {
      options.onProgress?.(w / starts.length);
      await yieldToUi();
    }
  }

  // Segment consecutive equal chord names; merge sub-0.35s blips into neighbors.
  const rawSegments: ChordSegment[] = [];
  for (let w = 0; w < windowChords.length; w++) {
    const entry = windowChords[w];
    const startSec = starts[w] / sampleRate;
    const endSec = Math.min(durationSec, (starts[w] + FFT_SIZE) / sampleRate);
    if (!entry) continue;
    const last = rawSegments[rawSegments.length - 1];
    if (last && last.chord === entry.chord && Math.abs(last.endSec - startSec) < HOP / sampleRate * 1.5) {
      last.endSec = endSec;
      last.confidence = Math.round((last.confidence + entry.confidence) / 2);
    } else {
      rawSegments.push({ chord: entry.chord, startSec, endSec, confidence: entry.confidence });
    }
  }
  const chords: ChordSegment[] = [];
  for (const seg of rawSegments) {
    const prev = chords[chords.length - 1];
    if (prev && seg.endSec - seg.startSec < 0.35) {
      prev.endSec = seg.endSec;
    } else {
      chords.push({ ...seg });
    }
  }

  const { bpm, confidence: bpmConfidence } = estimateBpmFromOnsets(mono, sampleRate);
  const key = estimateKey(chromaSum);
  options.onProgress?.(1);

  return {
    bpm,
    bpmConfidence,
    keyRootPc: key.rootPc,
    keyIsMinor: key.isMinor,
    keyName: `${noteName(key.rootPc, false)} ${key.isMinor ? 'minor' : 'major'}`,
    keyConfidence: key.confidence,
    chords,
    durationSec,
  };
}

import { mod12, noteName } from './theory';
import { median } from './audioDsp';

export interface ChordMatchResult {
  chord: string;
  rootPc: number;
  bassPc: number;
  intervals: number[];
  confidence: number;
  activePcs: number[];
}

export const CHORD_TEMPLATES: { suffix: string; ivs: number[]; bias: number }[] = [
  { suffix: '', ivs: [0, 4, 7], bias: 1.05 },
  { suffix: 'm', ivs: [0, 3, 7], bias: 1.05 },
  { suffix: '5', ivs: [0, 7], bias: 0.9 },
  { suffix: '7', ivs: [0, 4, 7, 10], bias: 1.0 },
  { suffix: 'm7', ivs: [0, 3, 7, 10], bias: 1.0 },
  { suffix: 'maj7', ivs: [0, 4, 7, 11], bias: 1.0 },
  { suffix: 'sus2', ivs: [0, 2, 7], bias: 0.94 },
  { suffix: 'sus4', ivs: [0, 5, 7], bias: 0.94 },
  { suffix: 'add9', ivs: [0, 2, 4, 7], bias: 0.95 },
  { suffix: 'm9', ivs: [0, 2, 3, 7, 10], bias: 0.95 },
  { suffix: '6', ivs: [0, 4, 7, 9], bias: 0.92 },
  { suffix: 'm7b5', ivs: [0, 3, 6, 10], bias: 0.96 },
  { suffix: 'dim', ivs: [0, 3, 6], bias: 0.93 },
  { suffix: 'aug', ivs: [0, 4, 8], bias: 0.92 },
];

/** McLeod Pitch Method (Normalized Square Difference Function) for octave-accurate pitch detection */
export function detectPitchNsdf(
  buffer: Float32Array,
  sampleRate: number,
  rmsThreshold: number
): { freq: number; clarity: number; rms: number } | null {
  const n = buffer.length;
  if (n < 64 || !Number.isFinite(sampleRate) || sampleRate <= 0) return null;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(buffer[i])) return null;
    sumSq += buffer[i] * buffer[i];
  }
  const rms = Math.sqrt(sumSq / n);
  if (rms < rmsThreshold) return null;

  // Limit window for low-latency computation (~1024 samples)
  const wSize = Math.min(1400, n);
  const minLag = Math.max(16, Math.floor(sampleRate / 1350)); // ~1350 Hz top
  const maxLag = Math.min(wSize - 32, Math.floor(sampleRate / 48)); // ~48 Hz bottom
  if (maxLag <= minLag) return null;

  const nsdf = new Float32Array(maxLag + 1);
  for (let tau = minLag; tau <= maxLag; tau++) {
    let acf = 0;
    let m = 0;
    const limit = wSize - tau;
    for (let i = 0; i < limit; i++) {
      const a = buffer[i];
      const b = buffer[i + tau];
      acf += a * b;
      m += a * a + b * b;
    }
    nsdf[tau] = m > 1e-9 ? (2 * acf) / m : 0;
  }

  // Key maxima picking: true local maxima only. The first positive lobe of a
  // pure tone peaks at tau=0 (outside the search range), so segment-based
  // picking would falsely select the boundary lag and report ~sampleRate/minLag.
  const peaks: { tau: number; val: number }[] = [];
  let maxVal = 0;
  for (let tau = minLag + 1; tau < maxLag; tau++) {
    const v = nsdf[tau];
    if (v > 0 && v >= nsdf[tau - 1] && v >= nsdf[tau + 1]) {
      peaks.push({ tau, val: v });
      if (v > maxVal) maxVal = v;
    }
  }

  if (peaks.length === 0 || maxVal < 0.45) return null;

  // Pick first key maximum >= 0.85 * maxVal to prevent octave sub-harmonic errors
  const chosen = peaks.find((p) => p.val >= maxVal * 0.85) ?? peaks[0];
  const t = chosen.tau;

  // Sub-sample refinement: parabolic interpolation on the normalized
  // autocorrelation around the NSDF-chosen lag. The NSDF curve's
  // energy normalization skews its parabola (several cents of bias on
  // pure tones); the autocorrelation peak is symmetric and accurate.
  const acfScore = (lag: number): number => {
    let cross = 0;
    let energyA = 0;
    let energyB = 0;
    const limit = wSize - lag;
    for (let i = 0; i < limit; i++) {
      const a = buffer[i];
      const b = buffer[i + lag];
      cross += a * b;
      energyA += a * a;
      energyB += b * b;
    }
    return energyA > 0 && energyB > 0 ? cross / Math.sqrt(energyA * energyB) : 0;
  };
  const left = acfScore(t - 1);
  const center = acfScore(t);
  const right = acfScore(t + 1);
  const denom = left - 2 * center + right;
  const shift = Math.abs(denom) > 1e-9 ? 0.5 * (left - right) / denom : 0;
  const refinedTau = t + Math.max(-0.5, Math.min(0.5, shift));

  return {
    freq: sampleRate / refinedTau,
    clarity: chosen.val,
    rms,
  };
}

/** Polyphonic FFT 12-Bin Chromagram + Chord + Slash-Bass estimator */
export function analyzeChromagram(
  bins: Uint8Array,
  sampleRate: number,
  fftSize: number,
  smoothed: number[],
  preferFlats: boolean
): { nextChroma: number[]; match: ChordMatchResult | null; polyCount: number } {
  const raw = new Array<number>(12).fill(0);
  const bassRaw = new Array<number>(12).fill(0);
  const binHz = sampleRate / fftSize;

  for (let i = 1; i < bins.length; i++) {
    const hz = i * binHz;
    if (hz < 65 || hz > 1800) continue;
    const val = bins[i];
    if (val < 18) continue;

    // Invert the analyser's byte (dB) mapping back to linear magnitude:
    // accumulating raw bytes would let -14 dB harmonics and sidelobe skirts
    // masquerade as near-fundamental chord tones. Scale keeps a full-scale
    // bin (byte 255 at -30 dBFS) at 255 so downstream thresholds are unchanged.
    const db = -100 + (val / 255) * 70;
    const lin = Math.pow(10, db / 20) * 8064;

    const midi = Math.round(69 + 12 * Math.log2(hz / 440));
    const pc = mod12(midi);
    const weight = hz < 260 ? 1.3 : hz < 720 ? 1.0 : 0.72;
    raw[pc] += lin * weight;
    if (hz <= 250) bassRaw[pc] += lin;
  }

  const nextChroma = smoothed.map((prev, idx) => prev * 0.62 + raw[idx] * 0.38);
  const peakEnergy = Math.max(...nextChroma, 0.001);
  if (peakEnergy < 22) {
    return { nextChroma, match: null, polyCount: 0 };
  }

  const norm = nextChroma.map((v) => v / peakEnergy);
  const activePcs: number[] = [];
  for (let pc = 0; pc < 12; pc++) {
    if (norm[pc] >= 0.36) activePcs.push(pc);
  }

  // Lowest/strongest bass note candidate
  let bassPc = 0;
  let bestBassVal = -1;
  for (let pc = 0; pc < 12; pc++) {
    if (bassRaw[pc] > bestBassVal) {
      bestBassVal = bassRaw[pc];
      bassPc = pc;
    }
  }

  let bestScore = -99;
  let bestRoot = 0;
  let bestTmpl = CHORD_TEMPLATES[0];

  for (let root = 0; root < 12; root++) {
    for (const tmpl of CHORD_TEMPLATES) {
      const inSet = new Set(tmpl.ivs.map((iv) => mod12(root + iv)));
      let score = 0;
      for (let pc = 0; pc < 12; pc++) {
        if (inSet.has(pc)) {
          score += pc === root ? norm[pc] * 1.45 : norm[pc];
        } else {
          score -= norm[pc] * 0.62;
        }
      }
      const bassBonus = bassPc === root && bestBassVal > 35 ? 0.18 : 0;
      const weighted = (score / Math.max(2, tmpl.ivs.length)) * tmpl.bias + bassBonus;
      if (weighted > bestScore) {
        bestScore = weighted;
        bestRoot = root;
        bestTmpl = tmpl;
      }
    }
  }

  const chordPcs = new Set(bestTmpl.ivs.map((iv) => mod12(bestRoot + iv)));
  const useSlash =
    bestBassVal > 55 &&
    bassPc !== bestRoot &&
    norm[bassPc] >= 0.45 &&
    !chordPcs.has(bassPc) &&
    bestTmpl.ivs.length >= 3;

  const baseName = `${noteName(bestRoot, preferFlats)}${bestTmpl.suffix}`;
  const symbol = useSlash ? `${baseName}/${noteName(bassPc, preferFlats)}` : baseName;

  return {
    nextChroma,
    polyCount: activePcs.length,
    match: {
      chord: symbol,
      rootPc: bestRoot,
      bassPc: useSlash ? bassPc : bestRoot,
      intervals: bestTmpl.ivs,
      confidence: Math.max(10, Math.min(99, Math.round(bestScore * 92))),
      activePcs,
    },
  };
}

export interface TapBpmEstimate {
  bpm: number;
  stability: number;
  medianDeltaMs: number;
}

/**
 * Median-trimmed BPM estimator for clap/tap onset timestamps (ms).
 * Outlier inter-onset intervals outside +/-30% of the median are discarded
 * before the final median is converted to BPM (clamped to 40-240).
 */
export function estimateBpmFromTaps(tapTimesMs: number[]): TapBpmEstimate | null {
  if (tapTimesMs.length < 2) return null;
  const deltas: number[] = [];
  for (let i = 1; i < tapTimesMs.length; i++) {
    deltas.push(tapTimesMs[i] - tapTimesMs[i - 1]);
  }
  deltas.sort((a, b) => a - b);
  const center = median(deltas);
  const trimmed = deltas.filter((delta) => delta >= center * 0.7 && delta <= center * 1.3);
  const med = median(trimmed);
  if (!(med > 200 && med < 1600)) return null;
  const bpm = Math.max(40, Math.min(240, Math.round(60000 / med)));
  const avgDev = trimmed.reduce((acc, d) => acc + Math.abs(d - med), 0) / Math.max(1, trimmed.length);
  const stability = Math.max(15, Math.min(99, Math.round(100 - (avgDev / med) * 140)));
  return { bpm, stability, medianDeltaMs: med };
}

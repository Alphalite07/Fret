export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/** Suppresses isolated octave jumps and smooths accepted frequency samples by median. */
export class PitchStabilizer {
  private readonly samples: number[] = [];
  private stableMidi: number | null = null;
  private pendingMidi: number | null = null;
  private pendingCount = 0;

  push(frequency: number): number | null {
    if (!Number.isFinite(frequency) || frequency <= 0) return null;
    const midi = 69 + 12 * Math.log2(frequency / 440);
    const rounded = Math.round(midi);
    if (this.stableMidi !== null && Math.abs(rounded - this.stableMidi) >= 11) {
      if (this.pendingMidi === rounded) this.pendingCount += 1;
      else {
        this.pendingMidi = rounded;
        this.pendingCount = 1;
      }
      if (this.pendingCount < 3) return null;
      this.stableMidi = rounded;
      this.pendingMidi = null;
      this.pendingCount = 0;
      this.samples.length = 0;
    } else {
      this.stableMidi = rounded;
      this.pendingMidi = null;
      this.pendingCount = 0;
    }
    this.samples.push(frequency);
    if (this.samples.length > 5) this.samples.shift();
    return median(this.samples);
  }

  reset(): void {
    this.samples.length = 0;
    this.stableMidi = null;
    this.pendingMidi = null;
    this.pendingCount = 0;
  }
}

export class ChordStabilityVoter<T> {
  private readonly votes: T[] = [];

  push(value: T): T | null {
    this.votes.push(value);
    if (this.votes.length > 7) this.votes.shift();
    const counts = new Map<T, number>();
    for (const vote of this.votes) counts.set(vote, (counts.get(vote) ?? 0) + 1);
    const winner = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    return winner && winner[1] >= 3 ? winner[0] : null;
  }

  reset(): void {
    this.votes.length = 0;
  }
}


/** Shared strict guitar-mic DSP constants used by every capture entry point. */
export const MIC_DSP = {
  highpassHz: 82,
  highpassQ: 1.0,
  lowpassHz: 1350,
  lowpassQ: 0.8,
  calibrationMs: 400,
  minGate: 0.035,
  gateMultiplier: 4.2,
  maxSpectralFlatness: 0.24,
  minClarity: 0.91,
  stableFrames: 4,
  stableCents: 30,
  minNoteDurationMs: 120,
} as const;

/**
 * Builds the shared guitar-mic chain: highpass 82 Hz (Q 1.0) -> lowpass 1350 Hz
 * (Q 0.8) -> analyser. Strips rumble/kick and cymbal/hiss before analysis.
 */
export function createGuitarMicAnalyser(
  ctx: AudioContext,
  source: AudioNode,
  fftSize = 8192,
  smoothing = 0
): { analyser: AnalyserNode; highpass: BiquadFilterNode; lowpass: BiquadFilterNode } {
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = MIC_DSP.highpassHz;
  highpass.Q.value = MIC_DSP.highpassQ;
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = MIC_DSP.lowpassHz;
  lowpass.Q.value = MIC_DSP.lowpassQ;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = fftSize;
  analyser.smoothingTimeConstant = smoothing;
  source.connect(highpass);
  highpass.connect(lowpass);
  lowpass.connect(analyser);
  return { analyser, highpass, lowpass };
}

/**
 * Computes spectral flatness (Wiener entropy: geometric mean / arithmetic mean)
 * over FFT magnitude bins. Broadband drums/noise/speech yield > 0.24;
 * tonal vibrating guitar strings yield <= 0.24.
 */
export function computeSpectralFlatness(
  magnitudes: ArrayLike<number>,
  startBin = 0,
  endBin?: number
): number {
  const end = Math.min(magnitudes.length, endBin ?? magnitudes.length);
  const start = Math.max(0, startBin);
  const count = end - start;
  if (count <= 0) return 1;

  const eps = 1e-6;
  let logSum = 0;
  let arithSum = 0;
  for (let i = start; i < end; i++) {
    const v = Math.max(0, magnitudes[i] ?? 0);
    logSum += Math.log(v + eps);
    arithSum += v;
  }

  const arithMean = arithSum / count;
  if (arithMean <= 1e-9) return 1;

  const geomMean = Math.exp(logSum / count);
  return Math.min(1, Math.max(0, geomMean / (arithMean + eps)));
}

/**
 * Computes adaptive mic noise-floor gate from 400 ms ambient room RMS calibration.
 */
export function computeCalibratedGate(roomRms: number): number {
  const safeRms = Number.isFinite(roomRms) && roomRms > 0 ? roomRms : 0;
  return Math.max(MIC_DSP.minGate, safeRms * MIC_DSP.gateMultiplier);
}

/**
 * Rejects drums, room rumble, hiss, claps, talk and broadband noise before note logging.
 */
export function isTonalGuitarFrame(params: {
  rms: number;
  minRms: number;
  clarity: number;
  spectralFlatness: number;
}): boolean {
  return (
    params.rms >= params.minRms &&
    params.clarity >= MIC_DSP.minClarity &&
    params.spectralFlatness <= MIC_DSP.maxSpectralFlatness
  );
}

/**
 * Strict note lock: requires 4 consecutive stable frames within +/-30 cents and
 * a held note of at least 120 ms (when timestamps are supplied) before locking.
 */
export class ThreeFrameNoteLock {
  private lastMidi: number | null = null;
  private streak = 0;
  private streakStartMs: number | null = null;

  push(midi: number | null, cents: number, nowMs?: number): number | null {
    if (
      midi === null ||
      !Number.isFinite(midi) ||
      !Number.isFinite(cents) ||
      Math.abs(cents) > MIC_DSP.stableCents
    ) {
      this.lastMidi = null;
      this.streak = 0;
      this.streakStartMs = null;
      return null;
    }

    const rounded = Math.round(midi);
    if (rounded === this.lastMidi) {
      this.streak += 1;
    } else {
      this.lastMidi = rounded;
      this.streak = 1;
      this.streakStartMs = nowMs ?? null;
    }
    if (this.streakStartMs === null && nowMs !== undefined) this.streakStartMs = nowMs;

    if (this.streak < MIC_DSP.stableFrames) return null;
    if (
      nowMs !== undefined &&
      this.streakStartMs !== null &&
      nowMs - this.streakStartMs < MIC_DSP.minNoteDurationMs
    ) {
      return null;
    }
    return rounded;
  }

  reset(): void {
    this.lastMidi = null;
    this.streak = 0;
    this.streakStartMs = null;
  }
}

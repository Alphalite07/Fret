/**
 * Pure-TypeScript WSOLA time-stretch + resampling pitch-shift for decoded PCM.
 *
 * Runs entirely on Float32Array channels — no AudioWorklet, no external
 * assets — so it works identically in Web Audio, OfflineAudioContext,
 * Electron, Capacitor, and plain file:// pages. Rendering is chunked with
 * progress callbacks and AbortSignal cancellation so long tracks never
 * freeze the UI.
 */

export interface StretchRenderOptions {
  /** Playback speed multiplier 0.5..1.25 (pitch preserved). Default 1. */
  speed?: number;
  /** Pitch shift in semitones -6..+6 (duration preserved before speed). Default 0. */
  pitchSemitones?: number;
  /** WSOLA window size (power of two, default 2048). */
  windowSize?: number;
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

const MIN_SPEED = 0.5;
const MAX_SPEED = 1.25;
const MIN_PITCH = -6;
const MAX_PITCH = 6;

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function assertNotAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('Stretch rendering cancelled', 'AbortError');
  }
}

/** Yields to the UI thread between processing chunks (no-op cost in Node tests). */
function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Linear-interpolation resample: output[i] = input[i * ratio]. Pitch scales by `ratio`. */
export function resamplePcm(samples: Float32Array, ratio: number): Float32Array<ArrayBuffer> {
  if (!Number.isFinite(ratio) || ratio <= 0) throw new RangeError(`Invalid resample ratio: ${ratio}`);
  const outLen = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(new ArrayBuffer(outLen * 4));
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = samples[idx] ?? 0;
    const b = samples[Math.min(samples.length - 1, idx + 1)] ?? 0;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

function hannWindow(size: number): Float32Array {
  const w = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
  }
  return w;
}

interface WsolaOptions {
  windowSize?: number;
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

/**
 * WSOLA time-stretch by `stretchRatio` (output duration = input * ratio):
 * synthesis hop is fixed; the analysis pointer advances by hop/ratio each
 * frame, with a cross-correlation search (±3/4 hop) for maximally smooth
 * joins. All channels share the same analysis offsets (stereo-stable).
 */
export async function wsolaTimeStretch(
  channels: Float32Array[],
  stretchRatio: number,
  options: WsolaOptions = {},
): Promise<Float32Array<ArrayBuffer>[]> {
  if (!Number.isFinite(stretchRatio) || stretchRatio <= 0) {
    throw new RangeError(`Invalid stretch ratio: ${stretchRatio}`);
  }
  assertNotAborted(options.signal);
  if (channels.length === 0) return [];

  const inLen = channels[0].length;
  for (const ch of channels) {
    if (ch.length !== inLen) throw new RangeError('All channels must have equal length');
  }
  const windowSize = options.windowSize ?? 2048;
  if (!Number.isInteger(windowSize) || windowSize < 256 || (windowSize & (windowSize - 1)) !== 0) {
    throw new RangeError(`Window size must be a power of two >= 256: ${windowSize}`);
  }
  const synthHop = windowSize / 4;
  const searchTol = Math.floor(synthHop * 0.75);
  const searchStep = 8;
  const corrLen = Math.min(windowSize - synthHop, 384);
  const window = hannWindow(windowSize);

  const outLen = Math.max(1, Math.round(inLen * stretchRatio));
  // Short clips smaller than the WSOLA window fall back cleanly to resampling (zero NaNs).
  if (inLen < windowSize) {
    options.onProgress?.(1);
    return channels.map((ch) => resamplePcm(ch, inLen / outLen));
  }
  const outs = channels.map(() => new Float32Array(new ArrayBuffer(outLen * 4)));
  const envelope = new Float32Array(outLen);

  const ref = channels[0];
  let outPos = 0;
  let frameIndex = 0;

  while (outPos + windowSize <= outLen) {
    const expected = Math.round(outPos / stretchRatio);
    if (expected + windowSize > inLen && frameIndex > 0) break;

    let bestDelta = 0;
    if (frameIndex > 0) {
      // WSOLA search: maximize correlation between the candidate input
      // continuation and the already-synthesized overlap tail.
      let bestScore = -Infinity;
      const overlapStart = outPos;
      for (let delta = -searchTol; delta <= searchTol; delta += searchStep) {
        const cand = expected + delta;
        if (cand < 0 || cand + corrLen > inLen || overlapStart + corrLen > outLen) continue;
        let cross = 0;
        let energyA = 0;
        let energyB = 0;
        for (let k = 0; k < corrLen; k++) {
          const a = ref[cand + k];
          const b = outs[0][overlapStart + k];
          cross += a * b;
          energyA += a * a;
          energyB += b * b;
        }
        const score = energyA > 0 && energyB > 0 ? cross / Math.sqrt(energyA * energyB) : -1;
        if (score > bestScore) {
          bestScore = score;
          bestDelta = delta;
        }
      }
    }

    const analysisPos = Math.max(0, Math.min(inLen - windowSize, expected + bestDelta));
    for (let c = 0; c < channels.length; c++) {
      const input = channels[c];
      const output = outs[c];
      for (let k = 0; k < windowSize; k++) {
        const w = window[k];
        output[outPos + k] += (input[analysisPos + k] ?? 0) * w;
      }
    }
    for (let k = 0; k < windowSize; k++) envelope[outPos + k] += window[k];

    outPos += synthHop;
    frameIndex++;

    if (frameIndex % 32 === 0) {
      assertNotAborted(options.signal);
      options.onProgress?.(Math.min(1, outPos / outLen));
      await yieldToUi();
    }
  }

  // Normalize by the window-sum envelope (constant-overlap-add compensation).
  for (let c = 0; c < outs.length; c++) {
    const output = outs[c];
    for (let i = 0; i < outLen; i++) {
      const env = envelope[i];
      output[i] = env > 0.05 ? output[i] / env : 0;
    }
  }
  options.onProgress?.(1);
  return outs;
}

/**
 * Full transform: pitch-shift via resampling, then WSOLA time-stretch.
 * Combined stretch ratio = pitchRatio / speed keeps pitch independent of tempo.
 */
export async function timeStretchPcmAsync(
  channels: Float32Array[],
  options: StretchRenderOptions = {},
): Promise<Float32Array<ArrayBuffer>[]> {
  assertNotAborted(options.signal);
  if (channels.length === 0) return [];
  const inLen = channels[0].length;
  for (const ch of channels) {
    if (ch.length !== inLen) throw new RangeError('All channels must have equal length');
  }
  if (inLen === 0) return channels.map(() => new Float32Array(new ArrayBuffer(0)));

  const speed = clamp(Number.isFinite(options.speed) ? (options.speed as number) : 1, MIN_SPEED, MAX_SPEED);
  const semitones = clamp(
    Number.isFinite(options.pitchSemitones) ? (options.pitchSemitones as number) : 0,
    MIN_PITCH,
    MAX_PITCH,
  );
  const pitchRatio = Math.pow(2, semitones / 12);

  const resampled = semitones === 0
    ? channels
    : channels.map((ch) => resamplePcm(ch, pitchRatio));

  const stretchRatio = pitchRatio / speed;
  if (Math.abs(stretchRatio - 1) < 1e-6) {
    options.onProgress?.(1);
    return resampled.map((ch) => Float32Array.from(ch));
  }

  return wsolaTimeStretch(resampled, stretchRatio, {
    windowSize: options.windowSize,
    onProgress: options.onProgress,
    signal: options.signal,
  });
}

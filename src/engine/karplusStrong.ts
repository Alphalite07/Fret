/**
 * Karplus-Strong physical-modeling plucked string synthesis in pure TypeScript.
 *
 * Generates deterministic PCM directly (no AudioWorklet, no external files),
 * so the identical buffers work in real-time Web Audio, OfflineAudioContext
 * (.WAV export), Electron, and Capacitor — including file:// contexts where
 * module workers cannot load. Fractional-delay interpolation keeps the
 * effective loop period exact (N + frac samples), so pitch stays within
 * ~1 cent of target across the full 4/6/7/8-string range.
 */

export type KarplusToneId = 'acoustic-steel' | 'clean-electric' | 'warm-jazz' | 'crunch-lead';

export interface KarplusPreset {
  id: KarplusToneId;
  label: string;
  /** 0 = neck (soft) .. 1 = bridge (bright) default pluck position. */
  pickPosition: number;
  /** Excitation lowpass coefficient (1 = raw noise/bright, low = dark). */
  exciterLp: number;
  /** Loop gain per period (decay). */
  loopGain: number;
  /** Soft-clip drive (0 = clean). */
  drive: number;
  /** Body resonance peaking EQ applied to the rendered buffer. */
  bodyFreqHz: number;
  bodyGainDb: number;
}

export const KARPLUS_PRESETS: Record<KarplusToneId, KarplusPreset> = {
  'acoustic-steel': {
    id: 'acoustic-steel', label: 'Acoustic Steel', pickPosition: 0.62,
    exciterLp: 0.85, loopGain: 0.9965, drive: 0, bodyFreqHz: 100, bodyGainDb: 3,
  },
  'clean-electric': {
    id: 'clean-electric', label: 'Clean Electric', pickPosition: 0.5,
    exciterLp: 0.62, loopGain: 0.996, drive: 0, bodyFreqHz: 120, bodyGainDb: 1.5,
  },
  'warm-jazz': {
    id: 'warm-jazz', label: 'Warm Jazz', pickPosition: 0.22,
    exciterLp: 0.38, loopGain: 0.9945, drive: 0, bodyFreqHz: 90, bodyGainDb: 2.5,
  },
  'crunch-lead': {
    id: 'crunch-lead', label: 'Crunch Lead', pickPosition: 0.58,
    exciterLp: 0.78, loopGain: 0.9955, drive: 2.4, bodyFreqHz: 80, bodyGainDb: 3,
  },
};

export interface KarplusOptions {
  sampleRate?: number;
  durationSec?: number;
  tone?: KarplusToneId;
  /** 0 = neck (soft/dark) .. 1 = bridge (bright). Defaults to the preset value. */
  pickPosition?: number;
  /** Palm mute: aggressive damping + dark thud exciter. */
  muted?: boolean;
  seed?: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function defaultSeed(freqHz: number, tone: KarplusToneId, muted: boolean): number {
  let h = Math.round(freqHz * 100) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  h ^= tone.length * 2654435761 + (muted ? 0x9e3779b9 : 0);
  return h >>> 0;
}

/** RBJ peaking biquad applied in-place (body resonance shaping). */
function applyPeaking(samples: Float32Array, sampleRate: number, freqHz: number, gainDb: number, q: number) {
  if (gainDb === 0 || freqHz <= 0 || freqHz >= sampleRate / 2) return;
  const a = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freqHz) / sampleRate;
  const alpha = Math.sin(w0) / (2 * q);
  const cos = Math.cos(w0);
  const b0 = 1 + alpha * a;
  const b1 = -2 * cos;
  const b2 = 1 - alpha * a;
  const a0 = 1 + alpha / a;
  const a1 = -2 * cos;
  const a2 = 1 - alpha / a;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    samples[i] = y;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
  }
}

/**
 * Renders one plucked-string note as mono PCM.
 * Fractional period: delay line length N+1 with interpolation weights
 * frac/(1-frac) yields an effective delay of exactly N+frac samples.
 */
export function generateKarplusStrongPcm(freqHz: number, options: KarplusOptions = {}): Float32Array<ArrayBuffer> {
  if (!Number.isFinite(freqHz) || freqHz < 20 || freqHz > 4200) {
    throw new RangeError(`Karplus-Strong frequency out of range: ${freqHz}`);
  }
  const sampleRate = options.sampleRate ?? 44100;
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new RangeError(`Karplus-Strong sample rate invalid: ${options.sampleRate}`);
  }
  const durationSec = Math.min(4, Math.max(0.05, options.durationSec ?? 1.6));
  const preset = KARPLUS_PRESETS[options.tone ?? 'clean-electric'];
  const muted = options.muted ?? false;
  const pickPosition = Math.min(1, Math.max(0, options.pickPosition ?? preset.pickPosition));

  const total = Math.max(64, Math.floor(durationSec * sampleRate));
  const period = sampleRate / freqHz;
  const nInt = Math.floor(period);
  const frac = period - nInt;
  const delayLen = nInt + 1;

  const rand = mulberry32(options.seed ?? defaultSeed(freqHz, preset.id, muted));

  // Excitation: noise burst through pick-position comb (notches at the pluck
  // point fraction of the string) + brightness lowpass. Neck plucks (small
  // pickPosition -> large beta) sound soft; bridge plucks stay bright.
  const beta = muted ? 0.3 : 0.38 + (0.07 - 0.38) * pickPosition;
  const combDelay = Math.max(1, Math.round(beta * period));
  const exciterLp = muted ? 0.25 : preset.exciterLp;
  const noise = new Float32Array(delayLen);
  for (let i = 0; i < delayLen; i++) noise[i] = rand() * 2 - 1;
  const buf = new Float32Array(delayLen);
  let lpState = 0;
  for (let i = 0; i < delayLen; i++) {
    const combed = i >= combDelay ? noise[i] - 0.7 * noise[i - combDelay] : noise[i];
    lpState += exciterLp * (combed - lpState);
    buf[i] = lpState;
  }

  const loopGain = muted ? 0.93 : preset.loopGain;
  const out = new Float32Array(new ArrayBuffer(total * 4));
  let ptr = 0;
  for (let n = 0; n < total; n++) {
    const a = buf[ptr];
    const b = buf[(ptr + 1) % delayLen];
    const delayed = frac * a + (1 - frac) * b;
    buf[ptr] = delayed * loopGain;
    out[n] = delayed;
    ptr = (ptr + 1) % delayLen;
  }

  // Body resonance + cabinet drive shaping.
  applyPeaking(out, sampleRate, preset.bodyFreqHz, preset.bodyGainDb, 1.0);
  if (preset.drive > 0) {
    const drive = preset.drive;
    for (let i = 0; i < total; i++) out[i] = Math.tanh(out[i] * drive) / Math.tanh(drive);
  }

  // Peak-normalize and fade the tail to silence (click-free buffer end).
  let peak = 0;
  for (let i = 0; i < total; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) {
    const scale = 0.85 / peak;
    for (let i = 0; i < total; i++) out[i] *= scale;
  }
  const fadeLen = Math.min(total, Math.floor(sampleRate * 0.025));
  for (let i = 0; i < fadeLen; i++) {
    const idx = total - 1 - i;
    out[idx] *= i / fadeLen;
  }
  return out;
}

/** Small LRU cache for rendered PCM so repeated notes are zero-latency. */
export class KarplusPcmCache {
  private readonly map = new Map<string, Float32Array<ArrayBuffer>>();
  private readonly maxEntries: number;

  constructor(maxEntries = 96) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  get(key: string): Float32Array<ArrayBuffer> | undefined {
    const value = this.map.get(key);
    if (value !== undefined) {
      this.map.delete(key);
      this.map.set(key, value); // refresh recency
    }
    return value;
  }

  set(key: string, value: Float32Array<ArrayBuffer>): void {
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  get size(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }
}

export const karplusPcmCache = new KarplusPcmCache(96);

export function karplusCacheKey(
  freqHz: number,
  tone: KarplusToneId,
  muted: boolean,
  pickPosition: number,
  sampleRate: number,
  durationBucketSec: number,
): string {
  return `${freqHz.toFixed(2)}|${tone}|${muted ? 1 : 0}|${pickPosition.toFixed(2)}|${sampleRate}|${durationBucketSec.toFixed(2)}`;
}

/** Cached PCM render: identical (freq, tone, ...) requests reuse one buffer. */
export function getKarplusPcm(freqHz: number, options: KarplusOptions = {}): Float32Array<ArrayBuffer> {
  const tone = options.tone ?? 'clean-electric';
  const preset = KARPLUS_PRESETS[tone];
  const muted = options.muted ?? false;
  const pickPosition = Math.min(1, Math.max(0, options.pickPosition ?? preset.pickPosition));
  const sampleRate = options.sampleRate ?? 44100;
  const durationBucketSec = Math.min(4, Math.max(0.25, Math.round((options.durationSec ?? 1.6) * 2) / 2));
  const key = karplusCacheKey(freqHz, tone, muted, pickPosition, sampleRate, durationBucketSec);
  const cached = karplusPcmCache.get(key);
  if (cached) return cached;
  const pcm = generateKarplusStrongPcm(freqHz, {
    ...options, tone, muted, pickPosition, sampleRate, durationSec: durationBucketSec,
  });
  karplusPcmCache.set(key, pcm);
  return pcm;
}

/** Wraps cached PCM in a context-owned AudioBuffer (real-time or offline). */
export function karplusAudioBuffer(ctx: BaseAudioContext, freqHz: number, options: KarplusOptions = {}): AudioBuffer {
  const pcm = getKarplusPcm(freqHz, { ...options, sampleRate: ctx.sampleRate });
  const buffer = ctx.createBuffer(1, pcm.length, ctx.sampleRate);
  buffer.copyToChannel(pcm, 0);
  return buffer;
}

export interface KarplusPluckScheduleOptions {
  at: number;
  durationSec?: number;
  volume?: number;
  tone?: KarplusToneId;
  pickPosition?: number;
  muted?: boolean;
  /** Pitch glides from this playback-rate ratio (e.g. slide-in from -2 semitones). */
  slideFromRatio?: number;
  /** Bend up by this many semitones over 110 ms. */
  bendSemitones?: number;
  /** 5.5 Hz vibrato on playback rate starting 80 ms in. */
  vibrato?: boolean;
  attackSec?: number;
  /** Fraction of duration where the release fade begins (default 0.86). */
  releaseAt?: number;
  /** Optional extra send (e.g. reverb convolver input). */
  sendTo?: AudioNode;
}

/** Schedules one Karplus-Strong pluck through an amplitude envelope. */
export function scheduleKarplusPluck(
  ctx: BaseAudioContext,
  dest: AudioNode,
  freqHz: number,
  options: KarplusPluckScheduleOptions,
): AudioBufferSourceNode {
  const at = Math.max(ctx.currentTime, options.at);
  const durationSec = Math.max(0.035, options.durationSec ?? 1.2);
  const volume = Math.max(0.0001, options.volume ?? 0.38);
  const buffer = karplusAudioBuffer(ctx, freqHz, {
    tone: options.tone,
    pickPosition: options.pickPosition,
    muted: options.muted,
    durationSec: Math.min(2.6, Math.max(0.3, durationSec * 1.2 + 0.15)),
  });

  const src = ctx.createBufferSource();
  src.buffer = buffer;

  let lfo: OscillatorNode | null = null;
  let lfoGain: GainNode | null = null;
  if (options.slideFromRatio !== undefined) {
    src.playbackRate.setValueAtTime(Math.max(0.25, options.slideFromRatio), at);
    src.playbackRate.linearRampToValueAtTime(1, at + 0.11);
  }
  if (options.bendSemitones) {
    src.playbackRate.setValueAtTime(1, at);
    src.playbackRate.linearRampToValueAtTime(Math.pow(2, options.bendSemitones / 12), at + 0.11);
  }
  if (options.vibrato && durationSec > 0.12) {
    lfo = ctx.createOscillator();
    lfo.frequency.value = 5.5;
    lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.012;
    lfo.connect(lfoGain);
    lfoGain.connect(src.playbackRate);
    lfo.start(at + 0.08);
    lfo.stop(at + durationSec);
  }

  const gain = ctx.createGain();
  const attackSec = Math.max(0.001, options.attackSec ?? 0.0035);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(volume, at + attackSec);
  const releaseAt = Math.min(0.98, Math.max(0.05, options.releaseAt ?? 0.86));
  gain.gain.setTargetAtTime(0.0001, at + durationSec * releaseAt, 0.02);

  src.connect(gain);
  gain.connect(dest);
  if (options.sendTo) gain.connect(options.sendTo);

  const stopAt = at + buffer.duration + 0.05;
  src.start(at);
  src.stop(stopAt);
  src.onended = () => {
    src.disconnect();
    gain.disconnect();
    if (lfo) { try { lfo.stop(); } catch { /* already stopped */ } lfo.disconnect(); lfoGain?.disconnect(); }
  };
  return src;
}

/**
 * Stereo plate-style impulse response without any external audio file:
 * decorrelated noise per channel, one-pole diffusion smoothing, and a
 * polynomial decay envelope (dense shimmering tail, short pre-delay sheen).
 */
export function generatePlateImpulsePcm(
  sampleRate: number,
  durationSec = 1.9,
  decayPow = 3,
  seed = 20261212,
): { left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer> } {
  const length = Math.max(64, Math.floor(sampleRate * durationSec));
  const renderChannel = (channelSeed: number): Float32Array<ArrayBuffer> => {
    const rand = mulberry32(channelSeed);
    const data = new Float32Array(new ArrayBuffer(length * 4));
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const white = rand() * 2 - 1;
      lp += 0.34 * (white - lp);
      const envelope = Math.pow(1 - i / length, decayPow) * Math.min(1, i / Math.max(1, sampleRate * 0.002));
      data[i] = lp * 3.1 * envelope;
    }
    let peak = 0;
    for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(data[i]));
    if (peak > 0) {
      const scale = 0.85 / peak;
      for (let i = 0; i < length; i++) data[i] *= scale;
    }
    return data;
  };
  return { left: renderChannel(seed), right: renderChannel(seed + 7919) };
}

/**
 * Lightweight on-demand SoundFont multisample loader for Web Audio API.
 * Fetches real recorded FluidR3_GM guitar & bass MP3 note samples dynamically
 * when online, caches decoded AudioBuffers in memory, and supports continuous
 * pitch bends (`source.detune`) and 5.5 Hz vibrato LFOs.
 *
 * Never injects static <script>/<link> tags and degrades gracefully to
 * Karplus-Strong synthesis when offline.
 */

export type SoundFontInstrument =
  | 'overdriven_guitar'
  | 'electric_guitar_clean'
  | 'acoustic_guitar_steel'
  | 'electric_guitar_jazz'
  | 'electric_bass_finger';

export type SoundFontLoadState = 'idle' | 'loading' | 'ready' | 'failed';

export const SOUNDFONT_BASE_URL = 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM';

/** Instruments preloaded on the first user gesture for Solo Cinema playback. */
export const SOUNDFONT_BAND_INSTRUMENTS: SoundFontInstrument[] = [
  'overdriven_guitar',
  'electric_guitar_clean',
  'acoustic_guitar_steel',
  'electric_bass_finger',
];

/** Anchor notes (3-semitone spacing) preloaded per instrument. */
const BAND_ANCHOR_MIDIS: Record<SoundFontInstrument, number[]> = {
  overdriven_guitar: [54, 57, 60, 63, 66, 69, 72, 75, 78, 81, 84, 87],
  electric_guitar_clean: [45, 48, 51, 54, 57, 60, 63, 66, 69, 72],
  acoustic_guitar_steel: [45, 48, 51, 54, 57, 60, 63, 66, 69, 72],
  electric_guitar_jazz: [48, 51, 54, 57, 60, 63, 66, 69, 72],
  electric_bass_finger: [36, 39, 42, 45, 48, 51],
};

const SAMPLE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

export function midiToSampleId(midi: number): string {
  const clamped = Math.max(28, Math.min(96, Math.round(midi)));
  const pc = ((clamped % 12) + 12) % 12;
  const oct = Math.floor(clamped / 12) - 1;
  return `${SAMPLE_NAMES[pc]}${oct}`;
}

export function nearestAnchorMidi(midi: number): number {
  // Use 3-semitone anchor intervals across C2 (36) .. Eb6 (87) for compact caching
  const clamped = Math.max(36, Math.min(87, Math.round(midi)));
  return Math.round(clamped / 3) * 3;
}

/** Literal, testable CDN URL for one SoundFont anchor sample. */
export function soundfontSampleUrl(inst: SoundFontInstrument, midi: number): string {
  return `${SOUNDFONT_BASE_URL}/${inst}-mp3/${midiToSampleId(nearestAnchorMidi(midi))}.mp3`;
}

/** Realistic bend ramp duration (180–260 ms window). */
export const BEND_RAMP_SEC = 0.22;
export const VIBRATO_HZ = 5.5;
export const VIBRATO_CENTS = 22;

class SoundFontEngine {
  private readonly cache = new Map<string, AudioBuffer>();
  private readonly pending = new Map<string, Promise<AudioBuffer | null>>();
  private readonly states = new Map<SoundFontInstrument, SoundFontLoadState>();
  private readonly instrumentPromises = new Map<SoundFontInstrument, Promise<void>>();
  private readonly bandPromiseByCtx = new WeakMap<AudioContext, Promise<void>>();
  private readonly delayBusByCtx = new WeakMap<
    AudioContext,
    { input: GainNode; delay: DelayNode; feedback: GainNode; wet: GainNode }
  >();
  private retryAfter = 0;

  private getOrCreateDelayBus(
    ctx: AudioContext,
    masterDest: AudioNode,
    delayTimeSec: number
  ): GainNode {
    const safeTime = Math.max(0.02, Math.min(1.0, Number.isFinite(delayTimeSec) ? delayTimeSec : 0.355));
    let bus = this.delayBusByCtx.get(ctx);
    if (!bus) {
      const input = ctx.createGain();
      input.gain.value = 1;
      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = safeTime;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.22;
      const wet = ctx.createGain();
      wet.gain.value = 0.18;
      input.connect(delay);
      delay.connect(feedback);
      feedback.connect(delay);
      delay.connect(wet);
      wet.connect(masterDest);
      bus = { input, delay, feedback, wet };
      this.delayBusByCtx.set(ctx, bus);
    } else {
      bus.delay.delayTime.setTargetAtTime(safeTime, ctx.currentTime, 0.025);
    }
    return bus.input;
  }

  /** True when the nearest anchor sample for this note is decoded and ready. */
  public hasSample(inst: SoundFontInstrument, midi: number): boolean {
    const anchor = nearestAnchorMidi(midi);
    return this.cache.has(`${inst}:${midiToSampleId(anchor)}`);
  }

  public getInstrumentState(inst: SoundFontInstrument): SoundFontLoadState {
    return this.states.get(inst) ?? 'idle';
  }

  public isBandReady(): boolean {
    return SOUNDFONT_BAND_INSTRUMENTS.every((inst) => this.getInstrumentState(inst) === 'ready');
  }

  public preloadInstrument(ctx: AudioContext, inst: SoundFontInstrument, minMidi = 45, maxMidi = 87) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (typeof fetch !== 'function') return;
    for (let m = minMidi; m <= maxMidi; m += 3) {
      void this.loadAnchorBuffer(ctx, inst, nearestAnchorMidi(m));
    }
  }

  /** Preloads the 4 Solo Cinema band instruments. Resolves even when offline. */
  public async preloadBand(ctx: AudioContext): Promise<void> {
    const existing = this.bandPromiseByCtx.get(ctx);
    if (existing) return existing;
    const run = async () => {
      await Promise.all(SOUNDFONT_BAND_INSTRUMENTS.map((inst) => this.preloadInstrumentOnce(ctx, inst)));
    };
    const promise = run().finally(() => {
      // Allow a later retry if the first attempt happened while offline.
      if (!this.isBandReady()) this.bandPromiseByCtx.delete(ctx);
    });
    this.bandPromiseByCtx.set(ctx, promise);
    return promise;
  }

  private preloadInstrumentOnce(ctx: AudioContext, inst: SoundFontInstrument): Promise<void> {
    const existing = this.instrumentPromises.get(inst);
    if (existing) return existing;
    const run = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.states.set(inst, 'failed');
        return;
      }
      this.states.set(inst, 'loading');
      const anchors = BAND_ANCHOR_MIDIS[inst];
      const results = await Promise.all(
        anchors.map((anchor) => this.loadAnchorBuffer(ctx, inst, anchor)),
      );
      const ok = results.some((buf) => buf !== null);
      this.states.set(inst, ok ? 'ready' : 'failed');
    };
    const promise = run().finally(() => {
      this.instrumentPromises.delete(inst);
    });
    this.instrumentPromises.set(inst, promise);
    return promise;
  }

  public async loadAnchorBuffer(
    ctx: AudioContext,
    inst: SoundFontInstrument,
    anchorMidi: number
  ): Promise<AudioBuffer | null> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    if (typeof fetch !== 'function') return null;
    if (Date.now() < this.retryAfter) return null;

    const noteId = midiToSampleId(anchorMidi);
    const key = `${inst}:${noteId}`;
    const existing = this.cache.get(key);
    if (existing) return existing;

    const inflight = this.pending.get(key);
    if (inflight) return inflight;

    const promise = (async (): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(this.sampleUrl(inst, noteId), { mode: 'cors' });
        if (!res.ok) {
          this.retryAfter = Date.now() + 4000;
          return null;
        }
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.cache.set(key, decoded);
        if (!this.states.has(inst) || this.states.get(inst) !== 'ready') {
          this.states.set(inst, 'ready');
        }
        return decoded;
      } catch {
        // Transient network/CORS failure: back off briefly, never latch forever.
        this.retryAfter = Date.now() + 4000;
        return null;
      } finally {
        this.pending.delete(key);
      }
    })();

    this.pending.set(key, promise);
    return promise;
  }

  private sampleUrl(inst: SoundFontInstrument, noteId: string): string {
    return `${SOUNDFONT_BASE_URL}/${inst}-mp3/${noteId}.mp3`;
  }

  /**
   * Schedules a cached SoundFont multisample with smooth pitch bends & vibrato LFO.
   * Returns `{ stop }` if sample is ready in cache, or `null` (triggering background
   * fetch for next playback) so caller can fall back immediately to Karplus-Strong.
   */
  public scheduleSampledNote(
    ctx: AudioContext,
    dest: AudioNode,
    inst: SoundFontInstrument,
    midi: number,
    durationSec: number,
    volume: number,
    when: number,
    options?: {
      bendSemitones?: number;
      bendRelease?: boolean;
      vibrato?: boolean;
      slideFromRatio?: number;
      muted?: boolean;
      masterDelayDest?: AudioNode | null;
      delayTimeSec?: number;
    }
  ): { stop: () => void } | null {
    const anchor = nearestAnchorMidi(midi);
    const key = `${inst}:${midiToSampleId(anchor)}`;
    const buf = this.cache.get(key);
    if (!buf) {
      // Trigger non-blocking background load for subsequent notes
      void this.loadAnchorBuffer(ctx, inst, anchor);
      return null;
    }

    const dur = Math.max(0.08, durationSec);
    const baseCents = (midi - anchor) * 100;
    const bendCents = (options?.bendSemitones ?? 0) * 100;

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const slideCents = options?.slideFromRatio ? 1200 * Math.log2(options.slideFromRatio) : 0;
    src.detune.setValueAtTime(baseCents + slideCents, when);

    if (slideCents !== 0) {
      src.detune.linearRampToValueAtTime(baseCents, when + Math.min(0.11, dur * 0.35));
    }

    // Smooth 0 -> +100c / +200c pitch bend over ~220 ms (within 180–260 ms).
    let bendDoneAt = when;
    if (bendCents > 0) {
      const ramp = Math.min(0.26, Math.max(0.18, Math.min(BEND_RAMP_SEC, dur * 0.6)));
      const bendStart = when + Math.min(0.06, dur * 0.1);
      bendDoneAt = bendStart + ramp;
      src.detune.setValueAtTime(baseCents, bendStart);
      src.detune.linearRampToValueAtTime(baseCents + bendCents, bendDoneAt);

      if (options?.bendRelease && dur > 0.6) {
        const relStart = when + dur * 0.68;
        const relEnd = when + dur * 0.9;
        src.detune.setValueAtTime(baseCents + bendCents, relStart);
        src.detune.linearRampToValueAtTime(baseCents, relEnd);
      }
    }

    let lfo: OscillatorNode | null = null;
    let lfoGain: GainNode | null = null;
    if (options?.vibrato && !options?.muted) {
      lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = VIBRATO_HZ;
      lfoGain = ctx.createGain();
      // Vibrato ramps in only after the bend reaches its target pitch.
      const rawDelay = bendCents > 0 ? bendDoneAt + 0.02 : when + Math.min(0.14, dur * 0.24);
      const vibDelay = Math.min(rawDelay, Math.max(when, when + dur - 0.18));
      lfoGain.gain.setValueAtTime(0.0001, when);
      lfoGain.gain.setValueAtTime(0.0001, vibDelay);
      lfoGain.gain.linearRampToValueAtTime(VIBRATO_CENTS, vibDelay + 0.14);
      lfo.connect(lfoGain);
      lfoGain.connect(src.detune);
      lfo.start(when);
      lfo.stop(when + dur + 0.15);
    }

    const amp = ctx.createGain();
    const peak = Math.max(0.04, volume * (options?.muted ? 0.42 : 1.1));
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(peak, when + 0.012);
    const fadeStart = Math.max(when + 0.03, when + dur - 0.06);
    amp.gain.setValueAtTime(peak * 0.9, fadeStart);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.08);

    src.connect(amp);
    amp.connect(dest);

    // Send into one shared per-context delay bus (zero lingering feedback node leaks).
    if (!options?.muted && options?.masterDelayDest) {
      const delayInput = this.getOrCreateDelayBus(
        ctx,
        options.masterDelayDest,
        options.delayTimeSec ?? 0.355
      );
      amp.connect(delayInput);
    }

    const cleanup = () => {
      try {
        src.disconnect();
      } catch {
        // already disconnected
      }
      try {
        amp.disconnect();
      } catch {
        // already disconnected
      }
      try {
        lfo?.disconnect();
        lfoGain?.disconnect();
      } catch {
        // already disconnected
      }
    };
    src.onended = cleanup;

    src.start(when);
    src.stop(when + dur + 0.12);

    return {
      stop: () => {
        try {
          src.stop();
        } catch {
          // already ended
        }
        try {
          lfo?.stop();
        } catch {
          // already ended
        }
        cleanup();
      },
    };
  }
}

export const soundfontEngine = new SoundFontEngine();

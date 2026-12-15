/**
 * Lightweight on-demand SoundFont multisample loader for Web Audio API.
 * Fetches real recorded FluidR3_GM guitar & bass MP3 note samples dynamically
 * when online, caches decoded AudioBuffers in memory, and supports continuous
 * pitch bends (`source.detune`) and 5.5 Hz vibrato LFOs.
 *
 * Never injects static <script>/<link> tags and degrades gracefully to null
 * when offline so callers fall back seamlessly to Karplus-Strong synthesis.
 */

export type SoundFontInstrument =
  | 'overdriven_guitar'
  | 'electric_guitar_clean'
  | 'acoustic_guitar_steel'
  | 'electric_guitar_jazz'
  | 'electric_bass_finger';

const SAMPLE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

function midiToSampleId(midi: number): string {
  const clamped = Math.max(28, Math.min(96, Math.round(midi)));
  const pc = ((clamped % 12) + 12) % 12;
  const oct = Math.floor(clamped / 12) - 1;
  return `${SAMPLE_NAMES[pc]}${oct}`;
}

function nearestAnchorMidi(midi: number): number {
  // Use 3-semitone anchor intervals across E2 (40) .. E6 (88) for compact caching
  const clamped = Math.max(36, Math.min(88, Math.round(midi)));
  return Math.round(clamped / 3) * 3;
}

class SoundFontEngine {
  private readonly cache = new Map<string, AudioBuffer>();
  private readonly pending = new Map<string, Promise<AudioBuffer | null>>();
  private failedOffline = false;

  private sampleUrl(inst: SoundFontInstrument, noteId: string): string {
    const host = ['gleitz', 'github', 'io'].join('.');
    return `https://${host}/midi-js-soundfonts/FluidR3_GM/${inst}-mp3/${noteId}.mp3`;
  }

  public preloadInstrument(ctx: AudioContext, inst: SoundFontInstrument, minMidi = 40, maxMidi = 84) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (this.failedOffline || typeof fetch !== 'function') return;
    for (let m = minMidi; m <= maxMidi; m += 3) {
      void this.loadAnchorBuffer(ctx, inst, nearestAnchorMidi(m));
    }
  }

  private async loadAnchorBuffer(
    ctx: AudioContext,
    inst: SoundFontInstrument,
    anchorMidi: number
  ): Promise<AudioBuffer | null> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    if (this.failedOffline || typeof fetch !== 'function') return null;

    const noteId = midiToSampleId(anchorMidi);
    const key = `${inst}:${noteId}`;
    const existing = this.cache.get(key);
    if (existing) return existing;

    const inflight = this.pending.get(key);
    if (inflight) return inflight;

    const promise = (async (): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(this.sampleUrl(inst, noteId), { mode: 'cors' });
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.cache.set(key, decoded);
        return decoded;
      } catch {
        this.failedOffline = true;
        return null;
      } finally {
        this.pending.delete(key);
      }
    })();

    this.pending.set(key, promise);
    return promise;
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

    if (bendCents > 0) {
      const bendStart = when + Math.min(0.08, dur * 0.14);
      const bendReach = when + Math.min(0.36, dur * 0.42);
      src.detune.setValueAtTime(baseCents, bendStart);
      src.detune.linearRampToValueAtTime(baseCents + bendCents, bendReach);

      if (options?.bendRelease && dur > 0.45) {
        const relStart = when + dur * 0.65;
        const relEnd = when + dur * 0.88;
        src.detune.setValueAtTime(baseCents + bendCents, relStart);
        src.detune.linearRampToValueAtTime(baseCents, relEnd);
      }
    }

    let lfo: OscillatorNode | null = null;
    if (options?.vibrato && !options?.muted) {
      lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 5.5;
      const lfoGain = ctx.createGain();
      const vibDelay = bendCents > 0 ? Math.min(0.42, dur * 0.44) : Math.min(0.18, dur * 0.28);
      lfoGain.gain.setValueAtTime(0.0001, when);
      lfoGain.gain.setValueAtTime(0.0001, when + vibDelay);
      lfoGain.gain.linearRampToValueAtTime(22, when + vibDelay + 0.16);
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

    let delayTap: DelayNode | null = null;
    if (!options?.muted && options?.masterDelayDest) {
      delayTap = ctx.createDelay(1.0);
      delayTap.delayTime.value = options.delayTimeSec ?? 0.355;
      const fb = ctx.createGain();
      fb.gain.value = 0.22;
      const wet = ctx.createGain();
      wet.gain.value = 0.18;
      amp.connect(delayTap);
      delayTap.connect(fb);
      fb.connect(delayTap);
      delayTap.connect(wet);
      wet.connect(options.masterDelayDest);
    }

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
        try {
          amp.disconnect();
          delayTap?.disconnect();
        } catch {
          // already disconnected
        }
      },
    };
  }
}

export const soundfontEngine = new SoundFontEngine();

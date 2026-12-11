import { midiToFreq, mod12, parseChordSymbol } from './theory';
import { requestAudioInput } from './media';

export interface DrumGroove {
  id: string;
  name: string;
  genre: string;
  stepsPerBar: number; // 16 for 16th-note grid, 12 for triplet shuffle/swing
  swing?: number;
  kick: number[];   // velocity 0..1 per step
  snare: number[];
  hat: number[];
  openHat?: number[];
  bassPattern: ('R' | '5' | '8' | '3' | '-')[]; // pattern aligned to steps
  compStyle: 'strum' | 'pad' | 'chop' | 'arpeggio';
}

export const DRUM_GROOVES: DrumGroove[] = [
  {
    id: 'rock-ballad',
    name: 'Classic Rock Groove',
    genre: 'Rock',
    stepsPerBar: 16,
    kick:        [1, 0, 0, 0,  0, 0, 0, 0,  0.85, 0, 0.7, 0,  0, 0, 0, 0],
    snare:       [0, 0, 0, 0,  1, 0, 0, 0,  0, 0, 0, 0,     1, 0, 0, 0.3],
    hat:         [0.8, 0, 0.5, 0, 0.7, 0, 0.5, 0, 0.8, 0, 0.5, 0, 0.7, 0, 0.5, 0],
    bassPattern: ['R', '-', 'R', '-', 'R', '-', '5', '-', 'R', '-', 'R', '-', '5', '-', '8', '-'],
    compStyle: 'strum',
  },
  {
    id: 'blues-shuffle',
    name: 'Blues Shuffle (Triplets)',
    genre: 'Blues',
    stepsPerBar: 12,
    kick:        [1, 0, 0,  0, 0, 0.6,  0.9, 0, 0,  0, 0, 0.5],
    snare:       [0, 0, 0,  1, 0, 0,    0, 0, 0,    1, 0, 0],
    hat:         [0.8, 0, 0.55, 0.7, 0, 0.55, 0.8, 0, 0.55, 0.7, 0, 0.55],
    bassPattern: ['R', '-', '3', '5', '-', '3', 'R', '-', '5', '8', '-', '5'],
    compStyle: 'chop',
  },
  {
    id: 'funk-pocket',
    name: 'Funk / Dorian Pocket',
    genre: 'Funk',
    stepsPerBar: 16,
    kick:        [1, 0, 0, 0.7,  0, 0, 0, 0,  0, 0, 0.9, 0,  0, 0.6, 0, 0],
    snare:       [0, 0, 0, 0,    1, 0, 0, 0.3, 0, 0.3, 0, 0, 1, 0, 0, 0.4],
    hat:         [0.8, 0.4, 0.7, 0.4, 0.8, 0.4, 0.7, 0.4, 0.8, 0.4, 0.7, 0.4, 0.8, 0.4, 0.7, 0.5],
    openHat:     [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.7, 0],
    bassPattern: ['R', '-', 'R', '-', '-', '-', '8', '-', '5', '-', 'R', '-', '8', '-', '5', '-'],
    compStyle: 'chop',
  },
  {
    id: 'pop-groove',
    name: 'Modern Pop / Indie',
    genre: 'Pop',
    stepsPerBar: 16,
    kick:        [1, 0, 0, 0,  0, 0, 0.6, 0,  0.9, 0, 0, 0,  0, 0, 0, 0],
    snare:       [0, 0, 0, 0,  1, 0, 0, 0,    0, 0, 0, 0,    1, 0, 0, 0],
    hat:         [0.7, 0, 0.5, 0, 0.7, 0, 0.5, 0, 0.7, 0, 0.5, 0, 0.7, 0, 0.5, 0.4],
    bassPattern: ['R', '-', '-', '-', 'R', '-', '5', '-', 'R', '-', '-', '-', '5', '-', '8', '-'],
    compStyle: 'arpeggio',
  },
  {
    id: 'jazz-swing',
    name: 'Jazz Ride Swing',
    genre: 'Jazz',
    stepsPerBar: 12,
    kick:        [0.6, 0, 0,  0, 0, 0,  0.5, 0, 0,  0, 0, 0],
    snare:       [0, 0, 0,  0.3, 0, 0.5, 0, 0, 0,  0.3, 0, 0],
    hat:         [0.9, 0, 0.4, 0.85, 0, 0.75, 0.9, 0, 0.4, 0.85, 0, 0.75],
    bassPattern: ['R', '-', '-', '3', '-', '-', '5', '-', '-', '8', '-', '-'],
    compStyle: 'pad',
  },
  {
    id: 'metal-drive',
    name: 'Double-Kick Metal',
    genre: 'Metal',
    stepsPerBar: 16,
    kick:        [1, 0, 0.9, 0,  1, 0, 0.9, 0,  1, 0, 0.9, 0,  1, 0, 0.9, 0.8],
    snare:       [0, 0, 0, 0,    1, 0, 0, 0,    0, 0, 0, 0,    1, 0, 0, 0],
    hat:         [0.9, 0, 0.7, 0, 0.9, 0, 0.7, 0, 0.9, 0, 0.7, 0, 0.9, 0, 0.7, 0],
    bassPattern: ['R', 'R', 'R', 'R', 'R', 'R', 'R', 'R', 'R', 'R', '5', 'R', 'R', 'R', '8', '5'],
    compStyle: 'chop',
  },
  {
    id: 'lofi-chill',
    name: 'Lo-Fi Chill Beat',
    genre: 'Lo-Fi',
    stepsPerBar: 16,
    kick:        [1, 0, 0, 0,  0, 0, 0, 0.65,  0, 0, 0.85, 0,  0, 0, 0, 0],
    snare:       [0, 0, 0, 0,  0.9, 0, 0, 0,  0, 0, 0, 0,     0.9, 0, 0, 0.25],
    hat:         [0.6, 0, 0.4, 0.2, 0.6, 0, 0.4, 0, 0.6, 0, 0.4, 0.2, 0.6, 0, 0.4, 0.3],
    bassPattern: ['R', '-', '-', '-', '-', '-', '-', '5', 'R', '-', '-', '-', '-', '-', '8', '-'],
    compStyle: 'pad',
  },
];

export type GuitarTone = 'clean' | 'warm' | 'crunch' | 'lead';
export type ChordVoice = 'clean-elec' | 'acoustic-steel' | 'rhodes-ep' | 'rock-power';
export type BassVoice = 'finger' | 'picked' | 'synth-sub';

export interface PedalboardState {
  drive: number;     // 0..1
  chorus: number;    // 0..1
  delayMix: number;  // 0..1
  delayTime: number; // 0.12..0.55 sec
  reverbMix: number; // 0..1
}

export type CabinetType = 'clean-twin' | 'vintage-4x12' | 'acoustic-di';

export interface AmpEQState {
  bass: number;   // -12..12 dB
  mid: number;    // -12..12 dB
  treble: number; // -12..12 dB
  cab: CabinetType;
}

class GuitarAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private guitarBus: GainNode | null = null;
  private fxDriveNode: WaveShaperNode | null = null;
  private fxChorusWet: GainNode | null = null;
  private fxDelayNode: DelayNode | null = null;
  private fxDelayWet: GainNode | null = null;
  private fxReverbWet: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private guitarTone: GuitarTone = 'clean';
  private chordVoice: ChordVoice = 'clean-elec';
  private bassVoice: BassVoice = 'finger';
  private liveAmpNodes: {
    stream: MediaStream;
    source: MediaStreamAudioSourceNode;
    bass: BiquadFilterNode;
    mid: BiquadFilterNode;
    treble: BiquadFilterNode;
    cabLp: BiquadFilterNode;
    gain: GainNode;
  } | null = null;
  private liveAmpGeneration = 0;
  private pedalFX: PedalboardState = {
    drive: 0,
    chorus: 0.12,
    delayMix: 0.12,
    delayTime: 0.32,
    reverbMix: 0.18,
  };
  private droneNodes: { oscs: OscillatorNode[]; gain: GainNode } | null = null;

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -6;
      comp.knee.value = 3;
      comp.ratio.value = 12;
      comp.attack.value = 0.003;
      comp.release.value = 0.12;
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.8;
      this.masterGain.connect(comp);
      comp.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);

      // Build Guitar Pedalboard FX Bus
      this.guitarBus = this.ctx.createGain();
      this.guitarBus.gain.value = 1.0;

      this.fxDriveNode = this.ctx.createWaveShaper();
      this.fxDriveNode.curve = this.makeDriveCurve(0);
      this.fxDriveNode.oversample = '2x';

      // Chorus LFO -> modulated delay
      const chorusDelay = this.ctx.createDelay();
      chorusDelay.delayTime.value = 0.018;
      const chorusLfo = this.ctx.createOscillator();
      chorusLfo.frequency.value = 1.6;
      const chorusDepth = this.ctx.createGain();
      chorusDepth.gain.value = 0.004;
      chorusLfo.connect(chorusDepth);
      chorusDepth.connect(chorusDelay.delayTime);
      chorusLfo.start();
      this.fxChorusWet = this.ctx.createGain();
      this.fxChorusWet.gain.value = this.pedalFX.chorus * 0.45;

      // Stereo-style feedback Delay
      this.fxDelayNode = this.ctx.createDelay(1.0);
      this.fxDelayNode.delayTime.value = this.pedalFX.delayTime;
      const delayFeedback = this.ctx.createGain();
      delayFeedback.gain.value = 0.32;
      this.fxDelayNode.connect(delayFeedback);
      delayFeedback.connect(this.fxDelayNode);
      this.fxDelayWet = this.ctx.createGain();
      this.fxDelayWet.gain.value = this.pedalFX.delayMix * 0.5;

      // Algorithmic Convolution Reverb
      const convolver = this.ctx.createConvolver();
      convolver.buffer = this.createImpulseResponse(this.ctx, 1.8, 2.6);
      this.fxReverbWet = this.ctx.createGain();
      this.fxReverbWet.gain.value = this.pedalFX.reverbMix * 0.55;

      // Routing
      this.guitarBus.connect(this.fxDriveNode);
      // Dry path
      this.fxDriveNode.connect(this.masterGain);
      // Chorus path
      this.fxDriveNode.connect(chorusDelay);
      chorusDelay.connect(this.fxChorusWet);
      this.fxChorusWet.connect(this.masterGain);
      // Delay path
      this.fxDriveNode.connect(this.fxDelayNode);
      this.fxDelayNode.connect(this.fxDelayWet);
      this.fxDelayWet.connect(this.masterGain);
      // Reverb path
      this.fxDriveNode.connect(convolver);
      convolver.connect(this.fxReverbWet);
      this.fxReverbWet.connect(this.masterGain);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private createImpulseResponse(ctx: AudioContext, durationSec: number, decay: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
      }
    }
    return impulse;
  }

  public getPedalboardFX(): PedalboardState {
    return { ...this.pedalFX };
  }

  public setPedalboardFX(next: Partial<PedalboardState>) {
    this.pedalFX = { ...this.pedalFX, ...next };
    const ctx = this.ensureContext();
    const t = ctx.currentTime;
    if (this.fxDriveNode) {
      this.fxDriveNode.curve = this.makeDriveCurve(this.pedalFX.drive * 48);
    }
    if (this.fxChorusWet) {
      this.fxChorusWet.gain.setTargetAtTime(this.pedalFX.chorus * 0.45, t, 0.02);
    }
    if (this.fxDelayNode) {
      this.fxDelayNode.delayTime.setTargetAtTime(this.pedalFX.delayTime, t, 0.02);
    }
    if (this.fxDelayWet) {
      this.fxDelayWet.gain.setTargetAtTime(this.pedalFX.delayMix * 0.55, t, 0.02);
    }
    if (this.fxReverbWet) {
      this.fxReverbWet.gain.setTargetAtTime(this.pedalFX.reverbMix * 0.6, t, 0.02);
    }
  }

  public async startLiveAmp(eq: AmpEQState): Promise<void> {
    this.stopLiveAmp();
    const generation = this.liveAmpGeneration;
    const ctx = this.ensureContext();
    if (!this.guitarBus) return;
    const { stream } = await requestAudioInput(true);
    if (generation !== this.liveAmpGeneration) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    const nodes: AudioNode[] = [];
    try {
      const source = ctx.createMediaStreamSource(stream);
      nodes.push(source);
      const hp = ctx.createBiquadFilter();
      nodes.push(hp);
      hp.type = 'highpass';
      hp.frequency.value = 75;

      const bass = ctx.createBiquadFilter();
      nodes.push(bass);
      bass.type = 'lowshelf';
      bass.frequency.value = 120;
      bass.gain.value = eq.bass;

      const mid = ctx.createBiquadFilter();
      nodes.push(mid);
      mid.type = 'peaking';
      mid.frequency.value = 780;
      mid.Q.value = 1.1;
      mid.gain.value = eq.mid;

      const treble = ctx.createBiquadFilter();
      nodes.push(treble);
      treble.type = 'highshelf';
      treble.frequency.value = 3200;
      treble.gain.value = eq.treble;

      const cabLp = ctx.createBiquadFilter();
      nodes.push(cabLp);
      cabLp.type = 'lowpass';
      cabLp.frequency.value =
        eq.cab === 'vintage-4x12' ? 3900 : eq.cab === 'clean-twin' ? 5400 : 12000;
      cabLp.Q.value = eq.cab === 'vintage-4x12' ? 1.8 : 0.7;

      const gain = ctx.createGain();
      nodes.push(gain);
      gain.gain.value = 0.85;

      source.connect(hp);
      hp.connect(bass);
      bass.connect(mid);
      mid.connect(treble);
      treble.connect(cabLp);
      cabLp.connect(gain);
      gain.connect(this.guitarBus);

      this.liveAmpNodes = { stream, source, bass, mid, treble, cabLp, gain };
    } catch (error) {
      nodes.forEach((node) => node.disconnect());
      stream.getTracks().forEach((track) => track.stop());
      throw error;
    }
  }

  public setLiveAmpEQ(eq: AmpEQState) {
    if (!this.liveAmpNodes || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.liveAmpNodes.bass.gain.setTargetAtTime(eq.bass, t, 0.02);
    this.liveAmpNodes.mid.gain.setTargetAtTime(eq.mid, t, 0.02);
    this.liveAmpNodes.treble.gain.setTargetAtTime(eq.treble, t, 0.02);
    this.liveAmpNodes.cabLp.frequency.setTargetAtTime(
      eq.cab === 'vintage-4x12' ? 3900 : eq.cab === 'clean-twin' ? 5400 : 12000,
      t,
      0.02
    );
  }

  public stopLiveAmp() {
    this.liveAmpGeneration += 1;
    if (!this.liveAmpNodes) return;
    try {
      Object.values(this.liveAmpNodes).forEach((node) => {
        if (node instanceof AudioNode) node.disconnect();
      });
    } catch {
      // Nodes may already have been disconnected by context shutdown.
    }
    this.liveAmpNodes.stream.getTracks().forEach((tr) => tr.stop());
    this.liveAmpNodes = null;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const bufferSize = ctx.sampleRate * 1.0;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public setMasterVolume(vol: number) {
    this.ensureContext();
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(Math.max(0, Math.min(1.2, vol)), this.ctx.currentTime, 0.02);
    }
  }

  public setGuitarTone(tone: GuitarTone) {
    this.guitarTone = tone;
  }

  public setChordVoice(voice: ChordVoice) {
    this.chordVoice = voice;
  }

  public setBassVoice(voice: BassVoice) {
    this.bassVoice = voice;
  }

  private makeDriveCurve(amount: number): Float32Array<ArrayBuffer> {
    const samples = 256;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  public startDrone(rootPc: number) {
    this.stopDrone();
    const ctx = this.ensureContext();
    if (!this.masterGain) return;
    const t = ctx.currentTime;
    const rootMidi = 48 + mod12(rootPc);
    const freqs = [midiToFreq(rootMidi - 12), midiToFreq(rootMidi), midiToFreq(rootMidi + 7)];

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 520;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.14, t + 0.35);

    const oscs = freqs.map((f, idx) => {
      const o = ctx.createOscillator();
      o.type = idx === 0 ? 'sine' : 'triangle';
      o.frequency.setValueAtTime(f, t);
      o.connect(filter);
      o.start(t);
      return o;
    });

    filter.connect(gain);
    gain.connect(this.masterGain);
    this.droneNodes = { oscs, gain };
  }

  public stopDrone() {
    if (!this.droneNodes || !this.ctx) return;
    const { oscs, gain } = this.droneNodes;
    const t = this.ctx.currentTime;
    gain.gain.setTargetAtTime(0.0001, t, 0.08);
    window.setTimeout(() => {
      oscs.forEach((o) => {
        try {
          o.stop();
        } catch {
          // already stopped
        }
      });
    }, 300);
    this.droneNodes = null;
  }

  /** Plucked electric/acoustic guitar tone with selectable amp character */
  public playGuitarNote(
    midi: number,
    duration = 1.2,
    volume = 0.38,
    when?: number,
    articulation: '' | 'h' | 'p' | '/' | 'b' | '~' | 'x' = ''
  ) {
    const ctx = this.ensureContext();
    if (!this.masterGain) return;
    const t = Math.max(ctx.currentTime, when ?? ctx.currentTime);
    const safeDuration = Math.max(0.035, duration);
    const freq = midiToFreq(midi);

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc2.type = 'sawtooth';
    const startFreq = articulation === '/' ? freq * Math.pow(2, -2 / 12) : freq;
    osc1.frequency.setValueAtTime(startFreq, t);
    osc2.frequency.setValueAtTime(startFreq * 1.001, t);
    if (articulation === '/' || articulation === 'b') {
      osc1.frequency.linearRampToValueAtTime(freq * (articulation === 'b' ? Math.pow(2, 2 / 12) : 1), t + 0.11);
      osc2.frequency.linearRampToValueAtTime(freq * (articulation === 'b' ? Math.pow(2, 2 / 12) : 1) * 1.001, t + 0.11);
    } else if (articulation === '~') {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = 5.5;
      depth.gain.value = freq * 0.012;
      lfo.connect(depth);
      depth.connect(osc1.frequency);
      depth.connect(osc2.frequency);
      lfo.start(t + 0.08);
      lfo.stop(t + safeDuration);
      lfo.onended = () => {
        lfo.disconnect();
        depth.disconnect();
      };
    }

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const maxCutoff =
      this.guitarTone === 'warm'
        ? Math.min(2200, freq * 3.5)
        : this.guitarTone === 'lead'
          ? Math.min(4800, freq * 8)
          : Math.min(5500, freq * 7);
    filter.frequency.setValueAtTime(maxCutoff, t);
    filter.frequency.exponentialRampToValueAtTime(
      articulation === 'x' ? Math.max(250, freq * 1.1) : Math.max(320, freq * 1.6),
      t + Math.max(0.02, safeDuration * 0.7)
    );
    filter.Q.value = this.guitarTone === 'lead' ? 2.8 : 1.5;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    const attack = articulation === 'h' || articulation === 'p' ? 0.003 : 0.004;
    const peak = Math.max(0.0001, volume);
    gain.gain.linearRampToValueAtTime(peak, t + attack);
    const decayDuration = articulation === 'x'
      ? safeDuration * 0.12
      : Math.min(safeDuration * 0.35, 0.14);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, peak * 0.45),
      t + Math.max(attack + 0.001, decayDuration)
    );
    const releaseAt = articulation === 'x' ? 0.22 : articulation === 'h' || articulation === 'p' ? 0.48 : 0.86;
    gain.gain.setTargetAtTime(0.0001, t + safeDuration * releaseAt, 0.012);

    const mix1 = ctx.createGain();
    const mix2 = ctx.createGain();
    mix1.gain.value = 0.65;
    mix2.gain.value = this.guitarTone === 'warm' ? 0.15 : 0.35;

    osc1.connect(mix1);
    osc2.connect(mix2);
    mix1.connect(filter);
    mix2.connect(filter);

    let shaper: WaveShaperNode | null = null;
    if (this.guitarTone === 'crunch' || this.guitarTone === 'lead') {
      shaper = ctx.createWaveShaper();
      shaper.curve = this.makeDriveCurve(this.guitarTone === 'lead' ? 32 : 12);
      shaper.oversample = '2x';
      filter.connect(shaper);
      shaper.connect(gain);
    } else {
      filter.connect(gain);
    }

    gain.connect(this.guitarBus ?? this.masterGain);

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + safeDuration + 0.05);
    osc2.stop(t + safeDuration + 0.05);
    const disconnect = () => {
      osc1.disconnect();
      osc2.disconnect();
      mix1.disconnect();
      mix2.disconnect();
      filter.disconnect();
      shaper?.disconnect();
      gain.disconnect();
    };
    osc1.onended = disconnect;
  }

  /** Play an individual strumming or fingerpicking articulation hit for a chord */
  public playStrumHit(
    chordSymbol: string,
    hitType: string,
    durationSec: number,
    volume: number,
    when?: number
  ) {
    if (hitType === '-') return;
    const ctx = this.ensureContext();
    const t = Math.max(ctx.currentTime, when ?? ctx.currentTime);
    const parsed = parseChordSymbol(chordSymbol);
    if (!parsed) return;

    // Muted percussive chuck
    if (hitType === 'x') {
      if (this.noiseBuffer && this.guitarBus) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1400;
        bp.Q.value = 1.6;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(volume * 0.28, t + 0.003);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
        src.connect(bp);
        bp.connect(g);
        g.connect(this.guitarBus);
        src.start(t);
        src.stop(t + 0.06);
        src.onended = () => {
          src.disconnect();
          bp.disconnect();
          g.disconnect();
        };
      }
      return;
    }

    const rootMidi = 48 + mod12(parsed.rootPc);
    const voicing = parsed.intervals.map((iv, idx) => {
      let m = rootMidi + iv;
      if (idx > 0 && m < rootMidi + 3) m += 12;
      return m;
    });
    if (voicing.length < 4) voicing.push(voicing[0] + 12);

    if (hitType === 'B' || hitType === 'P') {
      this.playGuitarNote(voicing[0], Math.max(0.35, durationSec * 1.4), volume * 0.36, t);
    } else if (hitType === 'I') {
      this.playGuitarNote(voicing[1 % voicing.length], Math.max(0.35, durationSec * 1.2), volume * 0.3, t);
    } else if (hitType === 'M') {
      this.playGuitarNote(voicing[2 % voicing.length], Math.max(0.35, durationSec * 1.2), volume * 0.3, t);
    } else if (hitType === 'A') {
      this.playGuitarNote(voicing[3 % voicing.length], Math.max(0.35, durationSec * 1.2), volume * 0.32, t);
    } else if (hitType === 'U') {
      // Upstroke: reverse high-to-low, slightly brighter & quicker
      const rev = [...voicing].reverse();
      rev.forEach((m, i) => {
        this.playGuitarNote(m, Math.max(0.28, durationSec), volume * 0.22, t + i * 0.009);
      });
    } else {
      // Downstroke ('D')
      voicing.forEach((m, i) => {
        this.playGuitarNote(m, Math.max(0.35, durationSec * 1.2), volume * 0.25, t + i * 0.014);
      });
    }
  }

  public playAudioBuffer(buffer: AudioBuffer, volume = 0.85, when?: number): AudioBufferSourceNode | null {
    const ctx = this.ensureContext();
    if (!this.masterGain) return null;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    const t = Math.max(ctx.currentTime, when ?? ctx.currentTime);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.004);
    gain.gain.setValueAtTime(volume, t + Math.max(0.005, buffer.duration - 0.012));
    gain.gain.linearRampToValueAtTime(0.0001, t + buffer.duration);
    src.connect(gain);
    gain.connect(this.guitarBus ?? this.masterGain);
    src.start(t);
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
    };
    return src;
  }

  /** Pure reference tuner tone */
  public playReferenceTone(freq: number, duration = 1.8) {
    const ctx = this.ensureContext();
    if (!this.masterGain) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const oscHarm = ctx.createOscillator();
    osc.type = 'sine';
    oscHarm.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    oscHarm.frequency.setValueAtTime(freq * 2, t);

    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    g1.gain.value = 0.85;
    g2.gain.value = 0.12;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.32, t + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    osc.connect(g1);
    oscHarm.connect(g2);
    g1.connect(env);
    g2.connect(env);
    env.connect(this.masterGain);

    osc.start(t);
    oscHarm.start(t);
    osc.stop(t + duration + 0.05);
    oscHarm.stop(t + duration + 0.05);
  }

  /** Strum or arpeggiate a sequence of MIDI notes */
  public playGuitarChord(midis: number[], duration = 1.5, volume = 0.24, spreadSec = 0.028, when?: number) {
    const ctx = this.ensureContext();
    const t = Math.max(ctx.currentTime, when ?? ctx.currentTime);
    midis.forEach((m, idx) => {
      this.playGuitarNote(m, duration, volume, t + idx * spreadSec);
    });
  }

  /** Play backing chord by symbol */
  public playChordComp(
    chordSymbol: string,
    durationSec: number,
    volume: number,
    style: DrumGroove['compStyle'],
    when?: number
  ) {
    const parsed = parseChordSymbol(chordSymbol);
    if (!parsed) return;
    const ctx = this.ensureContext();
    const t = Math.max(ctx.currentTime, when ?? ctx.currentTime);
    if (!this.masterGain) return;

    // Build voicing around C3 (48) .. C5 (72)
    const rootMidi = 48 + mod12(parsed.rootPc);
    let voicing = parsed.intervals.map((iv, idx) => {
      let m = rootMidi + iv;
      if (idx > 0 && m < rootMidi + 3) m += 12;
      return m;
    });

    if (this.chordVoice === 'rock-power') {
      voicing = [rootMidi - 12, rootMidi - 5, rootMidi];
    }

    if (style === 'pad' || this.chordVoice === 'rhodes-ep') {
      voicing.forEach((midi) => {
        const osc = ctx.createOscillator();
        osc.type = this.chordVoice === 'rhodes-ep' ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(midiToFreq(midi), t);

        const tine = ctx.createOscillator();
        tine.type = 'triangle';
        tine.frequency.setValueAtTime(midiToFreq(midi) * 2, t);
        const tineGain = ctx.createGain();
        tineGain.gain.setValueAtTime(this.chordVoice === 'rhodes-ep' ? volume * 0.14 : 0.0001, t);
        tineGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = this.chordVoice === 'rhodes-ep' ? 2400 : 1400;

        const safeEnd = t + Math.max(0.12, durationSec);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(volume * 0.18, t + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, safeEnd);

        osc.connect(filter);
        tine.connect(tineGain);
        tineGain.connect(filter);
        filter.connect(gain);
        gain.connect(this.masterGain!);
        osc.start(t);
        tine.start(t);
        osc.stop(safeEnd + 0.04);
        tine.stop(t + 0.22);
      });
    } else if (this.chordVoice === 'acoustic-steel') {
      voicing.forEach((midi, i) => {
        const startAt = t + i * 0.02;
        const endAt = t + Math.max(i * 0.02 + 0.08, Math.min(1.6, durationSec));
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(midiToFreq(midi), startAt);
        const hp = ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.value = 1800;
        hp.Q.value = 0.7;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, startAt);
        g.gain.linearRampToValueAtTime(volume * 0.2, startAt + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, endAt);
        osc.connect(hp);
        hp.connect(g);
        g.connect(this.masterGain!);
        osc.start(startAt);
        osc.stop(endAt + 0.04);
      });
    } else if (style === 'arpeggio') {
      const step = Math.min(0.22, durationSec / Math.max(4, voicing.length));
      voicing.forEach((m, i) => {
        this.playGuitarNote(m, Math.max(0.5, durationSec - i * step), volume * 0.24, t + i * step);
      });
    } else if (style === 'chop') {
      this.playGuitarChord(voicing, Math.min(0.35, durationSec * 0.6), volume * 0.22, 0.012, t);
    } else {
      this.playGuitarChord(voicing, durationSec * 0.95, volume * 0.22, 0.025, t);
    }
  }

  public playBassNote(midi: number, durationSec: number, volume: number, when?: number) {
    const ctx = this.ensureContext();
    if (!this.masterGain) return;
    const t = Math.max(ctx.currentTime, when ?? ctx.currentTime);
    const freq = midiToFreq(midi);

    const osc = ctx.createOscillator();
    osc.type = this.bassVoice === 'synth-sub' ? 'triangle' : 'sawtooth';
    osc.frequency.setValueAtTime(freq, t);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq, t);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const startCut = this.bassVoice === 'picked' ? 1450 : this.bassVoice === 'synth-sub' ? 380 : 650;
    filter.frequency.setValueAtTime(startCut, t);
    filter.frequency.exponentialRampToValueAtTime(160, t + Math.min(0.25, durationSec));

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume * 0.44, t + (this.bassVoice === 'picked' ? 0.004 : 0.012));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + durationSec);

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    osc.start(t);
    sub.start(t);
    osc.stop(t + durationSec + 0.04);
    sub.stop(t + durationSec + 0.04);
  }

  public playDrumHit(type: 'kick' | 'snare' | 'hat' | 'openhat', velocity: number, volume: number, when?: number) {
    const ctx = this.ensureContext();
    if (!this.masterGain || velocity <= 0) return;
    const t = Math.max(ctx.currentTime, when ?? ctx.currentTime);
    const v = velocity * volume;

    if (type === 'kick') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, t);
      osc.frequency.exponentialRampToValueAtTime(46, t + 0.11);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(v * 0.85, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.3);
    } else if (type === 'snare') {
      if (this.noiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 1100;
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.0001, t);
        nGain.gain.linearRampToValueAtTime(v * 0.42, t + 0.004);
        nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        noise.connect(hp);
        hp.connect(nGain);
        nGain.connect(this.masterGain);
        noise.start(t);
        noise.stop(t + 0.18);
      }
      const body = ctx.createOscillator();
      body.type = 'triangle';
      body.frequency.setValueAtTime(195, t);
      body.frequency.exponentialRampToValueAtTime(115, t + 0.07);
      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(0.0001, t);
      bGain.gain.linearRampToValueAtTime(v * 0.45, t + 0.004);
      bGain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      body.connect(bGain);
      bGain.connect(this.masterGain);
      body.start(t);
      body.stop(t + 0.13);
    } else {
      // hat or openhat
      if (this.noiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = type === 'openhat' ? 5500 : 7200;
        const gain = ctx.createGain();
        const dur = type === 'openhat' ? 0.28 : 0.055;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(v * 0.22, t + 0.003);
        gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
        noise.connect(hp);
        hp.connect(gain);
        gain.connect(this.masterGain);
        noise.start(t);
        noise.stop(t + dur + 0.02);
      }
    }
  }

  public playMetronomeClick(accent: boolean, volume: number, when?: number) {
    const ctx = this.ensureContext();
    if (!this.masterGain) return;
    const t = Math.max(ctx.currentTime, when ?? ctx.currentTime);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(accent ? 1480 : 980, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume * (accent ? 0.42 : 0.26), t + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.055);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }
}

export const audioEngine = new GuitarAudioEngine();

/**
 * Autocorrelation pitch detector for real-time guitar tuner.
 * Returns frequency in Hz or -1 if signal is too quiet / noisy.
 */
export function detectPitchAutocorrelation(buffer: Float32Array, sampleRate: number): number {
  const size = buffer.length;
  if (size < 32 || !Number.isFinite(sampleRate) || sampleRate <= 0) return -1;
  let rms = 0;
  for (let i = 0; i < size; i++) {
    if (!Number.isFinite(buffer[i])) return -1;
    rms += buffer[i] * buffer[i];
  }
  rms = Math.sqrt(rms / size);
  if (rms < 0.012) return -1;
  // Search only plausible periods, keeping the per-frame work bounded. Normalize
  // each lag so long lags are not unfairly penalized by having fewer samples.
  const minLag = Math.max(2, Math.floor(sampleRate / 1400));
  const maxLag = Math.min(size - 2, Math.ceil(sampleRate / 55));
  if (maxLag <= minLag) return -1;
  const scoreAt = (lag: number) => {
    let cross = 0;
    let energyA = 0;
    let energyB = 0;
    const limit = size - lag;
    for (let i = 0; i < limit; i++) {
      const a = buffer[i];
      const b = buffer[i + lag];
      cross += a * b;
      energyA += a * a;
      energyB += b * b;
    }
    return energyA > 0 && energyB > 0 ? cross / Math.sqrt(energyA * energyB) : 0;
  };
  const scores = new Float32Array(maxLag + 1);
  let bestLag = -1;
  let bestScore = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const score = scoreAt(lag);
    scores[lag] = score;
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }
  if (bestLag < 0 || bestScore < 0.55) return -1;
  // Periodic signals also correlate strongly at integer multiples of a period.
  // Prefer the earliest strong local peak to avoid octave/subharmonic errors.
  for (let lag = minLag + 1; lag < bestLag; lag++) {
    if (scores[lag] >= bestScore * 0.9 && scores[lag] >= scores[lag - 1] && scores[lag] >= scores[lag + 1]) {
      bestLag = lag;
      bestScore = scores[lag];
      break;
    }
  }
  const left = scoreAt(bestLag - 1);
  const center = bestScore;
  const right = scoreAt(bestLag + 1);
  const denom = left - 2 * center + right;
  const shift = Math.abs(denom) > 1e-9 ? 0.5 * (left - right) / denom : 0;
  const period = bestLag + Math.max(-0.5, Math.min(0.5, shift));
  const freq = sampleRate / period;
  if (freq < 55 || freq > 1400) return -1;
  return freq;
}

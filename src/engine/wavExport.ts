import type { SongProject } from './theory';
import { STRUM_PATTERNS, midiToFreq, mod12, parseChordSymbol } from './theory';
import { DRUM_GROOVES } from './audioEngine';
import { generatePlateImpulsePcm, scheduleKarplusPluck } from './karplusStrong';

export function normalizeAudioBufferInPlace(buffer: Pick<AudioBuffer, 'numberOfChannels' | 'getChannelData'>): number {
  let peak = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    for (const sample of buffer.getChannelData(channel)) {
      if (Number.isFinite(sample)) peak = Math.max(peak, Math.abs(sample));
    }
  }
  if (peak === 0) return 0;
  const gain = Math.pow(10, -1 / 20) / peak;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) data[i] = Number.isFinite(data[i]) ? data[i] * gain : 0;
  }
  return gain;
}

export function encodeWavFromAudioBuffer(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numSamples = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numSamples * blockAlign;
  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let pos = 44;
  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }
  for (let i = 0; i < numSamples; i++) {
    for (let c = 0; c < numChannels; c++) {
      const rawSample = channels[c][i];
      const sample = Number.isFinite(rawSample) ? Math.max(-1, Math.min(1, rawSample)) : 0;
      view.setInt16(pos, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      pos += 2;
    }
  }

  return new Blob([ab], { type: 'audio/wav' });
}

function scheduleOfflineNote(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  midi: number,
  t: number,
  dur: number,
  vol: number,
  isBass = false,
  reverbSend?: AudioNode
) {
  const freq = midiToFreq(midi);

  // Guitar voices render through the same Karplus-Strong physical model as
  // the real-time engine, so offline WAV tone matches live playback.
  if (!isBass) {
    scheduleKarplusPluck(ctx, dest, freq, {
      at: t,
      durationSec: dur,
      volume: vol,
      tone: 'clean-electric',
      sendTo: reverbSend,
    });
    return;
  }

  // Bass: KS harmonic pluck attack over the sustained filtered sub.
  scheduleKarplusPluck(ctx, dest, freq, {
    at: t,
    durationSec: Math.min(0.5, dur),
    volume: vol * 0.5,
    tone: 'clean-electric',
    pickPosition: 0.3,
    sendTo: reverbSend,
  });

  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(freq, t);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(isBass ? 420 : Math.min(4800, freq * 6), t);
  filter.frequency.exponentialRampToValueAtTime(isBass ? 140 : Math.max(300, freq * 1.5), t + dur * 0.7);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  osc.connect(filter);
  filter.connect(g);
  g.connect(dest);
  if (reverbSend) g.connect(reverbSend);
  osc.start(t);
  osc.stop(t + dur + 0.04);
}

function scheduleOfflineDrum(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  noiseBuf: AudioBuffer,
  type: 'kick' | 'snare' | 'hat',
  t: number,
  vel: number,
  reverbSend?: AudioNode
) {
  if (type === 'kick') {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(46, t + 0.11);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel * 0.65, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    osc.connect(g);
    g.connect(dest);
    if (reverbSend) g.connect(reverbSend);
    osc.start(t);
    osc.stop(t + 0.27);

    // Beater click transient (matches the real-time kit).
    const click = ctx.createBufferSource();
    click.buffer = noiseBuf;
    const clickHp = ctx.createBiquadFilter();
    clickHp.type = 'highpass';
    clickHp.frequency.value = 2600;
    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(0.0001, t);
    clickGain.gain.linearRampToValueAtTime(vel * 0.4, t + 0.002);
    clickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.016);
    click.connect(clickHp);
    clickHp.connect(clickGain);
    clickGain.connect(dest);
    click.start(t);
    click.stop(t + 0.03);
  } else if (type === 'snare') {
    const layers: { type: BiquadFilterType; freq: number; gain: number; decay: number }[] = [
      { type: 'bandpass', freq: 1900, gain: 0.22, decay: 0.09 },
      { type: 'highpass', freq: 1400, gain: 0.35, decay: 0.16 },
    ];
    for (const layer of layers) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const filter = ctx.createBiquadFilter();
      filter.type = layer.type;
      filter.frequency.value = layer.freq;
      if (layer.type === 'bandpass') filter.Q.value = 0.9;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vel * layer.gain, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.001, t + layer.decay);
      src.connect(filter);
      filter.connect(g);
      g.connect(dest);
      if (reverbSend) g.connect(reverbSend);
      src.start(t);
      src.stop(t + layer.decay + 0.02);
    }
  } else {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel * 0.18, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.connect(hp);
    hp.connect(g);
    g.connect(dest);
    if (reverbSend) g.connect(reverbSend);
    src.start(t);
    src.stop(t + 0.06);
  }
}

/**
 * OfflineAudioContext renderer: turns a full SongProject into a downloadable 44.1kHz WAV file.
 */
export async function renderSongToWavBlob(song: SongProject, stringsMidi: number[]): Promise<Blob> {
  const sampleRate = 44100;
  const bpm = Number.isFinite(song.bpm) ? Math.max(40, Math.min(300, song.bpm)) : 120;
  const secPerBeat = 60 / bpm;

  let totalBeats = 0;
  for (const sec of song.sections) {
    const beatsPerChord = Number.isFinite(sec.beatsPerChord) ? Math.max(1, sec.beatsPerChord) : 4;
    const repeats = Number.isFinite(sec.repeats) ? Math.max(1, Math.floor(sec.repeats)) : 1;
    totalBeats += sec.chords.length * beatsPerChord * repeats;
  }
  const totalSec = Math.max(1, totalBeats * secPerBeat + 5.5);
  if (!Number.isFinite(totalSec) || totalSec > 600) {
    throw new RangeError('Song WAV export is limited to 10 minutes. Shorten the arrangement and try again.');
  }
  const ctx = new OfflineAudioContext(2, Math.ceil(totalSec * sampleRate), sampleRate);

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -6;
  comp.knee.value = 3;
  comp.ratio.value = 12;
  comp.attack.value = 0.003;
  comp.release.value = 0.12;
  comp.connect(ctx.destination);
  const master = ctx.createGain();
  master.gain.value = 0.8;
  master.connect(comp);
  const plate = generatePlateImpulsePcm(sampleRate, 3, 3.2);
  const impulse = ctx.createBuffer(2, plate.left.length, sampleRate);
  impulse.copyToChannel(plate.left, 0);
  impulse.copyToChannel(plate.right, 1);
  const convolver = ctx.createConvolver();
  convolver.buffer = impulse;
  const reverbWet = ctx.createGain();
  reverbWet.gain.value = 0.075;
  convolver.connect(reverbWet);
  reverbWet.connect(comp);

  const noiseBuf = ctx.createBuffer(1, sampleRate, sampleRate);
  const nData = noiseBuf.getChannelData(0);
  for (let i = 0; i < sampleRate; i++) nData[i] = Math.random() * 2 - 1;

  const groove = DRUM_GROOVES.find((g) => g.id === song.grooveId) ?? DRUM_GROOVES[0];
  let cursorTime = 0.05;

  for (const sec of song.sections) {
    const beatsPerChord = Number.isFinite(sec.beatsPerChord) ? Math.max(1, sec.beatsPerChord) : 4;
    const repeats = Number.isFinite(sec.repeats) ? Math.max(1, Math.floor(sec.repeats)) : 1;
    const strumPat = STRUM_PATTERNS.find((p) => p.id === sec.strumPatternId) ?? STRUM_PATTERNS[0];
    const energyGain = sec.energy === 'low' ? 0.5 : sec.energy === 'medium' ? 0.75 : 0.95;

    for (let rep = 0; rep < repeats; rep++) {
      const secStartTime = cursorTime;

      for (const ch of sec.chords) {
        const barDur = beatsPerChord * secPerBeat;
        const parsed = parseChordSymbol(ch);

        // Strummed guitar hits
        if (parsed) {
          const rootMidi = 48 + mod12(parsed.rootPc);
          const voicing = parsed.intervals.map((iv, idx) => {
            let m = rootMidi + iv;
            if (idx > 0 && m < rootMidi + 3) m += 12;
            return m;
          });
          const eighthDur = barDur / 8;
          strumPat.hits.forEach((hit, hIdx) => {
            if (hit === '-') return;
            const ht = cursorTime + hIdx * eighthDur;
            if (hit === 'B' || hit === 'P') {
              scheduleOfflineNote(ctx, master, voicing[0], ht, eighthDur * 1.4, 0.25 * energyGain, false, convolver);
            } else {
              voicing.forEach((m, vIdx) => {
                scheduleOfflineNote(ctx, master, m, ht + vIdx * 0.015, eighthDur * 1.2, 0.16 * energyGain, false, convolver);
              });
            }
          });
        }

        // Drums & Bass
        const stepDur = barDur / groove.stepsPerBar;
        for (let s = 0; s < groove.stepsPerBar; s++) {
          const st = cursorTime + s * stepDur;
          if (sec.energy !== 'low') {
            if (groove.kick[s] > 0) scheduleOfflineDrum(ctx, master, noiseBuf, 'kick', st, groove.kick[s] * energyGain, convolver);
            if (groove.snare[s] > 0) scheduleOfflineDrum(ctx, master, noiseBuf, 'snare', st, groove.snare[s] * energyGain, convolver);
            const bTok = groove.bassPattern[s % groove.bassPattern.length];
            if (bTok !== '-' && parsed) {
              const bRoot = 36 + mod12(parsed.bassPc);
              const off = bTok === '5' ? 7 : bTok === '8' ? 12 : bTok === '3' ? 4 : 0;
              scheduleOfflineNote(ctx, master, bRoot + off, st, stepDur * 1.4, 0.26 * energyGain, true, convolver);
            }
          }
          if (groove.hat[s] > 0) scheduleOfflineDrum(ctx, master, noiseBuf, 'hat', st, groove.hat[s] * energyGain, convolver);
        }

        cursorTime += barDur;
      }

      // Section Riff
      if (sec.riffSteps && sec.riffSteps.some(Boolean)) {
        const secDur = sec.chords.length * beatsPerChord * secPerBeat;
        const rStepDur = secDur / sec.riffSteps.length;
        sec.riffSteps.forEach((rs, idx) => {
          if (!rs) return;
          if (!Number.isInteger(rs.stringIndex) || rs.stringIndex < 0 || rs.stringIndex >= stringsMidi.length ||
              !Number.isFinite(rs.fret) || rs.fret < 0 || rs.fret > 36) return;
          const midi = stringsMidi[rs.stringIndex] + rs.fret;
          scheduleOfflineNote(ctx, master, midi, secStartTime + idx * rStepDur, rStepDur * 1.2, 0.28, false, convolver);
        });
      }
    }
  }

  const rendered = await ctx.startRendering();
  normalizeAudioBufferInPlace(rendered);
  return encodeWavFromAudioBuffer(rendered);
}

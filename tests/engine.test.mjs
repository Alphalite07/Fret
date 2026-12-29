import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCALES,
  TUNING_PRESETS,
  findChordVoicings,
  generateLickInWindow,
  getCagedWindows,
  getThreeNpsNotes,
  noteName,
  parseChordSymbol,
} from '../src/engine/theory.ts';
import { detectPitchAutocorrelation, normalizeGuitarTone } from '../src/engine/audioEngine.ts';
import {
  KarplusPcmCache,
  generateKarplusStrongPcm,
  generatePlateImpulsePcm,
  getKarplusPcm,
} from '../src/engine/karplusStrong.ts';
import { timeStretchPcmAsync, wsolaTimeStretch } from '../src/engine/audioStretch.ts';
import { analyzeTrackPcm } from '../src/engine/trackAnalyzer.ts';
import { buildSongMidiBlob } from '../src/engine/midiExport.ts';
import {
  ChordStabilityVoter,
  PitchStabilizer,
  ThreeFrameNoteLock,
  computeCalibratedGate,
  computeSpectralFlatness,
  isTonalGuitarFrame,
  median,
} from '../src/engine/audioDsp.ts';
import { encodeWavFromAudioBuffer, normalizeAudioBufferInPlace } from '../src/engine/wavExport.ts';
import { parseAsciiTab, parseGuitarProFile } from '../src/engine/tabImporter.ts';

test('enharmonic naming and chord parsing stay stable', () => {
  assert.equal(noteName(10, true), 'Bb');
  assert.equal(noteName(6, false), 'F#');
  assert.equal(parseChordSymbol('Bbmaj7')?.rootPc, 10);
});

test('all tuning presets have playable string pitches', () => {
  assert.ok(TUNING_PRESETS.length >= 20);
  for (const tuning of TUNING_PRESETS) {
    assert.ok(tuning.stringsMidi.length >= 4, tuning.id);
    assert.ok(tuning.stringsMidi.every((midi) => Number.isInteger(midi) && midi >= 0 && midi <= 127), tuning.id);
  }
});

test('CAGED skeleton indexes the six string guitar core in 7 and 8 string tunings', () => {
  for (const [id, expectedLowestCoreString] of [['7-standard', 1], ['8-standard', 2]]) {
    const tuning = TUNING_PRESETS.find((item) => item.id === id);
    assert.ok(tuning);
    const windows = getCagedWindows(0, tuning.stringsMidi, 24);
    assert.ok(windows.length > 0);
    assert.ok(windows.every((win) => win.chordSkeleton.every((note) => note.stringIndex >= expectedLowestCoreString)));
  }
});

test('neck theory helpers stay within 4, 6, 7, and 8 string tunings', () => {
  for (const stringCount of [4, 6, 7, 8]) {
    const tuning = TUNING_PRESETS.find((item) => item.stringsMidi.length === stringCount);
    assert.ok(tuning, `${stringCount}-string tuning exists`);

    const windows = getCagedWindows(0, tuning.stringsMidi, 24);
    assert.ok(windows.length > 0);
    assert.ok(windows.every((window) =>
      window.chordSkeleton.every((note) => note.stringIndex >= 0 && note.stringIndex < stringCount)
    ));

    const threeNps = getThreeNpsNotes(0, SCALES[0].intervals, tuning.stringsMidi, 0, 20);
    assert.ok(Array.from(threeNps).every((key) => Number(key.split('-')[0]) < stringCount));

    const voicings = findChordVoicings('C', tuning.stringsMidi);
    assert.ok(voicings.every((voicing) => voicing.frets.length === stringCount));

    const lick = generateLickInWindow(0, SCALES[0], tuning.stringsMidi, 0, 12, 'pentatonic-run', null, 3);
    assert.ok(lick.every((step) =>
      step.hits.every((hit) => hit.stringIndex >= 0 && hit.stringIndex < stringCount)
    ));
  }
});

test('pitch detector handles common sample rates, quiet signals, and invalid input', () => {
  for (const sampleRate of [44100, 48000]) {
    const signal = new Float32Array(4096);
    for (let i = 0; i < signal.length; i++) signal[i] = 0.04 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    const detected = detectPitchAutocorrelation(signal, sampleRate);
    assert.ok(Math.abs(detected - 440) < 2, `${sampleRate}: ${detected}`);
  }
  assert.equal(detectPitchAutocorrelation(new Float32Array(16), 44100), -1);
  assert.equal(detectPitchAutocorrelation(new Float32Array([NaN, 0]), 44100), -1);
});

test('MIDI exporter writes a format 1 file with tempo and balanced note messages', async () => {
  const song = {
    id: 'test', title: 'Test', keyRootPc: 0, isMinorKey: false, bpm: 120, grooveId: 'rock-ballad',
    sections: [{
      id: 'verse', type: 'Verse', label: 'Verse', chords: ['C', 'Am'], beatsPerChord: 4, repeats: 1,
      energy: 'medium', strumPatternId: 'down-up-eighths', lyrics: '',
    }],
  };
  const bytes = new Uint8Array(await buildSongMidiBlob(song, TUNING_PRESETS[0].stringsMidi).arrayBuffer());
  assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), 'MThd');
  assert.equal(bytes[8], 0);
  assert.equal(bytes[9], 1);
  assert.equal(new TextDecoder().decode(bytes.slice(14, 18)), 'MTrk');
  const midiMessages = bytes.filter((byte) => (byte & 0xf0) === 0x80 || (byte & 0xf0) === 0x90);
  assert.ok(midiMessages.some((byte) => (byte & 0xf0) === 0x90));
  assert.ok(midiMessages.some((byte) => (byte & 0xf0) === 0x80));
  assert.ok(bytes.some((byte, index) => byte === 0x99 && bytes[index + 1] === 36));
  assert.ok(bytes.some((byte, index) => byte === 0xff && bytes[index + 1] === 0x58));
  assert.ok(new TextDecoder().decode(bytes).includes('Drums - Channel 10'));
});

test('pitch stabilizer rejects isolated octave jumps and chord voter waits for stability', () => {
  const stabilizer = new PitchStabilizer();
  assert.ok(Math.abs(stabilizer.push(440) - 440) < 0.1);
  assert.equal(stabilizer.push(880), null);
  assert.ok(Math.abs(stabilizer.push(441) - 440.5) < 1);
  assert.equal(median([100, 101, 1000, 99, 102]), 101);

  const voter = new ChordStabilityVoter();
  assert.equal(voter.push('C'), null);
  assert.equal(voter.push('G'), null);
  assert.equal(voter.push('C'), null);
  assert.equal(voter.push('C'), 'C');
});

test('WAV normalization targets -1 dBFS and produces a valid PCM RIFF header', async () => {
  const channel = new Float32Array([0.25, -1, 0.5]);
  const buffer = {
    numberOfChannels: 1,
    sampleRate: 44100,
    length: channel.length,
    getChannelData: () => channel,
  };
  normalizeAudioBufferInPlace(buffer);
  assert.ok(Math.abs(Math.max(...channel.map(Math.abs)) - 10 ** (-1 / 20)) < 1e-6);
  const bytes = new Uint8Array(await encodeWavFromAudioBuffer(buffer).arrayBuffer());
  const view = new DataView(bytes.buffer);
  assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), 'RIFF');
  assert.equal(new TextDecoder().decode(bytes.slice(8, 12)), 'WAVE');
  assert.equal(view.getUint32(40, true), channel.length * 2);
  assert.ok(Math.abs(view.getInt16(46, true) / 32768 + 10 ** (-1 / 20)) < 0.0001);
});

/* ------------------------------------------------------------------ */
/* Karplus-Strong plucked string engine                                */
/* ------------------------------------------------------------------ */

function pcmRms(samples) {
  let sum = 0;
  for (const v of samples) sum += v * v;
  return Math.sqrt(sum / Math.max(1, samples.length));
}

function zeroCrossingRate(samples) {
  let crossings = 0;
  for (let i = 1; i < samples.length; i++) {
    if ((samples[i - 1] < 0) !== (samples[i] < 0)) crossings++;
  }
  return crossings / Math.max(1, samples.length);
}

test('Karplus-Strong buffers are valid, non-silent, finite PCM at exact pitch', () => {
  const sr = 44100;
  // E2, A3, E4 from the spec plus mid/high anchors across the 24-fret range.
  for (const freq of [82.41, 220, 329.63, 110, 659.25, 1318.51]) {
    const pcm = generateKarplusStrongPcm(freq, { sampleRate: sr, durationSec: 1.0 });
    assert.equal(pcm.length, sr);
    assert.ok(pcm.every(Number.isFinite), `${freq}Hz finite`);
    assert.ok(pcmRms(pcm.subarray(0, 4410)) > 0.05, `${freq}Hz non-silent attack`);
    const detected = detectPitchAutocorrelation(pcm, sr);
    assert.ok(detected > 0, `${freq}Hz detected`);
    const cents = Math.abs(1200 * Math.log2(detected / freq));
    assert.ok(cents <= 2, `${freq}Hz -> ${detected.toFixed(2)} (${cents.toFixed(2)} cents)`);
  }
  // 48 kHz rendering stays in tune as well.
  const pcm48 = generateKarplusStrongPcm(220, { sampleRate: 48000, durationSec: 1.0 });
  const det48 = detectPitchAutocorrelation(pcm48, 48000);
  assert.ok(Math.abs(1200 * Math.log2(det48 / 220)) <= 2, `48k A3 -> ${det48.toFixed(2)}`);
});

test('Karplus-Strong notes decay naturally and palm mutes decay aggressively', () => {
  const sr = 44100;
  const open = generateKarplusStrongPcm(110, { sampleRate: sr, durationSec: 1.2 });
  const openEarly = pcmRms(open.subarray(0, 4410));
  const openLate = pcmRms(open.subarray(Math.floor(sr * 0.4), Math.floor(sr * 0.5)));
  assert.ok(openLate < openEarly * 0.85, `open decay ${openLate.toFixed(3)} vs ${openEarly.toFixed(3)}`);

  const muted = generateKarplusStrongPcm(110, { sampleRate: sr, durationSec: 1.2, muted: true });
  const mutedLate = pcmRms(muted.subarray(Math.floor(sr * 0.25), Math.floor(sr * 0.35)));
  assert.ok(mutedLate < openLate * 0.5, `muted tail ${mutedLate.toFixed(3)} < open ${openLate.toFixed(3)}`);
});

test('Karplus-Strong tone presets darken with neck pick position and stay in tune', () => {
  const sr = 44100;
  const acoustic = generateKarplusStrongPcm(220, { sampleRate: sr, durationSec: 0.6, tone: 'acoustic-steel' });
  const jazz = generateKarplusStrongPcm(220, { sampleRate: sr, durationSec: 0.6, tone: 'warm-jazz' });
  const crunch = generateKarplusStrongPcm(220, { sampleRate: sr, durationSec: 0.6, tone: 'crunch-lead' });
  const zcr = (buf) => zeroCrossingRate(buf.subarray(0, 13230));
  assert.ok(zcr(jazz) < zcr(acoustic), `warm jazz darker (${zcr(jazz).toFixed(4)} < ${zcr(acoustic).toFixed(4)})`);
  for (const [name, buf] of [['acoustic', acoustic], ['jazz', jazz], ['crunch', crunch]]) {
    assert.ok(buf.every(Number.isFinite), `${name} finite`);
    assert.ok(pcmRms(buf.subarray(0, 4410)) > 0.03, `${name} non-silent`);
    const detected = detectPitchAutocorrelation(buf, sr);
    assert.ok(Math.abs(1200 * Math.log2(detected / 220)) <= 2, `${name} A3 in tune -> ${detected.toFixed(2)}`);
  }
});

test('Karplus-Strong rejects out-of-range frequencies and clamps duration', () => {
  assert.throws(() => generateKarplusStrongPcm(0), RangeError);
  assert.throws(() => generateKarplusStrongPcm(-82.41), RangeError);
  assert.throws(() => generateKarplusStrongPcm(NaN), RangeError);
  assert.throws(() => generateKarplusStrongPcm(9000), RangeError);
  assert.equal(generateKarplusStrongPcm(440, { durationSec: 0.001 }).length, Math.floor(0.05 * 44100));
});

test('Karplus PCM cache is a bounded LRU and getKarplusPcm reuses buffers', () => {
  const cache = new KarplusPcmCache(2);
  const a = new Float32Array([1]);
  const b = new Float32Array([2]);
  const c = new Float32Array([3]);
  cache.set('a', a);
  cache.set('b', b);
  assert.equal(cache.get('a'), a); // refresh recency
  cache.set('c', c); // evicts least-recently-used 'b'
  assert.equal(cache.size, 2);
  assert.equal(cache.has('b'), false);
  assert.equal(cache.has('a'), true);
  assert.equal(cache.has('c'), true);

  const first = getKarplusPcm(440, { sampleRate: 44100, durationSec: 0.5, tone: 'clean-electric' });
  const second = getKarplusPcm(440, { sampleRate: 44100, durationSec: 0.5, tone: 'clean-electric' });
  assert.equal(first, second); // identical reference: zero-latency reuse
});

test('generated stereo plate impulse decays smoothly with decorrelated channels', () => {
  const sr = 44100;
  const { left, right } = generatePlateImpulsePcm(sr, 1.9, 3);
  assert.equal(left.length, Math.floor(sr * 1.9));
  assert.equal(right.length, left.length);
  assert.ok(left.every(Number.isFinite) && right.every(Number.isFinite));
  const head = pcmRms(left.subarray(0, Math.floor(sr * 0.1)));
  const tail = pcmRms(left.subarray(Math.floor(sr * 1.7)));
  assert.ok(head > 0.05, `plate attack audible (${head.toFixed(3)})`);
  assert.ok(tail < head * 0.3, `plate tail decays (${tail.toFixed(3)} vs ${head.toFixed(3)})`);
  let differs = false;
  for (let i = 0; i < left.length; i += 997) {
    if (Math.abs(left[i] - right[i]) > 0.01) { differs = true; break; }
  }
  assert.ok(differs, 'left/right decorrelated');
});

test('legacy guitar tones normalize into the Karplus-Strong preset set', () => {
  assert.equal(normalizeGuitarTone('lead'), 'crunch');
  assert.equal(normalizeGuitarTone('acoustic'), 'acoustic');
  assert.equal(normalizeGuitarTone('warm'), 'warm');
  assert.equal(normalizeGuitarTone('crunch'), 'crunch');
  assert.equal(normalizeGuitarTone('clean'), 'clean');
  assert.equal(normalizeGuitarTone('overdrive-9000'), 'clean');
  assert.equal(normalizeGuitarTone(undefined), 'clean');
  assert.equal(normalizeGuitarTone(42), 'clean');
});

/* ------------------------------------------------------------------ */
/* WSOLA slowdowner: time-stretch + pitch-shift                        */
/* ------------------------------------------------------------------ */

function sinePcm(freq, sec, sampleRate = 44100, amp = 0.5) {
  const buf = new Float32Array(Math.floor(sec * sampleRate));
  for (let i = 0; i < buf.length; i++) buf[i] = amp * Math.sin((2 * Math.PI * freq * i) / sampleRate);
  return buf;
}

test('WSOLA time-stretch hits 50% and 125% duration targets with pitch preserved', async () => {
  const sr = 44100;
  const input = sinePcm(220, 1, sr);

  const slowed = await timeStretchPcmAsync([input], { speed: 0.5 });
  assert.equal(slowed.length, 1);
  assert.ok(Math.abs(slowed[0].length / input.length - 2) < 0.06, `50% -> ${(slowed[0].length / input.length).toFixed(3)}x`);
  assert.ok(slowed[0].every(Number.isFinite));
  let peak = 0;
  for (const v of slowed[0]) peak = Math.max(peak, Math.abs(v));
  assert.ok(peak <= 1.0, `no clipping beyond 0 dBFS (peak ${peak.toFixed(3)})`);
  assert.ok(peak > 0.3, 'slowed output is non-silent');
  const detSlowed = detectPitchAutocorrelation(slowed[0], sr);
  assert.ok(Math.abs(detSlowed / 220 - 1) < 0.02, `slowed pitch ${detSlowed.toFixed(1)}Hz`);

  const sped = await timeStretchPcmAsync([input], { speed: 1.25 });
  assert.ok(Math.abs(sped[0].length / input.length - 0.8) < 0.06, `125% -> ${(sped[0].length / input.length).toFixed(3)}x`);
  const detSped = detectPitchAutocorrelation(sped[0], sr);
  assert.ok(Math.abs(detSped / 220 - 1) < 0.02, `sped pitch ${detSped.toFixed(1)}Hz`);
});

test('pitch shift is independent of speed (±6 semitones, duration restored)', async () => {
  const sr = 44100;
  const input = sinePcm(220, 1, sr);

  const up = await timeStretchPcmAsync([input], { pitchSemitones: 6 });
  assert.ok(Math.abs(up[0].length / input.length - 1) < 0.05, 'duration preserved at +6st');
  const detUp = detectPitchAutocorrelation(up[0], sr);
  assert.ok(Math.abs(detUp / 311.13 - 1) < 0.02, `+6st -> ${detUp.toFixed(1)}Hz`);

  const down = await timeStretchPcmAsync([input], { pitchSemitones: -6 });
  const detDown = detectPitchAutocorrelation(down[0], sr);
  assert.ok(Math.abs(detDown / 155.56 - 1) < 0.02, `-6st -> ${detDown.toFixed(1)}Hz`);

  const both = await timeStretchPcmAsync([input], { speed: 0.75, pitchSemitones: 3 });
  assert.ok(Math.abs(both[0].length / input.length - 1 / 0.75) < 0.06, 'combined duration follow speed');
  const detBoth = detectPitchAutocorrelation(both[0], sr);
  assert.ok(Math.abs(detBoth / 261.63 - 1) < 0.02, `+3st @75% -> ${detBoth.toFixed(1)}Hz`);
});

test('stretch rendering honors cancellation and clamps speed range', async () => {
  const input = sinePcm(220, 1);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    timeStretchPcmAsync([input], { speed: 0.5, signal: controller.signal }),
    (err) => err.name === 'AbortError',
  );
  // Out-of-range speed clamps to the 1.25 ceiling (0.8x duration).
  const clamped = await timeStretchPcmAsync([input], { speed: 3 });
  assert.ok(Math.abs(clamped[0].length / input.length - 0.8) < 0.06);
  const progress = [];
  await timeStretchPcmAsync([input], { speed: 0.5, onProgress: (p) => progress.push(p) });
  assert.ok(progress.length >= 1 && progress[progress.length - 1] === 1);
});

/* ------------------------------------------------------------------ */
/* Offline track analyzer: synthesized multi-chord track               */
/* ------------------------------------------------------------------ */

function synthTestTrack() {
  const sr = 44100;
  const dur = 8;
  const mono = new Float32Array(sr * dur);
  const addTone = (freq, t0, t1, amp) => {
    const s0 = Math.floor(t0 * sr);
    const s1 = Math.floor(t1 * sr);
    for (let i = s0; i < s1; i++) {
      const t = (i - s0) / sr;
      const env = Math.min(1, t / 0.03) * Math.min(1, (t1 - t0 - t) / 0.05);
      let v = amp * Math.sin(2 * Math.PI * freq * t);
      v += amp * 0.4 * Math.sin(2 * Math.PI * freq * 2 * t);
      v += amp * 0.18 * Math.sin(2 * Math.PI * freq * 3 * t);
      mono[i] += v * Math.max(0, env);
    }
  };
  // C – Am – F – G, two seconds each.
  const chords = [
    [130.81, 164.81, 196.0],
    [110.0, 130.81, 164.81],
    [87.31, 110.0, 130.81],
    [98.0, 123.47, 146.83],
  ];
  chords.forEach((freqs, idx) => freqs.forEach((f) => addTone(f, idx * 2, idx * 2 + 2, 0.22)));
  // Kick bursts at exactly 120 BPM.
  for (let t = 0.25; t < dur; t += 0.5) {
    const s0 = Math.floor(t * sr);
    for (let i = 0; i < sr * 0.12 && s0 + i < mono.length; i++) {
      const tt = i / sr;
      const f = 120 * Math.exp(-tt * 22) + 45;
      mono[s0 + i] += 0.55 * Math.exp(-tt * 18) * Math.sin(2 * Math.PI * f * tt);
    }
  }
  // Quiet hats on eighth notes.
  let seed = 42;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed / 0xffffffff) * 2 - 1; };
  for (let t = 0; t < dur; t += 0.25) {
    const s0 = Math.floor(t * sr);
    for (let i = 0; i < sr * 0.03 && s0 + i < mono.length; i++) {
      mono[s0 + i] += 0.05 * Math.exp(-i / (sr * 0.008)) * rand();
    }
  }
  return { mono, sr };
}

test('track analyzer detects BPM, key, and the chord timeline from synthesized PCM', async () => {
  const { mono, sr } = synthTestTrack();
  const analysis = await analyzeTrackPcm([mono], sr);
  assert.ok(Math.abs(analysis.bpm - 120) <= 3, `bpm ${analysis.bpm}`);
  assert.ok(analysis.bpmConfidence >= 40, `bpm confidence ${analysis.bpmConfidence}`);
  assert.equal(analysis.keyRootPc, 0);
  assert.equal(analysis.keyIsMinor, false);
  assert.equal(analysis.keyName, 'C major');
  assert.ok(analysis.chords.length >= 3, `segments ${analysis.chords.length}`);
  assert.ok(analysis.chords[0].chord.startsWith('C'), `first chord ${analysis.chords[0].chord}`);
  assert.ok(analysis.chords[analysis.chords.length - 1].chord.startsWith('G'), 'last chord is G');
  const names = new Set(analysis.chords.map((c) => c.chord.replace(/[^A-G#bm]/g, '')));
  assert.ok(names.has('C') && names.has('Am'), `progression coverage ${[...names].join(',')}`);
  for (let i = 1; i < analysis.chords.length; i++) {
    assert.ok(analysis.chords[i].startSec >= analysis.chords[i - 1].startSec, 'segments ordered');
  }
  assert.ok(Math.abs(analysis.durationSec - 8) < 0.01);
});

test('track analyzer rejects empty and too-short inputs', async () => {
  await assert.rejects(analyzeTrackPcm([], 44100), RangeError);
  await assert.rejects(analyzeTrackPcm([new Float32Array(4410)], 44100), RangeError);
});

/* ------------------------------------------------------------------ */
/* ------------------------------------------------------------------ */
/* Solo Cinema v1.2: Video/Audio-to-TAB decoder + coaching + etudes    */
/* ------------------------------------------------------------------ */

import {
  decodeAudioBufferToTab,
  optimizeFretPath,
} from '../src/engine/videoTabDecoder.ts';
import {
  assignFingerings,
  classifyPhrase,
  computeBoxInfo,
  describeBendTarget,
  formatTabToken,
  generatePhraseCoaching,
  parseStudyPack,
  parseYouTubeVideoId,
  resolveSoundsForShape,
  serializeStudyPack,
  soundingRootForShape,
  stringLabel,
} from '../src/engine/coaching.ts';
import { readFileSync } from 'node:fs';
import {
  beatToPlaybackSec,
  buildEtudePlaybackPlan,
  STUDY_ETUDES,
  getStudyEtude,
} from '../src/engine/studyEtudes.ts';
import { MIC_DSP } from '../src/engine/audioDsp.ts';
import {
  BEND_RAMP_SEC,
  SOUNDFONT_BAND_INSTRUMENTS,
  SOUNDFONT_BASE_URL,
  VIBRATO_CENTS,
  VIBRATO_HZ,
  soundfontEngine,
  soundfontSampleUrl,
} from '../src/engine/soundfont.ts';

/** Synthesizes a guitar-like mono melody with cumulative-phase bends/vibrato. */
function synthGuitarMelody() {
  const sr = 44100;
  const dur = 8.4;
  const mono = new Float32Array(Math.floor(sr * dur));
  const addTone = (midiAt, t0, t1, amp = 0.32, vibrato = null) => {
    const s0 = Math.floor(t0 * sr);
    const s1 = Math.min(mono.length, Math.floor(t1 * sr));
    let phase = 0;
    for (let i = s0; i < s1; i++) {
      const t = (i - s0) / sr;
      const midi = midiAt(t);
      let cents = 0;
      if (vibrato) cents = vibrato.depth * Math.sin(2 * Math.PI * vibrato.hz * t);
      const freq = 440 * Math.pow(2, (midi - 69 + cents / 100) / 12);
      phase += (2 * Math.PI * freq) / sr;
      const env = Math.min(1, t / 0.008) * Math.min(1, (t1 - t0 - t) / 0.03);
      const v = Math.sin(phase) + 0.35 * Math.sin(2 * phase) + 0.15 * Math.sin(3 * phase);
      mono[i] += amp * v * Math.max(0, env);
    }
  };
  // A minor pentatonic run (A3 C4 D4 E4 G4 A4).
  [57, 60, 62, 64, 67, 69].forEach((m, i) => addTone(() => m, 0.1 + i * 0.48, 0.1 + i * 0.48 + 0.4));
  // Whole-step bend: E4 (64) -> F#4 (66) after a stable 0.12 s base.
  addTone((t) => {
    if (t < 0.12) return 64;
    if (t < 0.26) return 64 + 2 * ((t - 0.12) / 0.14);
    return 66;
  }, 3.3, 4.5);
  // High-register climax forcing a box shift: A5, C6, D6 (high e frets 17/20/22).
  addTone(() => 81, 5.2, 5.6);
  addTone(() => 84, 5.72, 6.1);
  addTone(() => 86, 6.22, 6.9);
  // Pulsing half-step bend: C#6 (85) -> D6 (86) with 5.5 Hz vibrato.
  addTone((t) => {
    if (t < 0.12) return 85;
    if (t < 0.3) return 85 + (t - 0.12) / 0.18;
    return 86;
  }, 7.1, 8.2, 0.32, { hz: 5.5, depth: 35 });
  return {
    sampleRate: sr,
    numberOfChannels: 1,
    length: mono.length,
    duration: dur,
    getChannelData: () => mono,
  };
}

test('video decoder transcribes melody, whole/half bends, vibrato and box shift with an ergonomic fret path', async () => {
  const buffer = synthGuitarMelody();
  const progress = [];
  const doc = await decodeAudioBufferToTab(buffer, {
    title: 'Synth Melody',
    stringsMidi: [40, 45, 50, 55, 59, 64],
    tuningId: 'standard',
    onProgress: (p) => progress.push(p),
  });
  assert.equal(doc.title, 'Synth Melody');
  assert.equal(doc.tuningLabel, 'Standard');
  assert.ok(progress.length > 0 && progress[progress.length - 1] === 1);
  assert.ok(doc.notes.length >= 9, `detected ${doc.notes.length} notes`);
  assert.ok(doc.phrases.length >= 3, `phrases ${doc.phrases.length}`);

  // Whole-step bend (E4 -> F#4), mapped onto a valid string/fret.
  const whole = doc.notes.find((n) => n.bend === 2);
  assert.ok(whole, 'whole-step bend detected');
  assert.equal(whole.baseMidi, 64);
  assert.equal(whole.midi, 66);
  assert.equal(doc.stringsMidi[whole.stringIndex] + whole.fret, whole.baseMidi);
  assert.ok(whole.fret >= 0 && whole.fret <= 24);

  // Pulsing half-step bend: 21b22~ on the high e string.
  const pulsing = doc.notes.find((n) => n.bend === 1 && n.vibrato);
  assert.ok(pulsing, 'half-step bend + vibrato detected');
  assert.equal(pulsing.baseMidi, 85);
  assert.equal(pulsing.midi, 86);
  assert.equal(pulsing.stringIndex, 5);
  assert.equal(pulsing.fret, 21);
  assert.equal(formatTabToken(pulsing), '21b22~');

  // Box shift: melody starts low and climbs past fret 17 for the climax.
  const sorted = [...doc.notes].sort((a, b) => a.startSec - b.startSec);
  const high = doc.notes.filter((n) => n.baseMidi >= 81);
  assert.ok(high.length >= 3, 'high climax notes detected');
  assert.ok(high.every((n) => n.fret >= 17 && n.fret <= 22));
  assert.ok(sorted.some((n) => n.fret <= 12));

  // Ergonomic non-jumping fret path: no consecutive jump above 5 frets.
  for (let i = 1; i < sorted.length; i++) {
    assert.ok(Math.abs(sorted[i].fret - sorted[i - 1].fret) <= 5, `fret jump at ${i}: ${sorted[i - 1].fret} -> ${sorted[i].fret}`);
  }

  // DP optimizer keeps a simple pentatonic run inside one compact box.
  const path = optimizeFretPath([57, 60, 62, 64, 67, 69], [40, 45, 50, 55, 59, 64]);
  assert.equal(path.length, 6);
  const frets = path.map((p) => p.fret);
  assert.ok(Math.max(...frets) - Math.min(...frets) <= 4, `box spread ${frets.join(',')}`);

  // Harmony / coaching pass attaches chords, shapes, boxes and coaching.
  assert.ok(doc.chords.length >= 1);
  assert.ok(doc.phrases.every((p) => p.chord && p.shape && p.boxLabel && p.coaching.length > 10));
  assert.ok(doc.phrases.every((p) => p.contourPoints.length >= 2 && p.contourPoints.every((v) => v >= 0 && v <= 100)));
  assert.ok(doc.notes.every((n) => n.finger === '0' || n.finger === 'T' || n.finger === '×' || /^[1-4]$/.test(n.finger)));
});

test('decoder honors AbortSignal cancellation and rejects empty buffers', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    decodeAudioBufferToTab(synthGuitarMelody(), { signal: controller.signal }),
    (err) => err.name === 'AbortError',
  );
  await assert.rejects(
    decodeAudioBufferToTab({ sampleRate: 44100, numberOfChannels: 1, length: 16, getChannelData: () => new Float32Array(16) }),
    RangeError,
  );
});

test('coaching assigns ergonomic fingers, thumb-over bass, bend ring finger and open/mute labels', () => {
  const strings = [40, 45, 50, 55, 59, 64];
  const notes = [
    { id: 'a', startSec: 0, endSec: 0.4, midi: 47, baseMidi: 47, stringIndex: 0, fret: 7, bend: 0, chord: 'Bm', phraseIndex: 0 },
    { id: 'b', startSec: 0.5, endSec: 0.9, midi: 47, baseMidi: 47, stringIndex: 0, fret: 0, bend: 0, chord: 'Bm', phraseIndex: 0 },
    { id: 'c', startSec: 1.0, endSec: 1.4, midi: 76, baseMidi: 74, stringIndex: 5, fret: 10, bend: 2, chord: 'Bm', phraseIndex: 0 },
    { id: 'd', startSec: 1.5, endSec: 1.8, midi: 71, baseMidi: 71, stringIndex: 5, fret: 7, bend: 0, chord: 'Bm', phraseIndex: 0, muted: true },
  ];
  const fingered = assignFingerings(notes, strings);
  const byId = Object.fromEntries(fingered.map((n) => [n.id, n]));
  assert.equal(byId.a.finger, 'T'); // low-string root at fret 7 -> thumb-over
  assert.equal(byId.b.finger, '0'); // open string
  assert.equal(byId.c.finger, '3'); // bend uses ring finger
  assert.equal(byId.d.finger, '×'); // muted
  // Non-bend fretted notes track finger 1-4 from the box anchor.
  const fretted = assignFingerings(
    [
      { id: 'e', startSec: 0, endSec: 0.3, midi: 67, baseMidi: 67, stringIndex: 5, fret: 3, bend: 0, phraseIndex: 1 },
      { id: 'f', startSec: 0.4, endSec: 0.7, midi: 69, baseMidi: 69, stringIndex: 5, fret: 5, bend: 0, phraseIndex: 1 },
    ],
    strings,
  );
  assert.equal(fretted[0].finger, '1');
  assert.equal(fretted[1].finger, '3');
});

test('coaching resolves SHAPE vs SOUNDS for Eb tuning and capo, and names bend targets', () => {
  const standard = [40, 45, 50, 55, 59, 64];
  const ebTuning = [39, 44, 49, 54, 58, 63];
  assert.equal(resolveSoundsForShape('C', 'C', ebTuning, 0), 'B');
  assert.equal(resolveSoundsForShape('E', 'Eb', ebTuning, 0), 'Eb');
  assert.equal(resolveSoundsForShape('C', 'C', standard, 2), 'D');
  assert.equal(resolveSoundsForShape('C', 'Bm', ebTuning, 0), 'Bm');
  assert.equal(soundingRootForShape('E', ebTuning, 0), 3);
  assert.equal(soundingRootForShape('C', standard, 2), 2);

  const bendNote = { id: 'x', startSec: 0, endSec: 1, midi: 86, baseMidi: 85, stringIndex: 5, fret: 21, bend: 1 };
  assert.deepEqual(describeBendTarget(bendNote, false), { baseName: 'C#', targetName: 'D', label: 'C# → D' });
  assert.equal(describeBendTarget({ ...bendNote, bend: 0, midi: 85 }, false).label, 'C#');
  assert.equal(stringLabel(5, standard), 'High e');
  assert.equal(stringLabel(0, standard), 'Low E');
});

test('phrase classifier identifies all eight editorial contour types', () => {
  const n = (id, overrides) => ({
    id, startSec: 0, endSec: 0.3, midi: 69, baseMidi: 69, stringIndex: 5, fret: 5, bend: 0, ...overrides,
  });
  const seq = (frets, extra = {}) => frets.map((f, i) => n(`n${i}`, { startSec: i * 0.3, endSec: i * 0.3 + 0.25, fret: f, baseMidi: 64 + f - 5, midi: 64 + f - 5, ...extra }));
  assert.equal(classifyPhrase(seq([10, 8, 7, 5])).contour, 'bluesy-descent');
  assert.equal(classifyPhrase([n('b1', { bend: 1, fret: 21 })]).contour, 'bend-half');
  assert.equal(classifyPhrase([n('b2', { bend: 2, fret: 17 })]).contour, 'bend-whole');
  assert.equal(classifyPhrase([n('bp', { bend: 1, vibrato: true, fret: 21 })]).contour, 'pulsing-bend');
  assert.equal(classifyPhrase([
    n('p1', { startSec: 0, endSec: 0.2, fret: 10 }),
    n('p2', { startSec: 0.22, endSec: 0.42, fret: 7, legato: 'p' }),
    n('p3', { startSec: 0.5, endSec: 0.7, fret: 10 }),
    n('p4', { startSec: 0.72, endSec: 0.92, fret: 7, legato: 'p' }),
  ]).contour, 'rolling-pulloffs');
  assert.equal(classifyPhrase([
    n('h1', { startSec: 0, endSec: 0.2, fret: 5 }),
    n('h2', { startSec: 0.22, endSec: 0.42, fret: 7, legato: 'h' }),
  ]).contour, 'hammer-climb');
  assert.equal(classifyPhrase(seq([7, 19, 20])).contour, 'box-shift');
  assert.equal(classifyPhrase([
    n('d1', { startSec: 0, endSec: 0.3, stringIndex: 4, fret: 5, midi: 64, baseMidi: 64 }),
    n('d2', { startSec: 0, endSec: 0.3, stringIndex: 3, fret: 5, midi: 60, baseMidi: 60 }),
  ]).contour, 'chord-double-stop');

  const box = computeBoxInfo([7, 8, 9, 10], 11, [40, 45, 50, 55, 59, 64], 0, true);
  assert.equal(box.box, 1);
  assert.equal(box.boxLabel, 'BOX 1 · 7–10');
  const highBox = computeBoxInfo([19, 21, 22], 11, [40, 45, 50, 55, 59, 64], 0, true);
  assert.equal(highBox.box, 1);
  assert.equal(highBox.boxLabel, 'BOX 1 · 19–22');

  const coaching = generatePhraseCoaching(
    [{ id: 'z', startSec: 0, endSec: 1, midi: 86, baseMidi: 85, stringIndex: 5, fret: 21, bend: 1 }],
    'pulsing-bend',
    { box, chord: 'Bm', stringsMidi: [40, 45, 50, 55, 59, 64], capo: 0, tuningLabel: 'Standard' },
  );
  assert.match(coaching, /bend fret 21 up a half step/);
  assert.match(coaching, /supported by fingers 2\+3/);
});

test('flagship Comfortably Numb solo study has valid bounds, Box 1 shift, 21b22~ bend, chords and callouts', () => {
  assert.equal(STUDY_ETUDES.length, 1);
  assert.deepEqual(STUDY_ETUDES.map((e) => e.title), ['Comfortably Numb']);
  assert.deepEqual(STUDY_ETUDES.map((e) => e.tuningLabel), ['Standard']);
  for (const doc of STUDY_ETUDES) {
    assert.ok(doc.durationSec > 14, doc.title);
    assert.equal(doc.bpm, 127);
    assert.equal(doc.keyName, 'B minor');
    assert.ok(['Bm', 'A', 'G', 'Em'].every((ch) => doc.chords.some((c) => c.chord === ch)));
    assert.ok(doc.notes.length >= 20, doc.title);
    assert.ok(doc.phrases.length >= 4, doc.title);
    for (const note of doc.notes) {
      assert.ok(note.startSec >= 0 && note.endSec <= doc.durationSec, `${doc.title} ${note.id} bounds`);
      assert.ok(note.endSec > note.startSec, `${doc.title} ${note.id} duration`);
      assert.ok(Number.isInteger(note.stringIndex) && note.stringIndex >= 0 && note.stringIndex < doc.stringsMidi.length, `${doc.title} string`);
      assert.ok(Number.isInteger(note.fret) && note.fret >= 0 && note.fret <= 24, `${doc.title} fret`);
      assert.equal(note.baseMidi, doc.stringsMidi[note.stringIndex] + doc.capo + note.fret, `${doc.title} midi`);
      assert.equal(note.midi, note.baseMidi + note.bend, `${doc.title} bend target`);
      assert.ok(note.finger === '0' || note.finger === 'T' || note.finger === '×' || /^[1-4]$/.test(note.finger), `${doc.title} finger`);
      assert.ok(note.chord && note.shape && doc.chords.some((c) => c.chord === note.chord), `${doc.title} chord`);
    }
    const sorted = [...doc.notes].sort((a, b) => a.startSec - b.startSec);
    assert.ok(sorted.every((n, i) => i === 0 || n.startSec >= sorted[i - 1].startSec), `${doc.title} monotonic`);
    for (const phrase of doc.phrases) {
      assert.ok(phrase.startSec >= 0 && phrase.endSec <= doc.durationSec, `${doc.title} phrase bounds`);
      assert.ok(phrase.endSec > phrase.startSec, `${doc.title} phrase duration`);
      assert.ok(phrase.label.length > 0 && phrase.coaching.length > 10, `${doc.title} phrase text`);
      assert.ok(['C', 'A', 'G', 'E', 'D'].includes(phrase.shape), `${doc.title} shape ${phrase.shape}`);
      assert.ok(doc.chords.some((c) => c.chord === phrase.chord), `${doc.title} phrase chord ${phrase.chord}`);
      assert.match(phrase.boxLabel, /^BOX [1-5] · \d+–\d+$/, `${doc.title} box label`);
      assert.ok(phrase.contourPoints.length >= 2 && phrase.contourPoints.every((v) => v >= 0 && v <= 100));
    }
    assert.ok(doc.callouts.length >= 3, doc.title);
    for (const c of doc.callouts) {
      assert.ok(c.startSec >= 0 && c.endSec <= doc.durationSec && c.endSec > c.startSec, `${doc.title} callout time`);
      assert.ok(c.xPct >= 0 && c.xPct <= 100 && c.yPct >= 0 && c.yPct <= 100, `${doc.title} callout pos`);
      assert.ok(c.text.length > 3);
    }
  }
  const numb = getStudyEtude('etude-comfortably-numb');
  assert.ok(numb);
  assert.ok(numb.notes.some((n) => n.fret === 8 && n.stringIndex === 1), 'A-string fret 8 (F) blue note');
  assert.ok(numb.notes.some((n) => n.fret === 7 || n.fret === 10), 'lower Box 1 (7-10) notes');
  assert.ok(numb.notes.some((n) => n.fret === 19 || n.fret === 22), 'upper Box 1 (19-22) notes');
  assert.ok(numb.notes.some((n) => n.bend === 1 && n.vibrato && n.fret === 21), '21b22~ pulsing bend');
  // Clones are independent editable copies.
  assert.notEqual(getStudyEtude('etude-comfortably-numb'), numb);
});

test('.fretstudy.json packs round-trip and reject malformed payloads', () => {
  const doc = getStudyEtude('etude-comfortably-numb');
  assert.ok(doc);
  const json = serializeStudyPack(doc);
  const parsed = JSON.parse(json);
  assert.equal(parsed.format, 'fretstudy');
  assert.equal(parsed.version, 1);
  const restored = parseStudyPack(json);
  assert.ok(restored);
  assert.deepEqual(restored, JSON.parse(JSON.stringify(doc)));
  assert.equal(parseStudyPack('not json'), null);
  assert.equal(parseStudyPack({ format: 'other', document: doc }), null);
  assert.equal(parseStudyPack(JSON.stringify({ format: 'fretstudy', version: 2, document: doc })), null);
  const broken = JSON.parse(json);
  broken.document.notes[0].stringIndex = 99;
  assert.equal(parseStudyPack(JSON.stringify(broken)), null);
});

test('YouTube URL parser handles watch, youtu.be, Shorts, embeds and rejects invalid input', () => {
  assert.equal(parseYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeVideoId('https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?si=abc'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeVideoId('https://www.youtube.com/shorts/abcDEF12345'), 'abcDEF12345');
  assert.equal(parseYouTubeVideoId('https://www.youtube.com/embed/abcDEF12345'), 'abcDEF12345');
  assert.equal(parseYouTubeVideoId('https://m.youtube.com/watch?v=abcDEF12345'), 'abcDEF12345');
  assert.equal(parseYouTubeVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeVideoId('https://www.youtube.com/watch?v=short'), null);
  assert.equal(parseYouTubeVideoId('https://vimeo.com/123456'), null);
  assert.equal(parseYouTubeVideoId('https://www.youtube.com/'), null);
  assert.equal(parseYouTubeVideoId(''), null);
  assert.equal(parseYouTubeVideoId('not a url'), null);
});

test('parseAsciiTab parses multi-line TAB, bends (21b22~), pull-offs (9p7), slides (8/12) and chords', () => {
  const sample = [
    'Bm               A                G                Em',
    'e|---------------19--21b22~--19----------------------------------|',
    'B|-------19--22--------------------------------------------------|',
    'G|--9b11~--------------------9p7---------------------------------|',
    'D|--------------------------------9---8/12-----------------------|',
    'A|---------------------------------------------------------------|',
    'E|---------------------------------------------------------------|',
  ].join('\n');
  const doc = parseAsciiTab(sample, { title: 'Test Solo', bpm: 127 });
  assert.equal(doc.title, 'Test Solo');
  assert.equal(doc.bpm, 127);
  assert.ok(doc.notes.some((n) => n.fret === 21 && n.bend === 1 && n.vibrato));
  assert.ok(doc.notes.some((n) => n.fret === 7 && n.legato === 'p'));
  assert.ok(doc.notes.some((n) => n.fret === 12 && n.slide === '/'));
  assert.deepEqual(doc.chords.map((c) => c.chord), ['Bm', 'A', 'G', 'Em']);
  assert.throws(() => parseAsciiTab('hello world'), /No valid/);
});

test('parseGuitarProFile validates GP3/GP4/GP5 headers and rejects malformed or GPX binaries', () => {
  assert.throws(() => parseGuitarProFile(new Uint8Array([1, 2, 3])), /too small/);
  assert.throws(() => parseGuitarProFile(new Uint8Array([0x50, 0x4b, ...new Array(50).fill(0)])), /Guitar Pro 6\/7/);
  assert.throws(() => parseGuitarProFile(new Uint8Array(64).fill(0)), /Unsupported/);

  // Build minimal valid GP5 header + 1 track + 1 measure skeleton
  const buf = new Uint8Array(1200).fill(0);
  const view = new DataView(buf.buffer);
  const header = 'FICHIER GUITAR PRO v5.00';
  buf[0] = header.length;
  for (let i = 0; i < header.length; i++) buf[1 + i] = header.charCodeAt(i);
  let pos = 31;
  const writeIntByteStr = (s) => {
    view.setInt32(pos, s.length + 1, true);
    pos += 4;
    buf[pos++] = s.length;
    for (let i = 0; i < s.length; i++) buf[pos++] = s.charCodeAt(i);
  };
  writeIntByteStr('GP5 Song'); // title
  writeIntByteStr(''); // subtitle
  writeIntByteStr('Pink Floyd'); // artist
  writeIntByteStr(''); // album
  writeIntByteStr(''); // lyricist
  writeIntByteStr(''); // music
  writeIntByteStr(''); // copyright
  writeIntByteStr(''); // tab
  writeIntByteStr(''); // instructions
  view.setInt32(pos, 0, true); pos += 4; // notices
  pos += 4; // lyrics track
  for (let i = 0; i < 5; i++) { pos += 4; view.setInt32(pos, 0, true); pos += 4; } // lyrics
  pos += 15 + 28; // page setup (GP5.00)
  for (let i = 0; i < 11; i++) writeIntByteStr('');
  view.setInt32(pos, 127, true); pos += 4; // tempo
  pos += 5; // key + octave
  pos += 768 + 42; // midi channels + gp5 bytes
  view.setInt32(pos, 0, true); pos += 4; // 0 measures
  view.setInt32(pos, 1, true); pos += 4; // 1 track

  const gp = parseGuitarProFile(buf);
  assert.equal(gp.title, 'GP5 Song');
  assert.equal(gp.artist, 'Pink Floyd');
  assert.equal(gp.tempo, 127);
  assert.equal(gp.tracks.length, 1);
  const gpDoc = gp.buildDocument(0);
  assert.equal(gpDoc.bpm, 127);
});

test('tightened videoTabDecoder rejects pure noise buffers cleanly', async () => {
  const sr = 22050;
  const noise = new Float32Array(sr * 1.5);
  let seed = 1337;
  for (let i = 0; i < noise.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    noise[i] = ((seed / 0xffffffff) - 0.5) * 0.4;
  }
  const doc = await decodeAudioBufferToTab(
    { sampleRate: sr, numberOfChannels: 1, length: noise.length, getChannelData: () => noise },
    { title: 'Noise Check', analyzeHarmony: false },
  );
  assert.equal(doc.notes.length, 0);
});

// --- 17. Strict Mic DSP: Calibrated Gate, Flatness, 4-Frame Lock & 120 ms Duration ---
{
  // Calibrated gate must be at least 0.035 or roomRms * 4.2
  assert.equal(computeCalibratedGate(0.004), 0.035);
  assert.equal(computeCalibratedGate(0), 0.035);
  assert.ok(Math.abs(computeCalibratedGate(0.015) - 0.063) < 1e-6);
  assert.ok(Math.abs(computeCalibratedGate(0.02) - 0.084) < 1e-6);
  assert.equal(MIC_DSP.highpassHz, 82);
  assert.equal(MIC_DSP.highpassQ, 1.0);
  assert.equal(MIC_DSP.lowpassHz, 1350);
  assert.equal(MIC_DSP.lowpassQ, 0.8);
  assert.equal(MIC_DSP.calibrationMs, 400);
  assert.equal(MIC_DSP.minGate, 0.035);
  assert.equal(MIC_DSP.gateMultiplier, 4.2);
  assert.equal(MIC_DSP.maxSpectralFlatness, 0.24);
  assert.equal(MIC_DSP.minClarity, 0.91);
  assert.equal(MIC_DSP.stableFrames, 4);
  assert.equal(MIC_DSP.stableCents, 30);
  assert.equal(MIC_DSP.minNoteDurationMs, 120);

  // Broadband white noise / drum / clap spectrum has high spectral flatness (> 0.24)
  const broadbandNoiseBins = new Uint8Array(64).fill(95);
  for (let i = 0; i < broadbandNoiseBins.length; i += 3) broadbandNoiseBins[i] = 110;
  const noiseFlatness = computeSpectralFlatness(broadbandNoiseBins, 0, broadbandNoiseBins.length);
  assert.ok(noiseFlatness > 0.24, `expected broadband flatness > 0.24, got ${noiseFlatness}`);
  assert.equal(
    isTonalGuitarFrame({ rms: 0.12, minRms: 0.035, clarity: 0.96, spectralFlatness: noiseFlatness }),
    false
  );
  // Borderline flatness (0.24..0.28) is rejected by the strict gate.
  assert.equal(
    isTonalGuitarFrame({ rms: 0.12, minRms: 0.035, clarity: 0.96, spectralFlatness: 0.26 }),
    false
  );
  // Clarity below 0.91 (talk, breath, fan hum) is rejected even when tonal.
  assert.equal(
    isTonalGuitarFrame({ rms: 0.12, minRms: 0.035, clarity: 0.9, spectralFlatness: 0.05 }),
    false
  );
  assert.equal(
    isTonalGuitarFrame({ rms: 0.12, minRms: 0.035, clarity: 0.911, spectralFlatness: 0.239 }),
    true
  );

  // Low-level room hum below calibrated gate is rejected
  const tonalBins = new Uint8Array(64).fill(1);
  tonalBins[10] = 220;
  tonalBins[20] = 150;
  tonalBins[30] = 90;
  const tonalFlatness = computeSpectralFlatness(tonalBins, 0, tonalBins.length);
  assert.ok(tonalFlatness <= 0.24, `expected tonal flatness <= 0.24, got ${tonalFlatness}`);
  assert.equal(
    isTonalGuitarFrame({ rms: 0.02, minRms: 0.035, clarity: 0.96, spectralFlatness: tonalFlatness }),
    false
  );
  // Tonal guitar signal with clarity >= 0.91 and rms >= gate passes
  assert.equal(
    isTonalGuitarFrame({ rms: 0.09, minRms: 0.035, clarity: 0.93, spectralFlatness: tonalFlatness }),
    true
  );

  // Strict lock: 4 consecutive stable frames within +/-30 cents.
  const lock = new ThreeFrameNoteLock();
  assert.equal(lock.push(64.1, 10), null); // frame 1
  assert.equal(lock.push(67.0, 0), null);  // sudden jump resets
  assert.equal(lock.push(64.1, 10), null); // frame 1
  assert.equal(lock.push(64.2, 20), null); // frame 2
  assert.equal(lock.push(64.1, 40), null); // >30c resets
  assert.equal(lock.push(64.1, 10), null); // frame 1
  assert.equal(lock.push(64.1, 12), null); // frame 2
  assert.equal(lock.push(64.05, 5), null); // frame 3 — not yet locked
  assert.equal(lock.push(64.1, 18), 64);   // frame 4 locks cleanly

  // Minimum note duration: 120 ms held before a note may be logged.
  const timed = new ThreeFrameNoteLock();
  assert.equal(timed.push(64.1, 5, 0), null);
  assert.equal(timed.push(64.1, 5, 25), null);
  assert.equal(timed.push(64.1, 5, 50), null);
  assert.equal(timed.push(64.1, 5, 75), null);  // 4 frames but only 75 ms held
  assert.equal(timed.push(64.1, 5, 100), null); // still < 120 ms
  assert.equal(timed.push(64.1, 5, 125), 64);   // >= 120 ms -> lock
  // A clap/drum burst with unstable pitch never logs a note.
  const clap = new ThreeFrameNoteLock();
  assert.equal(clap.push(64.0, 80, 0), null);
  assert.equal(clap.push(64.0, -75, 25), null);
  assert.equal(clap.push(64.0, 85, 50), null);
  assert.equal(clap.push(64.0, -90, 75), null);
}

// --- 18. Comfortably Numb Strict Beat-Grid Alignment & Beat-Locked Plan ---
{
  const cn = getStudyEtude('etude-comfortably-numb');
  assert.equal(cn.bpm, 127);
  const beatSec = 60 / 127;
  const sixteenthSec = beatSec / 4;
  assert.ok(Math.abs(cn.durationSec - 32 * beatSec) < 1e-6, '32 beats at 127 BPM');

  for (const n of cn.notes) {
    const startSixteenths = n.startSec / sixteenthSec;
    const endSixteenths = n.endSec / sixteenthSec;
    assert.ok(
      Math.abs(startSixteenths - Math.round(startSixteenths)) < 1e-5,
      `${n.id} startSec not on beat grid`
    );
    assert.ok(
      Math.abs(endSixteenths - Math.round(endSixteenths)) < 1e-5,
      `${n.id} endSec not on beat grid`
    );
  }
  // 8 bars: Bm | Bm | A | A | G | Em | Bm | Bm
  assert.deepEqual(
    cn.chords.map((c) => c.chord),
    ['Bm', 'Bm', 'A', 'A', 'G', 'Em', 'Bm', 'Bm']
  );
  assert.equal(cn.chords.length, 8);
  for (const c of cn.chords) {
    assert.ok(Math.abs(c.endSec - c.startSec - 4 * beatSec) < 1e-6, `${c.chord} lasts exactly one bar`);
  }

  // Landmark bends and pull-offs: G 9b11, B 10b12, e 21b22, e 21b22~, 9p7, 10p7
  assert.ok(cn.notes.some((n) => n.stringIndex === 3 && n.fret === 9 && n.bend === 2), 'G 9b11');
  assert.ok(cn.notes.some((n) => n.stringIndex === 4 && n.fret === 10 && n.bend === 2), 'B 10b12');
  assert.ok(cn.notes.some((n) => n.stringIndex === 5 && n.fret === 21 && n.bend === 1 && !n.vibrato), 'e 21b22');
  assert.ok(cn.notes.some((n) => n.stringIndex === 5 && n.fret === 21 && n.bend === 1 && n.vibrato), 'e 21b22~');
  assert.ok(cn.notes.some((n) => n.stringIndex === 3 && n.fret === 7 && n.legato === 'p'), '9p7 pull-off');
  assert.ok(cn.notes.some((n) => n.stringIndex === 4 && n.fret === 7 && n.legato === 'p'), '10p7 pull-off');

  const plan = buildEtudePlaybackPlan(cn);
  assert.equal(plan.bpm, 127);
  assert.equal(plan.totalBeats, 32);
  assert.equal(plan.bars, 8);
  assert.ok(Math.abs(plan.durationSec - 32 * beatSec) < 1e-6);
  assert.equal(plan.chords.length, 8);
  assert.equal(plan.lead.length, cn.notes.length);
  // Every event sits on the sixteenth grid.
  for (const ev of plan.lead) {
    assert.ok(Math.abs(ev.startBeat * 4 - Math.round(ev.startBeat * 4)) < 1e-6, `lead off grid ${ev.noteId}`);
    assert.ok(Math.abs(ev.endBeat * 4 - Math.round(ev.endBeat * 4)) < 1e-6, `lead end off grid ${ev.noteId}`);
  }
  for (const ev of [...plan.bass, ...plan.drums]) {
    assert.ok(Math.abs(ev.beat * 4 - Math.round(ev.beat * 4)) < 1e-6, `off-grid beat ${ev.beat}`);
  }
  for (const ev of plan.chords) {
    assert.ok(Math.abs(ev.startBeat * 4 - Math.round(ev.startBeat * 4)) < 1e-6, `chord off grid ${ev.chord}`);
    assert.ok(Math.abs(ev.endBeat * 4 - Math.round(ev.endBeat * 4)) < 1e-6, `chord end off grid ${ev.chord}`);
  }
  // One chord per bar, rock kick/snare/hat and bass all on the same grid.
  for (let bar = 0; bar < 8; bar++) {
    assert.equal(plan.chords[bar].startBeat, bar * 4);
    const barDrums = plan.drums.filter((d) => d.beat >= bar * 4 && d.beat < bar * 4 + 4);
    assert.equal(barDrums.filter((d) => d.type === 'kick').length, 3, `bar ${bar + 1} kick`);
    assert.equal(barDrums.filter((d) => d.type === 'snare').length, 2, `bar ${bar + 1} snare`);
    assert.equal(barDrums.filter((d) => d.type === 'hat').length, 8, `bar ${bar + 1} hat`);
    assert.equal(plan.bass.filter((b) => b.beat >= bar * 4 && b.beat < bar * 4 + 4).length, 2, `bar ${bar + 1} bass`);
  }
  // Snare backbeats land on beats 2 and 4 of each bar.
  assert.ok(plan.drums.every((d) => d.type !== 'snare' || d.beat % 4 === 1 || d.beat % 4 === 3));
  // Bar 1 downbeat: kick, bass and first chord start together.
  assert.ok(plan.drums.some((d) => d.beat === 0 && d.type === 'kick'));
  assert.ok(plan.bass.some((b) => b.beat === 0));
  assert.equal(plan.chords[0].startBeat, 0);
  // Event times equal beat * 60 / bpm (one master clock).
  for (const d of plan.drums) assert.ok(Math.abs(d.startSec - d.beat * beatSec) < 1e-9);
  for (const l of plan.lead) assert.ok(Math.abs(l.startSec - l.startBeat * beatSec) < 1e-9);
  for (const b of plan.bass) assert.ok(Math.abs(b.startSec - b.beat * beatSec) < 1e-9);
  // Speed rescales the whole clock with zero drift (0.5x = exactly 2x time).
  assert.ok(Math.abs(beatToPlaybackSec(8, 127, 0.5) - 2 * beatToPlaybackSec(8, 127, 1)) < 1e-9);
  assert.ok(Math.abs(beatToPlaybackSec(8, 127, 0.75) - beatToPlaybackSec(8, 127, 1) / 0.75) < 1e-9);
  // Playhead formula from the spec: beat = (elapsedSec * speed) * (bpm / 60).
  const elapsed = 3.2;
  const speed = 0.75;
  assert.ok(Math.abs(elapsed * speed * (127 / 60) - (elapsed * speed) / beatSec) < 1e-9);
}

// --- 18b. SoundFont URLs, Band Preload List & Clean Offline Fallback ---
{
  assert.equal(SOUNDFONT_BASE_URL, 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM');
  assert.deepEqual(SOUNDFONT_BAND_INSTRUMENTS, [
    'overdriven_guitar',
    'electric_guitar_clean',
    'acoustic_guitar_steel',
    'electric_bass_finger',
  ]);
  // Anchors snap to 3-semitone steps (C, Eb, Gb, A) and use flat note names.
  assert.equal(soundfontSampleUrl('overdriven_guitar', 64), 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/overdriven_guitar-mp3/Eb4.mp3');
  assert.equal(soundfontSampleUrl('overdriven_guitar', 86), 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/overdriven_guitar-mp3/Eb6.mp3');
  assert.equal(soundfontSampleUrl('electric_guitar_clean', 60), 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/electric_guitar_clean-mp3/C4.mp3');
  assert.equal(soundfontSampleUrl('acoustic_guitar_steel', 45), 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/acoustic_guitar_steel-mp3/A2.mp3');
  assert.equal(soundfontSampleUrl('electric_bass_finger', 36), 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/electric_bass_finger-mp3/C2.mp3');
  // No sample is ready before loading; the engine never hard-latches offline.
  assert.equal(soundfontEngine.hasSample('overdriven_guitar', 64), false);
  assert.equal(soundfontEngine.isBandReady(), false);
  assert.equal(soundfontEngine.getInstrumentState('overdriven_guitar'), 'idle');
  // Realistic bend/vibrato constants from the spec.
  assert.ok(BEND_RAMP_SEC >= 0.18 && BEND_RAMP_SEC <= 0.26);
  assert.equal(VIBRATO_HZ, 5.5);
  assert.equal(VIBRATO_CENTS, 22);

  // audioEngine.ts uses zero harsh waveshaper distortion and zero sawtooth oscillators.
  const engineSrc = readFileSync(new URL('../src/engine/audioEngine.ts', import.meta.url), 'utf8');
  assert.equal(engineSrc.includes('createWaveShaper'), false, 'no WaveShaper in audioEngine.ts');
  assert.equal(engineSrc.includes('WaveShaper'), false, 'no WaveShaper references');
  assert.equal(engineSrc.includes('sawtooth'), false, 'no sawtooth oscillators in audioEngine.ts');
  assert.ok(engineSrc.includes('warmupBandSamples'), 'awaitable band warmup exists');
  // Solo Cinema wiring: one plan drives all instruments and shows the loading pill.
  const cinemaSrc = readFileSync(new URL('../src/components/SoloCinema.tsx', import.meta.url), 'utf8');
  assert.ok(cinemaSrc.includes('buildEtudePlaybackPlan(current)'), 'master-clock plan used for playback');
  assert.ok(cinemaSrc.includes('Loading guitar tone…'), 'loading pill present');
  assert.ok(cinemaSrc.includes('createGuitarMicAnalyser'), 'shared strict mic chain used');
  assert.ok(cinemaSrc.includes('MIC_DSP.minNoteDurationMs'), 'min note duration enforced');
  assert.equal(cinemaSrc.includes('workTab'), false, 'old cluttered workspace toggle removed');

  // Every mic entry point uses the shared band-pass helper (82 Hz Q1.0 -> 1350 Hz Q0.8).
  for (const file of ['LiveAudioLab.tsx', 'GuitarCoach.tsx']) {
    const src = readFileSync(new URL(`../src/components/${file}`, import.meta.url), 'utf8');
    assert.ok(src.includes('createGuitarMicAnalyser'), `${file} uses shared mic chain`);
    assert.ok(src.includes('MicGateMeter'), `${file} shows draggable gate meter`);
  }
}
// --- 19. Real DSP Technique Audit Engine (flat bend, rush, buzz, fixes, plan) ---
import {
  auditGuitarTake,
  buildSevenDayPlan,
  computeTakeDelta,
  formatAuditAsciiTab,
  parsePracticePlan,
  recordCleanRep,
  serializePracticePlan,
} from '../src/engine/techniqueAudit.ts';

function synthGuitarTake({ sr = 22050, duration = 4.2, events = [] }) {
  const out = new Float32Array(Math.floor(sr * duration));
  let seed = 424242;
  const nextNoise = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  for (let i = 0; i < out.length; i++) out[i] = nextNoise() * 0.0018;
  for (const ev of events) {
    const start = Math.floor(ev.startSec * sr);
    const end = Math.min(out.length, Math.floor(ev.endSec * sr));
    let phase = 0;
    for (let i = start; i < end; i++) {
      const t = (i - start) / sr;
      let midi = ev.baseMidi;
      if (ev.bendSemis) {
        const headLen = ev.headSec ?? 0.22;
        const riseLen = ev.riseSec ?? 0.09;
        let frac = 1;
        if (t <= headLen) frac = 0;
        else if (t <= headLen + riseLen) {
          const u = (t - headLen) / riseLen;
          frac = 0.5 - 0.5 * Math.cos(Math.PI * u);
        }
        const bendTarget = ev.baseMidi + ev.bendSemis + (ev.bendErrorCents ?? 0) / 100;
        midi = ev.baseMidi + (bendTarget - ev.baseMidi) * frac;
      }
      const f = 440 * Math.pow(2, (midi - 69) / 12);
      phase += (2 * Math.PI * f) / sr;
      const dur = ev.endSec - ev.startSec;
      const env = Math.min(1, t / 0.01) * Math.min(1, (dur - t) / 0.02);
      let sample = (Math.sin(phase) * 0.7 + Math.sin(2 * phase) * 0.35 + Math.sin(3 * phase) * 0.18 + Math.sin(4 * phase) * 0.09) * 0.32 * env;
      if (ev.noiseAmp) {
        const buzz = 0.5 + 0.5 * Math.sin(2 * Math.PI * 47 * t);
        sample += nextNoise() * ev.noiseAmp * (0.6 + 0.4 * buzz) * env;
      }
      out[i] += sample;
    }
  }
  return { sampleRate: sr, numberOfChannels: 1, length: out.length, getChannelData: () => out };
}

const auditRefDoc = {
  id: 'ref-audit',
  title: 'Audit Reference Riff',
  sourceKind: 'etude',
  durationSec: 4.2,
  bpm: 120,
  tuningId: 'standard',
  tuningLabel: 'Standard',
  stringsMidi: [...TUNING_PRESETS[0].stringsMidi],
  capo: 0,
  keyRootPc: 9,
  keyIsMinor: true,
  keyName: 'A minor',
  chords: [],
  phrases: [],
  callouts: [],
  notes: [
    { id: 'r1', startSec: 1.0, endSec: 1.75, midi: 71, baseMidi: 69, stringIndex: 2, fret: 19, bend: 2 },
    { id: 'r2', startSec: 2.0, endSec: 2.6, midi: 69, baseMidi: 69, stringIndex: 2, fret: 19, bend: 0 },
    { id: 'r3', startSec: 3.0, endSec: 3.75, midi: 64, baseMidi: 64, stringIndex: 3, fret: 9, bend: 0 },
  ],
};

test('techniqueAudit detects flat bend, rushed attack, buzz and ranks real fixes', async () => {
  const buffer = synthGuitarTake({
    events: [
      { startSec: 1.0, endSec: 1.75, baseMidi: 69, bendSemis: 2, bendErrorCents: -30 },
      { startSec: 1.955, endSec: 2.6, baseMidi: 69 },
      { startSec: 3.0, endSec: 3.75, baseMidi: 64, noiseAmp: 0.62 },
    ],
  });
  const audit = await auditGuitarTake(buffer, { bpm: 120, reference: auditRefDoc, title: 'Audit Take' });
  assert.equal(audit.notes.length, 3, `expected 3 notes, got ${audit.notes.length}`);
  assert.ok(audit.pitchTrace.length > 80, 'dense pitchTrace for overlay');

  const bendNote = audit.notes.find((n) => n.expectedBend === 2);
  assert.ok(bendNote, 'bend note aligned');
  assert.ok(Math.abs(bendNote.timestampSec - 1.0) < 0.05, `bend ts ${bendNote.timestampSec}`);
  assert.equal(bendNote.fret, 19);
  assert.equal(bendNote.string, 2);
  assert.equal(bendNote.targetNoteName, 'B');
  assert.ok(
    bendNote.bendPeakErrorCents !== null && bendNote.bendPeakErrorCents < -15 && bendNote.bendPeakErrorCents > -60,
    `expected flat bend near -30c, got ${bendNote.bendPeakErrorCents}`,
  );
  assert.ok(bendNote.flags.includes('bend-flat'), 'flat bend flag');

  const rushedNote = audit.notes.find((n) => n.fret === 19 && n.expectedBend === 0);
  assert.ok(rushedNote, 'rushed note aligned');
  assert.ok(
    rushedNote.timingErrorMs <= -25 && rushedNote.timingErrorMs >= -75,
    `expected ~-45ms, got ${rushedNote.timingErrorMs}`,
  );
  assert.ok(rushedNote.flags.includes('rushed'), 'rushed flag');

  const buzzyNote = audit.notes.find((n) => n.fret === 9);
  assert.ok(buzzyNote, 'buzzy note aligned');
  assert.ok(buzzyNote.clarity < 0.78, `expected clarity dip < 0.78, got ${buzzyNote.clarity}`);
  assert.ok(buzzyNote.flags.includes('buzz'), 'buzz flag');
  assert.ok(buzzyNote.confidence < 85, `buzzy note confidence ${buzzyNote.confidence}`);
  assert.ok(audit.lowConfidence.some((l) => l.noteId === buzzyNote.id), 'low-confidence review list flags buzzy note');

  assert.equal(audit.summary.noteCount, 3);
  assert.ok(audit.summary.avgTimingErrorMs < 0, 'average timing error reflects early attack');
  assert.ok(audit.summary.timingTightnessPct < 100 && audit.summary.timingTightnessPct > 0);
  assert.ok(audit.summary.pitchBendAccuracyPct < 100 && audit.summary.pitchBendAccuracyPct >= 50);
  assert.ok(audit.summary.noteClarityPct > 0 && audit.summary.noteClarityPct < 100);

  assert.ok(audit.fixes.length >= 3 && audit.fixes.length <= 5, `fixes ${audit.fixes.length}`);
  const kinds = audit.fixes.map((f) => f.kind);
  assert.ok(kinds.includes('bend-flat'), 'bend-flat fix ranked');
  assert.ok(kinds.includes('timing'), 'timing fix ranked');
  assert.ok(kinds.includes('buzz'), 'buzz fix ranked');
  for (const fix of audit.fixes) {
    assert.ok(fix.whatHappened.length > 10 && fix.rootCause.length > 10 && fix.physicalFixCue.length > 10);
    assert.ok(Number.isFinite(fix.timestampSec) && Number.isFinite(fix.bar));
  }
  const flatFix = audit.fixes.find((f) => f.kind === 'bend-flat');
  assert.match(flatFix.whatHappened, /stopped \d+¢ flat of B \(19b21\)/);
  assert.ok(Math.abs(flatFix.timestampSec - 1.0) < 0.06);
  const timingFix = audit.fixes.find((f) => f.kind === 'timing');
  assert.match(timingFix.whatHappened, /rushed beat \d by -\d+ms/);
  const buzzFix = audit.fixes.find((f) => f.kind === 'buzz');
  assert.match(buzzFix.whatHappened, /fret 9/);

  const tab = formatAuditAsciiTab(audit.notes, audit.bpm, audit.title);
  assert.match(tab, /BPM: 120/);
  assert.match(tab, /Bar 1/);
  assert.match(tab, /19b21/);

  const freeBuffer = synthGuitarTake({
    events: [
      { startSec: 0.5, endSec: 1.1, baseMidi: 69 },
      { startSec: 1.5, endSec: 2.1, baseMidi: 67 },
    ],
  });
  const freeAudit = await auditGuitarTake(freeBuffer, { bpm: 120, title: 'Freestyle' });
  assert.ok(freeAudit.notes.length >= 2, `freestyle notes ${freeAudit.notes.length}`);
  assert.ok(freeAudit.notes.every((n) => !n.alignedToReference));
  assert.ok(freeAudit.fixes.length <= 5);
});

test('buildSevenDayPlan starts at 60% BPM with 3-clean-reps gate, persistence and Day 1/7 delta', async () => {
  const day1Buffer = synthGuitarTake({
    events: [
      { startSec: 1.0, endSec: 1.75, baseMidi: 69, bendSemis: 2, bendErrorCents: -30 },
      { startSec: 1.955, endSec: 2.6, baseMidi: 69 },
      { startSec: 3.0, endSec: 3.75, baseMidi: 64, noiseAmp: 0.62 },
    ],
  });
  const day1 = await auditGuitarTake(day1Buffer, { bpm: 120, reference: auditRefDoc, title: 'Day 1 Take' });
  const plan = buildSevenDayPlan(day1, { createdAt: '2026-01-01T00:00:00.000Z' });
  assert.equal(plan.bpm, 120);
  assert.equal(plan.warmup.durationMin, 2);
  assert.ok(plan.warmup.steps.length >= 4);
  assert.equal(plan.days.length, 6);
  assert.equal(plan.day7.day, 7);
  const expectedStart = Math.round(120 * 0.6);
  for (const day of plan.days) {
    assert.equal(day.startBpm, expectedStart, `day ${day.day} startBpm`);
    assert.equal(day.targetBpm, 120);
    assert.equal(day.currentBpm, expectedStart);
    assert.ok(day.barStart >= 1 && day.barEnd >= day.barStart);
    assert.ok(day.barLabel.startsWith('Bar'));
    assert.ok(day.cue.length > 10);
    assert.equal(day.reps, 0);
    assert.equal(day.durationMin, 20);
  }
  assert.equal(plan.day7.barStart, plan.days[0].barStart);
  assert.equal(plan.day7.barEnd, plan.days[0].barEnd);
  assert.equal(plan.day7.targetBpm, 120);
  assert.ok(plan.day7.filmingSpec && plan.day7.filmingSpec.includes('Camera 2.5–3 ft'));

  let p = plan;
  p = recordCleanRep(p, 1);
  assert.equal(p.days[0].reps, 1);
  assert.equal(p.days[0].currentBpm, expectedStart);
  p = recordCleanRep(p, 1);
  assert.equal(p.days[0].reps, 2);
  p = recordCleanRep(p, 1);
  assert.equal(p.days[0].reps, 0);
  assert.equal(p.days[0].currentBpm, expectedStart + Math.max(1, Math.round(120 * 0.05)));
  assert.equal(p.days[1].reps, 0, 'other days unaffected');
  for (let i = 0; i < 60; i++) p = recordCleanRep(p, 1);
  assert.equal(p.days[0].currentBpm, 120, 'progression caps at target BPM');
  assert.equal(p.days[0].reps, 3);

  const raw = serializePracticePlan(p);
  const parsed = parsePracticePlan(raw);
  assert.ok(parsed);
  assert.equal(parsed.days[0].currentBpm, 120);
  assert.equal(parsed.day7.day, 7);
  assert.equal(parsePracticePlan('{"bad":true}'), null);
  assert.equal(parsePracticePlan('not json'), null);

  const day7Buffer = synthGuitarTake({
    events: [
      { startSec: 1.0, endSec: 1.75, baseMidi: 69, bendSemis: 2, bendErrorCents: 0 },
      { startSec: 2.0, endSec: 2.6, baseMidi: 69 },
      { startSec: 3.0, endSec: 3.75, baseMidi: 64 },
    ],
  });
  const day7 = await auditGuitarTake(day7Buffer, { bpm: 120, reference: auditRefDoc, title: 'Day 7 Take' });
  const delta = computeTakeDelta(day1, day7);
  assert.ok(delta.timingGainMs > 8, `timing gain ${delta.timingGainMs}ms`);
  assert.ok(
    Math.abs(delta.timingGainMs - (day1.summary.avgAbsTimingErrorMs - day7.summary.avgAbsTimingErrorMs)) < 0.11,
    'timing gain equals Day 1 minus Day 7 average absolute timing error',
  );
  assert.ok(delta.bendAccuracyGainPct > 20, `bend accuracy gain ${delta.bendAccuracyGainPct}%`);
  assert.ok(delta.centsGain > 0, `cents gain ${delta.centsGain}`);
  assert.ok(delta.clarityGainPct > 0, `clarity gain ${delta.clarityGainPct}%`);
  assert.equal(delta.day1, day1.summary);
  assert.equal(delta.day7, day7.summary);
});

test('short WSOLA buffer smaller than windowSize returns finite PCM with zero NaNs', async () => {
  const shortIn = new Float32Array(512);
  for (let i = 0; i < shortIn.length; i++) shortIn[i] = Math.sin((2 * Math.PI * 440 * i) / 44100) * 0.5;
  const stretched = await wsolaTimeStretch([shortIn], 1.5, { windowSize: 2048 });
  assert.equal(stretched.length, 1);
  assert.equal(stretched[0].length, 768);
  for (let i = 0; i < stretched[0].length; i++) {
    assert.ok(Number.isFinite(stretched[0][i]), `non-finite sample at ${i}`);
  }
});

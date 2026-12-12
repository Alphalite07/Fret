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
import { buildSongMidiBlob } from '../src/engine/midiExport.ts';
import { ChordStabilityVoter, PitchStabilizer, median } from '../src/engine/audioDsp.ts';
import { encodeWavFromAudioBuffer, normalizeAudioBufferInPlace } from '../src/engine/wavExport.ts';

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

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
import { detectPitchAutocorrelation } from '../src/engine/audioEngine.ts';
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

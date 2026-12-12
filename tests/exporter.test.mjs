import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSongMidiBlob } from '../src/engine/midiExport.ts';
import { encodeWavFromAudioBuffer, normalizeAudioBufferInPlace } from '../src/engine/wavExport.ts';
import {
  buildWorkspaceBundle,
  isSavedJam,
  isSavedSong,
  isSupportedStringsMidi,
  parseWorkspaceBundle,
  readStoredArray,
  readStoredObject,
  writeStoredArray,
  writeStoredObject,
} from '../src/engine/storage.ts';
import { advanceSpeedTrainer, clampSpeedBpm } from '../src/engine/speedTrainerMath.ts';
import {
  dispatchMidiAction,
  isWebMidiSupported,
  matchesMidiTrigger,
  requestMidiAccess,
  setMidiActionHandlers,
} from '../src/engine/midi.ts';
import { PROGRESSION_PRESETS, SONG_BLUEPRINTS, TUNING_PRESETS } from '../src/engine/theory.ts';

const STANDARD = TUNING_PRESETS.find((t) => t.id === 'standard').stringsMidi;
const NEG_1_DBFS = 10 ** (-1 / 20); // ≈ 0.89125

function fakeAudioBuffer(channels, sampleRate = 44100) {
  const datas = channels.map((samples) => Float32Array.from(samples));
  return {
    numberOfChannels: datas.length,
    sampleRate,
    length: datas[0].length,
    getChannelData: (i) => datas[i],
  };
}

async function wavBytes(buffer) {
  return new Uint8Array(await encodeWavFromAudioBuffer(buffer).arrayBuffer());
}

/* ------------------------------------------------------------------ */
/* WAV exporter                                                        */
/* ------------------------------------------------------------------ */

test('WAV encoder writes a spec-compliant PCM RIFF header (mono + stereo)', async () => {
  const mono = fakeAudioBuffer([[0, 0.5, -0.5, 0.25]]);
  const monoBytes = await wavBytes(mono);
  const monoView = new DataView(monoBytes.buffer, monoBytes.byteOffset, monoBytes.byteLength);
  assert.equal(new TextDecoder().decode(monoBytes.slice(0, 4)), 'RIFF');
  assert.equal(monoView.getUint32(4, true), 36 + 8);
  assert.equal(new TextDecoder().decode(monoBytes.slice(8, 12)), 'WAVE');
  assert.equal(new TextDecoder().decode(monoBytes.slice(12, 16)), 'fmt ');
  assert.equal(monoView.getUint32(16, true), 16); // fmt chunk size
  assert.equal(monoView.getUint16(20, true), 1); // PCM
  assert.equal(monoView.getUint16(22, true), 1); // channels
  assert.equal(monoView.getUint32(24, true), 44100); // sample rate
  assert.equal(monoView.getUint32(28, true), 44100 * 2); // byte rate
  assert.equal(monoView.getUint16(32, true), 2); // block align
  assert.equal(monoView.getUint16(34, true), 16); // bits per sample
  assert.equal(new TextDecoder().decode(monoBytes.slice(36, 40)), 'data');
  assert.equal(monoView.getUint32(40, true), 8);
  assert.equal(monoBytes.length, 44 + 8);

  const stereo = fakeAudioBuffer([[0.1, 0.2], [-0.1, -0.2]], 48000);
  const stereoBytes = await wavBytes(stereo);
  const stereoView = new DataView(stereoBytes.buffer, stereoBytes.byteOffset, stereoBytes.byteLength);
  assert.equal(stereoView.getUint16(22, true), 2);
  assert.equal(stereoView.getUint32(24, true), 48000);
  assert.equal(stereoView.getUint32(28, true), 48000 * 4);
  assert.equal(stereoView.getUint16(32, true), 4);
  assert.equal(stereoView.getUint32(40, true), 8); // 2 frames * 2 ch * 2 bytes
  // Interleaving: data starts at byte 44 as L0 R0 L1 R1.
  for (const [off, expected] of [[44, 0.1], [46, -0.1], [48, 0.2], [50, -0.2]]) {
    const actual = stereoView.getInt16(off, true) / 32768;
    assert.ok(Math.abs(actual - expected) < 0.001, `offset ${off}: ${actual} vs ${expected}`);
  }
});

test('WAV encoder clamps samples to [-1, 1] and quantizes to int16', async () => {
  const buffer = fakeAudioBuffer([[2, -2, 0.5, -1, 1, NaN]]);
  const bytes = await wavBytes(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = [0, 1, 2, 3, 4, 5].map((i) => view.getInt16(44 + i * 2, true));
  assert.equal(samples[0], 32767); // +2 clamps to full scale positive
  assert.equal(samples[1], -32768); // -2 clamps to full scale negative
  assert.equal(samples[2], 16383); // 0.5 * 32767 truncated by int16 conversion
  assert.ok(Math.abs(samples[2] / 32768 - 0.5) < 0.001);
  assert.equal(samples[3], -32768); // -1 -> -32768 (0x8000)
  assert.equal(samples[4], 32767); // +1 -> 32767 (0x7fff)
  assert.equal(samples[5], 0); // NaN encoded as silence
});

test('WAV normalization peaks at exactly -1 dBFS across all channels', async () => {
  const stereo = fakeAudioBuffer([[0.1, -0.2], [0.05, 0.4]]);
  const gain = normalizeAudioBufferInPlace(stereo);
  assert.ok(Math.abs(gain - NEG_1_DBFS / 0.4) < 1e-6); // Float32 storage tolerance
  const peaks = [0, 1].map((c) =>
    Math.max(...[...stereo.getChannelData(c)].map(Math.abs)));
  assert.ok(Math.abs(Math.max(...peaks) - NEG_1_DBFS) < 1e-6);
  for (const peak of peaks) assert.ok(peak <= NEG_1_DBFS + 1e-9);

  // Encoded int16 peak also lands on -1 dBFS.
  const bytes = await wavBytes(stereo);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const encodedPeak = Math.max(
    ...[0, 1, 2, 3].map((i) => Math.abs(view.getInt16(44 + i * 2, true) / 32768)),
  );
  assert.ok(Math.abs(encodedPeak - NEG_1_DBFS) < 0.0002, `encoded peak ${encodedPeak}`);

  // Silence is a no-op (gain 0, samples untouched); NaNs are zeroed, not amplified.
  const silent = fakeAudioBuffer([[0, 0, 0]]);
  assert.equal(normalizeAudioBufferInPlace(silent), 0);
  assert.deepEqual([...silent.getChannelData(0)], [0, 0, 0]);

  const withNaN = fakeAudioBuffer([[NaN, 0.5]]);
  normalizeAudioBufferInPlace(withNaN);
  const data = withNaN.getChannelData(0);
  assert.equal(data[0], 0);
  assert.ok(Math.abs(Math.abs(data[1]) - NEG_1_DBFS) < 1e-6);
});

/* ------------------------------------------------------------------ */
/* MIDI exporter: minimal SMF parser                                   */
/* ------------------------------------------------------------------ */

function parseSmf(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), 'MThd');
  const headerLen = view.getUint32(4);
  const format = view.getUint16(8);
  const ntracks = view.getUint16(10);
  const division = view.getUint16(12);
  let offset = 8 + headerLen;
  const tracks = [];
  for (let t = 0; t < ntracks; t++) {
    assert.equal(new TextDecoder().decode(bytes.slice(offset, offset + 4)), 'MTrk');
    const len = view.getUint32(offset + 4);
    const start = offset + 8;
    const end = start + len;
    const events = [];
    let pos = start;
    let tick = 0;
    while (pos < end) {
      let delta = 0;
      let byte;
      do {
        byte = bytes[pos++];
        delta = (delta << 7) | (byte & 0x7f);
      } while (byte & 0x80);
      tick += delta;
      const status = bytes[pos];
      if (status === 0xff) {
        const type = bytes[pos + 1];
        let metaLen = 0;
        let lenByte;
        let lp = pos + 2;
        do {
          lenByte = bytes[lp++];
          metaLen = (metaLen << 7) | (lenByte & 0x7f);
        } while (lenByte & 0x80);
        const data = bytes.slice(lp, lp + metaLen);
        events.push({ tick, kind: 'meta', type, data });
        pos = lp + metaLen;
      } else {
        const hi = status & 0xf0;
        const takesTwo = hi === 0xc0 || hi === 0xd0;
        events.push({
          tick,
          kind: 'channel',
          status,
          channel: status & 0x0f,
          note: bytes[pos + 1],
          value: takesTwo ? undefined : bytes[pos + 2],
        });
        pos += takesTwo ? 2 : 3;
      }
    }
    assert.equal(pos, end, 'track consumed exactly');
    tracks.push(events);
    offset = end;
  }
  assert.equal(offset, bytes.length, 'file consumed exactly');
  return { format, division, tracks };
}

function demoSong(overrides = {}) {
  return {
    id: 'test', title: 'Test', keyRootPc: 0, isMinorKey: false, bpm: 120, grooveId: 'rock-ballad',
    sections: [{
      id: 'verse', type: 'Verse', label: 'Verse', chords: ['C', 'Am'], beatsPerChord: 4, repeats: 1,
      energy: 'medium', strumPatternId: 'down-up-eighths', lyrics: '',
    }],
    ...overrides,
  };
}

test('MIDI export is SMF Type 1 with 5 named tracks at 480 PPQ and balanced notes', async () => {
  const bytes = new Uint8Array(await buildSongMidiBlob(demoSong(), STANDARD).arrayBuffer());
  const smf = parseSmf(bytes);
  assert.equal(smf.format, 1);
  assert.equal(smf.division, 480);
  assert.equal(smf.tracks.length, 5);

  const trackNames = smf.tracks.map((events) => {
    const nameEvent = events.find((e) => e.kind === 'meta' && e.type === 0x03);
    return nameEvent ? new TextDecoder().decode(nameEvent.data) : null;
  });
  assert.deepEqual(trackNames, ['Conductor', 'Chords', 'Bass', 'Riff', 'Drums - Channel 10']);

  for (const events of smf.tracks) {
    assert.ok(
      events.some((e) => e.kind === 'meta' && e.type === 0x2f),
      'every track ends with End-of-Track meta',
    );
    const noteOns = events.filter((e) => e.kind === 'channel' && (e.status & 0xf0) === 0x90 && e.value > 0).length;
    const noteOffs = events.filter((e) => e.kind === 'channel' && (e.status & 0xf0) === 0x80).length;
    assert.equal(noteOns, noteOffs, 'note on/off balanced');
  }

  const allChannel = smf.tracks.flat().filter((e) => e.kind === 'channel');
  assert.ok(allChannel.some((e) => e.channel === 0 && e.note === 48), 'C root on guitar channel');
  assert.ok(allChannel.some((e) => e.channel === 1), 'bass channel used at medium energy');
  assert.ok(allChannel.some((e) => e.channel === 9), 'GM drums on channel 10 (index 9)');
  assert.ok(allChannel.some((e) => e.channel === 9 && e.note === 36), 'kick drum (GM 36)');
  assert.ok(allChannel.some((e) => e.channel === 9 && e.note === 42), 'closed hat (GM 42)');
});

test('MIDI exporter writes tempo and time-signature meta matching the song', async () => {
  const at120 = parseSmf(new Uint8Array(await buildSongMidiBlob(demoSong({ bpm: 120 }), STANDARD).arrayBuffer()));
  const conductor = at120.tracks[0];
  const tempo = conductor.find((e) => e.kind === 'meta' && e.type === 0x51);
  assert.ok(tempo);
  const micros = (tempo.data[0] << 16) | (tempo.data[1] << 8) | tempo.data[2];
  assert.equal(micros, 500000); // 60s / 120 BPM

  const timeSig = conductor.find((e) => e.kind === 'meta' && e.type === 0x58);
  assert.ok(timeSig);
  assert.deepEqual([...timeSig.data], [4, 2, 24, 8]); // 4/4

  const at90 = parseSmf(new Uint8Array(await buildSongMidiBlob(demoSong({ bpm: 90 }), STANDARD).arrayBuffer()));
  const tempo90 = at90.tracks[0].find((e) => e.kind === 'meta' && e.type === 0x51);
  assert.equal((tempo90.data[0] << 16) | (tempo90.data[1] << 8) | tempo90.data[2], Math.round(60000000 / 90));

  // Absurd BPMs clamp to the 30..300 export range (300 -> 200000 us/beat).
  const clamped = parseSmf(new Uint8Array(await buildSongMidiBlob(demoSong({ bpm: 1000 }), STANDARD).arrayBuffer()));
  const tempoClamped = clamped.tracks[0].find((e) => e.kind === 'meta' && e.type === 0x51);
  assert.equal((tempoClamped.data[0] << 16) | (tempoClamped.data[1] << 8) | tempoClamped.data[2], 200000);
});

test('MIDI low-energy sections drop bass/kick/snare; repeats multiply events; riff pitches map from strings', async () => {
  const lowSong = demoSong({
    sections: [{
      id: 'v', type: 'Verse', label: 'V', chords: ['C'], beatsPerChord: 4, repeats: 1,
      energy: 'low', strumPatternId: 'pop-rock', lyrics: '',
    }],
  });
  const low = parseSmf(new Uint8Array(await buildSongMidiBlob(lowSong, STANDARD).arrayBuffer()));
  const lowNoteOns = low.tracks.flat().filter(
    (e) => e.kind === 'channel' && (e.status & 0xf0) === 0x90 && e.value > 0,
  );
  assert.ok(!lowNoteOns.some((e) => e.channel === 1), 'no bass notes at low energy');
  assert.ok(!lowNoteOns.some((e) => e.channel === 9 && (e.note === 36 || e.note === 38)), 'no kick/snare at low energy');
  assert.ok(lowNoteOns.some((e) => e.channel === 9 && e.note === 42), 'hats still play at low energy');

  const countDrumOns = (smf) => smf.tracks[4].filter(
    (e) => e.kind === 'channel' && (e.status & 0xf0) === 0x90 && e.value > 0,
  ).length;
  const once = parseSmf(new Uint8Array(await buildSongMidiBlob(demoSong(), STANDARD).arrayBuffer()));
  const twiceSong = demoSong();
  twiceSong.sections = twiceSong.sections.map((s) => ({ ...s, repeats: 2 }));
  const twice = parseSmf(new Uint8Array(await buildSongMidiBlob(twiceSong, STANDARD).arrayBuffer()));
  assert.equal(countDrumOns(twice), countDrumOns(once) * 2);

  const riffSong = demoSong({
    sections: [{
      id: 'v', type: 'Verse', label: 'V', chords: ['C', 'G'], beatsPerChord: 4, repeats: 1,
      energy: 'high', strumPatternId: 'pop-rock', lyrics: '',
      riffSteps: [{ stringIndex: 5, fret: 3 }, null, { stringIndex: 0, fret: 0 }],
    }],
  });
  const withRiff = parseSmf(new Uint8Array(await buildSongMidiBlob(riffSong, STANDARD).arrayBuffer()));
  const riffNotes = withRiff.tracks[3]
    .filter((e) => e.kind === 'channel' && (e.status & 0xf0) === 0x90 && e.value > 0)
    .map((e) => e.note);
  // string 5 fret 3 = 64+3 = 67; string 0 fret 0 = 40.
  assert.deepEqual(riffNotes, [67, 40]);
});

/* ------------------------------------------------------------------ */
/* Persistence: storage envelope + .fretlab.json bundles               */
/* ------------------------------------------------------------------ */

function installFakeLocalStorage() {
  const store = new Map();
  const fake = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  const previous = globalThis.localStorage;
  globalThis.localStorage = fake;
  return () => {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  };
}

test('versioned storage round-trips objects/arrays and migrates legacy payloads', () => {
  const restore = installFakeLocalStorage();
  try {
    assert.equal(writeStoredObject('ws', { capo: 2, bpm: 120 }), true);
    assert.deepEqual(readStoredObject('ws', {}), { capo: 2, bpm: 120 });
    const envelope = JSON.parse(globalThis.localStorage.getItem('ws'));
    assert.equal(envelope.version, 1);
    assert.deepEqual(envelope.data, { capo: 2, bpm: 120 });

    assert.deepEqual(readStoredObject('missing', { a: 1 }), { a: 1 });
    globalThis.localStorage.setItem('corrupt', '{not json');
    assert.deepEqual(readStoredObject('corrupt', { a: 1 }), { a: 1 });
    globalThis.localStorage.setItem('oldver', JSON.stringify({ version: 99, data: { a: 2 } }));
    assert.deepEqual(readStoredObject('oldver', { a: 1 }), { a: 1 });

    const isNumber = (v) => typeof v === 'number';
    assert.equal(writeStoredArray('arr', [1, 2, 3]), true);
    assert.deepEqual(readStoredArray('arr', isNumber), [1, 2, 3]);
    // Legacy raw arrays (pre-envelope) still load, filtered by the guard.
    globalThis.localStorage.setItem('legacy', JSON.stringify([1, 'x', 2, null]));
    assert.deepEqual(readStoredArray('legacy', isNumber), [1, 2]);
  } finally {
    restore();
  }
});

test('.fretlab.json bundle round-trips workspace + room libraries and validates schema', () => {
  const workspace = {
    rootPc: 4, scaleId: 'minor-pentatonic', selectedTuningId: 'standard',
    stringsMidi: [...STANDARD], capo: 2, leftHanded: true, stringOrientationFlip: false,
    a4ReferenceHz: 432, viewMode: 'caged', selectedCagedIndex: 1,
    cagedAutoMode: 'chord-nearest', preferredCagedShape: 'E', showChordSkeleton: true,
    bars: [{ id: 'b1', chord: 'Em', beats: 4 }], bpm: 92, masterVol: 0.7, guitarTone: 'crunch',
  };
  const libraries = {
    savedJams: [PROGRESSION_PRESETS[0]],
    savedSongs: [SONG_BLUEPRINTS[0]],
    masteredKeys: ['A', 'E', 'G'],
  };

  const bundle = buildWorkspaceBundle(workspace, libraries, '2026-12-12T00:00:00.000Z');
  assert.equal(bundle.format, 'fretlab-project');
  assert.equal(bundle.version, 1);
  assert.equal(bundle.exportedAt, '2026-12-12T00:00:00.000Z');

  // Full serialize -> parse round-trip preserves every field.
  const parsed = parseWorkspaceBundle(JSON.parse(JSON.stringify(bundle)));
  assert.ok(parsed);
  assert.deepEqual(parsed.workspace, workspace);
  assert.deepEqual(parsed.libraries, libraries);

  // Strings-midiguard used by import: 4..8 strings, valid MIDI range only.
  assert.equal(isSupportedStringsMidi([28, 33, 38, 43]), true);
  assert.equal(isSupportedStringsMidi([40, 45, 50]), false);
  assert.equal(isSupportedStringsMidi([30, 35, 40, 45, 50, 55, 59, 64, 65]), false);
  assert.equal(isSupportedStringsMidi([40, 45, 50, 128]), false);
  assert.equal(isSupportedStringsMidi([40, 45, 50, NaN]), false);
  assert.equal(isSupportedStringsMidi('standard'), false);

  // Room-library guards accept real library entries and reject malformed ones.
  assert.equal(isSavedSong(SONG_BLUEPRINTS[0]), true);
  assert.equal(isSavedSong({ id: 'x', title: 'y', bpm: 90, sections: [{ chords: [1] }] }), false);
  assert.equal(isSavedJam(PROGRESSION_PRESETS[0]), true);
  assert.equal(isSavedJam({ id: 'x', title: 'y', bpm: 90, bars: [{ chord: 'C' }] }), false);

  // Invalid library entries are filtered, not fatal.
  const dirty = buildWorkspaceBundle(workspace, {
    savedJams: [PROGRESSION_PRESETS[0], { nope: true }],
    savedSongs: [{ nope: true }],
    masteredKeys: ['A', 42],
  });
  const cleaned = parseWorkspaceBundle(JSON.parse(JSON.stringify(dirty)));
  assert.equal(cleaned.libraries.savedJams.length, 1);
  assert.equal(cleaned.libraries.savedSongs.length, 0);
  assert.deepEqual(cleaned.libraries.masteredKeys, ['A']);

  // Schema validation rejects foreign/wrong-version/missing-workspace payloads.
  assert.equal(parseWorkspaceBundle(null), null);
  assert.equal(parseWorkspaceBundle('fretlab'), null);
  assert.equal(parseWorkspaceBundle({ format: 'other-app', version: 1, workspace: {} }), null);
  assert.equal(parseWorkspaceBundle({ format: 'fretlab-project', version: 2, workspace: {} }), null);
  assert.equal(parseWorkspaceBundle({ format: 'fretlab-project', version: 1 }), null);

  // Legacy bundles without libraries parse with libraries === null (import must not wipe libraries).
  const legacy = parseWorkspaceBundle({ format: 'fretlab-project', version: 1, workspace });
  assert.ok(legacy);
  assert.equal(legacy.libraries, null);
});

/* ------------------------------------------------------------------ */
/* Speed Trainer progression math                                      */
/* ------------------------------------------------------------------ */

test('Speed Trainer clamps BPM, ramps by step, caps at target and restarts after interval loops', () => {
  assert.equal(clampSpeedBpm(10), 30);
  assert.equal(clampSpeedBpm(400), 300);
  assert.equal(clampSpeedBpm(120.5), 120.5);

  const config = { start: 70, target: 100, step: 2, interval: 4 };
  let state = { count: 0, completed: 0, bpm: 70 };
  const seen = [];
  for (let i = 0; i < 19; i++) {
    state = advanceSpeedTrainer(state, config);
    seen.push(state);
  }
  // Ramp: 72, 74, ..., 100 (15 ticks to target).
  assert.deepEqual(seen.slice(0, 15).map((s) => s.bpm),
    [72, 74, 76, 78, 80, 82, 84, 86, 88, 90, 92, 94, 96, 98, 100]);
  assert.equal(seen[14].justReached, true);
  assert.equal(seen[14].completed, 1);
  // Hold at target for the remaining loops, then restart at tick 18.
  assert.equal(seen[15].bpm, 100);
  assert.equal(seen[16].bpm, 100);
  assert.equal(seen[17].restarted, true);
  assert.equal(seen[17].bpm, 70);
  assert.equal(seen[17].count, 0);
  assert.equal(seen[17].completed, 0);
  assert.equal(seen[18].bpm, 72);
});

test('Speed Trainer caps overshooting steps at target and handles interval=1 and fractional steps', () => {
  const coarse = { start: 70, target: 100, step: 7, interval: 4 };
  let state = { count: 0, completed: 0, bpm: 70 };
  const seq = [];
  for (let i = 0; i < 5; i++) {
    state = advanceSpeedTrainer(state, coarse);
    seq.push(state.bpm);
  }
  assert.deepEqual(seq, [77, 84, 91, 98, 100]);

  const everyLoop = { start: 70, target: 100, step: 30, interval: 1 };
  state = { count: 0, completed: 0, bpm: 70 };
  state = advanceSpeedTrainer(state, everyLoop); // reaches 100 -> immediately restarts
  assert.equal(state.restarted, true);
  assert.equal(state.bpm, 70);

  const fine = { start: 70, target: 72, step: 0.5, interval: 10 };
  state = { count: 0, completed: 0, bpm: 70 };
  for (let i = 0; i < 4; i++) state = advanceSpeedTrainer(state, fine);
  assert.equal(state.bpm, 72);
  assert.equal(state.justReached, true);

  // BPM never leaves [30, target] across a long run.
  let guarded = { count: 0, completed: 0, bpm: 30 };
  const wide = { start: 30, target: 290, step: 50, interval: 3 };
  for (let i = 0; i < 60; i++) {
    guarded = advanceSpeedTrainer(guarded, wide);
    assert.ok(guarded.bpm >= 30 && guarded.bpm <= 290, `bpm ${guarded.bpm} in range`);
  }
});

/* ------------------------------------------------------------------ */
/* Web MIDI trigger matching & dispatch                                */
/* ------------------------------------------------------------------ */

test('MIDI Learn trigger matching masks channel and distinguishes CC vs note', () => {
  const cc20 = { source: 'cc', value: 20 };
  assert.equal(matchesMidiTrigger({ data: new Uint8Array([0xb0, 20, 127]) }, cc20), true);
  assert.equal(matchesMidiTrigger({ data: new Uint8Array([0xb5, 20, 0]) }, cc20), true); // any channel
  assert.equal(matchesMidiTrigger({ data: new Uint8Array([0xb0, 21, 127]) }, cc20), false);
  assert.equal(matchesMidiTrigger({ data: new Uint8Array([0x90, 20, 100]) }, cc20), false);

  const note60 = { source: 'note', value: 60 };
  assert.equal(matchesMidiTrigger({ data: new Uint8Array([0x90, 60, 100]) }, note60), true);
  assert.equal(matchesMidiTrigger({ data: new Uint8Array([0x99, 60, 1]) }, note60), true);
  assert.equal(matchesMidiTrigger({ data: new Uint8Array([0x80, 60, 0]) }, note60), false); // note-off
  assert.equal(matchesMidiTrigger({ data: new Uint8Array([]) }, note60), false);
});

test('MIDI action dispatch routes to registered handlers and tolerates absence', () => {
  const calls = [];
  setMidiActionHandlers({
    'play-pause': () => calls.push('play-pause'),
    'looper-record': () => calls.push('looper-record'),
    'looper-overdub': () => calls.push('looper-overdub'),
    'next-section': () => calls.push('next-section'),
    'prev-section': () => calls.push('prev-section'),
    'tap-tempo': () => calls.push('tap-tempo'),
  });
  dispatchMidiAction('tap-tempo');
  dispatchMidiAction('play-pause');
  assert.deepEqual(calls, ['tap-tempo', 'play-pause']);

  setMidiActionHandlers(null);
  dispatchMidiAction('tap-tempo'); // must not throw
  assert.deepEqual(calls, ['tap-tempo', 'play-pause']);
});

test('Web MIDI is gracefully unavailable without navigator support', async () => {
  // Node test environment: no requestMIDIAccess, so support probe + access fail soft.
  assert.equal(isWebMidiSupported(), false);
  assert.equal(await requestMidiAccess(), null);
});

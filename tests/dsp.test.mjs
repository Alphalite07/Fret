import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeChromagram, detectPitchNsdf, estimateBpmFromTaps } from '../src/engine/audioDetection.ts';
import { detectPitchAutocorrelation } from '../src/engine/audioEngine.ts';
import { ChordStabilityVoter, PitchStabilizer, median } from '../src/engine/audioDsp.ts';

/* ------------------------------------------------------------------ */
/* Deterministic synthetic PCM helpers                                 */
/* ------------------------------------------------------------------ */

const centsError = (detected, reference) => Math.abs(1200 * Math.log2(detected / reference));
const midiOf = (freq) => Math.round(69 + 12 * Math.log2(freq / 440));

function sineBuffer(freq, sampleRate, length = 4096, amp = 0.3, harmonics = []) {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    let v = amp * Math.sin((2 * Math.PI * freq * i) / sampleRate);
    harmonics.forEach(([mult, relAmp], idx) => {
      v += amp * relAmp * Math.sin((2 * Math.PI * freq * mult * i) / sampleRate + idx * 0.7);
    });
    buf[i] = v;
  }
  return buf;
}

/** Deterministic white noise (linear congruential generator). */
function noiseBuffer(length = 4096, seed = 123456789) {
  const buf = new Float32Array(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i++) {
    state = (state * 1664525 + 1013904223) >>> 0;
    buf[i] = (state / 0xffffffff) * 2 - 1;
  }
  return buf;
}

/** Iterative radix-2 FFT magnitudes (test-side mirror of creating an 8192-pt analyser). */
function fftMagnitudes(real) {
  const n = real.length;
  const re = Float64Array.from(real);
  const im = new Float64Array(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cwr = 1;
      let cwi = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * cwr - im[i + k + len / 2] * cwi;
        const vi = re[i + k + len / 2] * cwi + im[i + k + len / 2] * cwr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
        const nwr = cwr * wr - cwi * wi;
        cwi = cwr * wi + cwi * wr;
        cwr = nwr;
      }
    }
  }
  const mags = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) mags[i] = Math.hypot(re[i], im[i]);
  return mags;
}

/**
 * Renders chord frequencies (with decaying harmonics, Hann window) through an
 * 8192-pt FFT and maps magnitudes to analyser-style byte bins relative to the
 * loudest bin over a 60 dB range, like getByteFrequencyData normalization.
 */
function chordBins(freqs, { sampleRate = 44100, fftSize = 8192 } = {}) {
  const x = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (fftSize - 1));
    let v = 0;
    for (const f of freqs) {
      v += 0.28 * Math.sin((2 * Math.PI * f * i) / sampleRate);
      v += 0.28 * 0.45 * Math.sin((2 * Math.PI * f * 2 * i) / sampleRate);
      v += 0.28 * 0.2 * Math.sin((2 * Math.PI * f * 3 * i) / sampleRate);
    }
    x[i] = v * win;
  }
  const mags = fftMagnitudes(x);
  const peak = Math.max(...mags);
  const bins = new Uint8Array(fftSize / 2);
  for (let i = 0; i < bins.length; i++) {
    const relDb = mags[i] > 0 ? 20 * Math.log10(mags[i] / peak) : -120;
    bins[i] = Math.max(0, Math.min(255, Math.round(((relDb + 60) / 60) * 255)));
  }
  return bins;
}

/** Runs the chromagram with the same smoothing feedback the live room uses. */
function detectChord(freqs) {
  const bins = chordBins(freqs);
  let smoothed = new Array(12).fill(0);
  let result = null;
  for (let iter = 0; iter < 12; iter++) {
    result = analyzeChromagram(bins, 44100, 8192, smoothed, false);
    smoothed = result.nextChroma;
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* McLeod NSDF pitch                                                   */
/* ------------------------------------------------------------------ */

test('NSDF is within ±2 cents (no octave error) on pure sines at 44.1k/48k', () => {
  // E2, A2, E3, A3, A4, E5 — the guitar-relevant pitch range.
  const cases = [
    [82.41, 40], [110, 45], [164.81, 52], [220, 57], [440, 69], [659.25, 76],
  ];
  for (const sampleRate of [44100, 48000]) {
    for (const [freq, midi] of cases) {
      const detected = detectPitchNsdf(sineBuffer(freq, sampleRate), sampleRate, 0.02);
      assert.ok(detected, `${freq}Hz @${sampleRate} detected`);
      assert.ok(
        centsError(detected.freq, freq) <= 2,
        `${freq}Hz @${sampleRate}: ${detected.freq.toFixed(2)} (${centsError(detected.freq, freq).toFixed(2)} cents)`,
      );
      assert.equal(midiOf(detected.freq), midi, `${freq}Hz octave check`);
      assert.ok(detected.clarity > 0.9, `${freq}Hz clarity ${detected.clarity}`);
    }
  }
});

test('NSDF keeps the fundamental on multi-harmonic tones (no octave/subharmonic errors)', () => {
  const harmonics = [[2, 0.6], [3, 0.35], [4, 0.18], [5, 0.1]];
  for (const sampleRate of [44100, 48000]) {
    for (const [freq, midi] of [[82.41, 40], [110, 45], [146.83, 50], [329.63, 64]]) {
      const detected = detectPitchNsdf(sineBuffer(freq, sampleRate, 4096, 0.3, harmonics), sampleRate, 0.02);
      assert.ok(detected, `${freq}Hz @${sampleRate}`);
      assert.ok(centsError(detected.freq, freq) <= 2, `${freq}Hz @${sampleRate} -> ${detected.freq.toFixed(2)}`);
      assert.equal(midiOf(detected.freq), midi, `${freq}Hz midi`);
    }
  }
});

test('NSDF rejects silence, sub-threshold signals, noise and invalid input', () => {
  assert.equal(detectPitchNsdf(new Float32Array(4096), 44100, 0.02), null);
  assert.equal(detectPitchNsdf(sineBuffer(440, 44100, 4096, 0.001), 44100, 0.02), null);
  assert.equal(detectPitchNsdf(noiseBuffer(), 44100, 0.02), null);
  assert.equal(detectPitchNsdf(new Float32Array(32), 44100, 0.001), null);
  const withNaN = sineBuffer(440, 44100);
  withNaN[100] = NaN;
  assert.equal(detectPitchNsdf(withNaN, 44100, 0.02), null);
  assert.equal(detectPitchNsdf(sineBuffer(440, 44100), 0, 0.02), null);
});

test('autocorrelation tuner detector agrees with NSDF within ±2 cents', () => {
  for (const sampleRate of [44100, 48000]) {
    for (const freq of [82.41, 110, 220, 440]) {
      const detected = detectPitchAutocorrelation(sineBuffer(freq, sampleRate), sampleRate);
      assert.ok(detected > 0, `${freq}Hz @${sampleRate}`);
      assert.ok(centsError(detected, freq) <= 2, `${freq}Hz -> ${detected.toFixed(2)}`);
    }
    const multi = detectPitchAutocorrelation(
      sineBuffer(82.41, sampleRate, 4096, 0.3, [[2, 0.6], [3, 0.35], [4, 0.18]]),
      sampleRate,
    );
    assert.ok(centsError(multi, 82.41) <= 2, `E2 multi-harmonic -> ${multi.toFixed(2)}`);
  }
  assert.equal(detectPitchAutocorrelation(new Float32Array(4096), 44100), -1);
});

/* ------------------------------------------------------------------ */
/* Stabilizers                                                         */
/* ------------------------------------------------------------------ */

test('PitchStabilizer smooths by median and requires 3 samples to accept an octave jump', () => {
  const stabilizer = new PitchStabilizer();
  assert.ok(Math.abs(stabilizer.push(440) - 440) < 0.1);
  assert.ok(Math.abs(stabilizer.push(441) - 440.5) < 1);
  // Isolated octave-up readings are suppressed...
  assert.equal(stabilizer.push(880), null);
  assert.equal(stabilizer.push(882), null);
  // ...until three consistent readings confirm the jump.
  assert.ok(Math.abs(stabilizer.push(881) - 881) < 2);
  stabilizer.reset();
  assert.ok(Math.abs(stabilizer.push(220) - 220) < 0.1);
  assert.equal(stabilizer.push(0), null);
  assert.equal(stabilizer.push(NaN), null);
  assert.equal(median([]), 0);
  assert.equal(median([5]), 5);
  assert.equal(median([1, 3]), 2);
});

test('ChordStabilityVoter locks only after a majority of recent frames agree', () => {
  const voter = new ChordStabilityVoter();
  assert.equal(voter.push('C'), null);
  assert.equal(voter.push('G'), null);
  assert.equal(voter.push('C'), null);
  assert.equal(voter.push('C'), 'C');

  const numeric = new ChordStabilityVoter();
  const sequence = [7, 7, 1, 7, 2];
  const votes = sequence.map((v) => numeric.push(v));
  assert.deepEqual(votes.slice(0, 2), [null, null]);
  assert.equal(votes[4], 7);
  numeric.reset();
  assert.equal(numeric.push(7), null);
});

/* ------------------------------------------------------------------ */
/* 8192-pt FFT chromagram chord detection                              */
/* ------------------------------------------------------------------ */

test('chromagram identifies C major and A minor triads from synthesized PCM', () => {
  const cMajor = detectChord([130.81, 164.81, 196.0]); // C3 E3 G3
  assert.ok(cMajor.match);
  assert.equal(cMajor.match.chord, 'C');
  assert.ok(cMajor.match.confidence >= 60, `C confidence ${cMajor.match.confidence}`);
  assert.deepEqual([...cMajor.match.activePcs].sort((a, b) => a - b), [0, 4, 7]);

  const aMinor = detectChord([110.0, 130.81, 164.81]); // A2 C3 E3
  assert.ok(aMinor.match);
  assert.equal(aMinor.match.chord, 'Am');
  assert.ok(aMinor.match.confidence >= 60, `Am confidence ${aMinor.match.confidence}`);
  assert.deepEqual([...aMinor.match.activePcs].sort((a, b) => a - b), [0, 4, 9]);
});

test('chromagram identifies seventh and minor chords beyond triads', () => {
  assert.equal(detectChord([98.0, 123.47, 146.83, 174.61]).match.chord, 'G7'); // G2 B2 D3 F3
  assert.equal(detectChord([82.41, 103.83, 123.47]).match.chord, 'E'); // E2 G#2 B2
  assert.equal(detectChord([146.83, 174.61, 220.0]).match.chord, 'Dm'); // D3 F3 A3
});

test('chromagram stays silent on empty bins and roots a single tone correctly', () => {
  const silent = analyzeChromagram(new Uint8Array(4096), 44100, 8192, new Array(12).fill(0), false);
  assert.equal(silent.match, null);
  assert.equal(silent.polyCount, 0);

  const single = detectChord([440.0]); // A4 alone
  assert.ok(single.match);
  assert.equal(single.match.rootPc, 9);
});

/* ------------------------------------------------------------------ */
/* Clap / tap BPM                                                      */
/* ------------------------------------------------------------------ */

/**
 * Synthesizes a percussive click train and picks onsets with the same
 * frame-energy rule the live room uses (EMA follower, jump threshold,
 * 280 ms refractory), yielding tap timestamps for estimateBpmFromTaps.
 */
function detectTapsFromClickTrain({ bpm, seconds = 6, sampleRate = 44100, jitterMs = null }) {
  const intervalMs = 60000 / bpm;
  const total = Math.floor(seconds * sampleRate);
  const pcm = new Float32Array(total);
  const clickLen = Math.floor(sampleRate * 0.03); // 30 ms burst
  let seedState = 987654321;
  const rand = () => {
    seedState = (seedState * 1664525 + 1013904223) >>> 0;
    return seedState / 0xffffffff;
  };
  for (let t = intervalMs / 2; t < seconds * 1000; t += intervalMs) {
    const jitter = jitterMs ? (rand() * 2 - 1) * jitterMs : 0;
    const start = Math.floor(((t + jitter) / 1000) * sampleRate);
    for (let i = 0; i < clickLen && start + i < total; i++) {
      const decay = Math.exp(-i / (sampleRate * 0.008));
      pcm[start + i] += 0.9 * decay * Math.sin((2 * Math.PI * 1200 * i) / sampleRate);
    }
  }

  const frameSize = 512;
  const gate = 0.012;
  const clapThreshold = Math.max(0.05, gate * 4.2);
  let prevEnergy = 0;
  let lastTapAt = -Infinity;
  const taps = [];
  for (let start = 0; start + frameSize <= total; start += frameSize) {
    let sumSq = 0;
    for (let i = start; i < start + frameSize; i++) sumSq += pcm[i] * pcm[i];
    const rms = Math.sqrt(sumSq / frameSize);
    const nowMs = (start / sampleRate) * 1000;
    const energyJump = rms - prevEnergy;
    prevEnergy = prevEnergy * 0.72 + rms * 0.28;
    if (rms > clapThreshold && energyJump > clapThreshold * 0.55 && nowMs - lastTapAt > 280) {
      lastTapAt = nowMs;
      taps.push(nowMs);
    }
  }
  return taps;
}

test('click-train PCM at 120 BPM yields a 120 BPM estimate (±2)', () => {
  const taps = detectTapsFromClickTrain({ bpm: 120 });
  assert.ok(taps.length >= 8, `detected ${taps.length} taps`);
  const estimate = estimateBpmFromTaps(taps);
  assert.ok(estimate);
  assert.ok(Math.abs(estimate.bpm - 120) <= 2, `estimated ${estimate.bpm}`);
  assert.ok(estimate.stability >= 80, `stability ${estimate.stability}`);
});

test('click trains at 90 and 140 BPM are estimated accurately', () => {
  for (const bpm of [90, 140]) {
    const taps = detectTapsFromClickTrain({ bpm, seconds: 8 });
    const estimate = estimateBpmFromTaps(taps);
    assert.ok(estimate, `${bpm} BPM`);
    assert.ok(Math.abs(estimate.bpm - bpm) <= 2, `${bpm} BPM -> ${estimate.bpm}`);
  }
});

test('jittered clicks and outlier taps do not destabilize the BPM estimate', () => {
  const jittered = detectTapsFromClickTrain({ bpm: 120, jitterMs: 15 });
  const jitterEstimate = estimateBpmFromTaps(jittered);
  assert.ok(Math.abs(jitterEstimate.bpm - 120) <= 3, `jitter -> ${jitterEstimate.bpm}`);

  // One spurious tap halfway between beats must be trimmed by the median filter.
  const taps = detectTapsFromClickTrain({ bpm: 120, seconds: 6 });
  const withOutlier = [...taps.slice(0, 5), (taps[4] + taps[5]) / 2, ...taps.slice(5)].sort((a, b) => a - b);
  assert.equal(estimateBpmFromTaps(withOutlier).bpm, 120);
});

test('estimateBpmFromTaps converts medians, clamps range and rejects unusable input', () => {
  const at = (intervalMs, count) => Array.from({ length: count }, (_, i) => i * intervalMs);
  assert.equal(estimateBpmFromTaps(at(500, 9)).bpm, 120);
  assert.equal(estimateBpmFromTaps(at(500, 9)).stability, 99);
  assert.equal(estimateBpmFromTaps(at(667, 8)).bpm, 90);
  assert.equal(estimateBpmFromTaps(at(500, 2)).bpm, 120);
  // Faster than the 240 BPM ceiling clamps instead of reporting 286.
  assert.equal(estimateBpmFromTaps(at(210, 10)).bpm, 240);

  assert.equal(estimateBpmFromTaps([]), null);
  assert.equal(estimateBpmFromTaps([1000]), null);
  assert.equal(estimateBpmFromTaps([0, 5000]), null); // median outside 200..1600 ms
  assert.equal(estimateBpmFromTaps([0, 100]), null); // faster than the 200 ms floor
});

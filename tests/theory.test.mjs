import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAGED_ORDER,
  CHORD_QUALITIES,
  LICK_STYLE_META,
  MODE_BRIGHTNESS_SPECTRUM,
  NOTES_FLAT,
  NOTES_SHARP,
  SCALES,
  TUNING_PRESETS,
  analyzeProgressionForScales,
  countSyllablesInLine,
  countSyllablesInWord,
  findChordsFromNotes,
  findChordVoicings,
  findRhymesForWord,
  findScalesFromNotes,
  freqToMidi,
  generateLickInWindow,
  getCagedWindows,
  getDiatonicChords,
  getRomanForChord,
  getSmartNextChordSuggestions,
  getThreeNpsNotes,
  midiToFreq,
  midiToNoteName,
  mod12,
  noteName,
  parseChordSymbol,
  parseNoteToPc,
  reharmonizeProgression,
  resolveCagedForState,
  shouldUseFlats,
  transposeChordSymbol,
} from '../src/engine/theory.ts';

const scaleById = (id) => SCALES.find((s) => s.id === id);
const tuningById = (id) => TUNING_PRESETS.find((t) => t.id === id);
const STANDARD = tuningById('standard').stringsMidi;

/* ------------------------------------------------------------------ */
/* Enharmonic spelling                                                 */
/* ------------------------------------------------------------------ */

test('noteName covers all 12 pitch classes in sharp and flat spellings', () => {
  for (let pc = 0; pc < 12; pc++) {
    assert.equal(noteName(pc, false), NOTES_SHARP[pc], `sharp ${pc}`);
    assert.equal(noteName(pc, true), NOTES_FLAT[pc], `flat ${pc}`);
  }
  // Enharmonic equivalents share a pitch class but spell differently.
  assert.equal(noteName(1, false), 'C#');
  assert.equal(noteName(1, true), 'Db');
  assert.equal(noteName(10, false), 'A#');
  assert.equal(noteName(10, true), 'Bb');
  // Wrap-around outside 0..11.
  assert.equal(noteName(12), 'C');
  assert.equal(noteName(-1), 'B');
  assert.equal(noteName(25, true), 'Db');
});

test('parseNoteToPc resolves enharmonic edge spellings (B#, Cb, E#, Fb)', () => {
  assert.equal(parseNoteToPc('C'), 0);
  assert.equal(parseNoteToPc('B#'), 0);
  assert.equal(parseNoteToPc('Cb'), 11);
  assert.equal(parseNoteToPc('E#'), 5);
  assert.equal(parseNoteToPc('Fb'), 4);
  assert.equal(parseNoteToPc('Db'), parseNoteToPc('C#'));
  assert.equal(parseNoteToPc('A#'), parseNoteToPc('Bb'));
  assert.equal(parseNoteToPc(''), null);
  assert.equal(parseNoteToPc('H'), null);
});

test('midiToNoteName assigns the correct octave across boundaries', () => {
  assert.equal(midiToNoteName(60), 'C4');
  assert.equal(midiToNoteName(59), 'B3');
  assert.equal(midiToNoteName(69), 'A4');
  assert.equal(midiToNoteName(70, true), 'Bb4');
  assert.equal(midiToNoteName(40), 'E2');
});

test('shouldUseFlats prefers flats in flat keys only', () => {
  assert.equal(shouldUseFlats(5), true); // F major
  assert.equal(shouldUseFlats(10), true); // Bb major
  assert.equal(shouldUseFlats(3), true); // Eb major
  assert.equal(shouldUseFlats(0), false); // C major
  assert.equal(shouldUseFlats(7), false); // G major
  assert.equal(shouldUseFlats(2, true), true); // D minor
  assert.equal(shouldUseFlats(0, true), true); // C minor
  assert.equal(shouldUseFlats(9, true), false); // A minor
  assert.equal(shouldUseFlats(4, true), false); // E minor
});

test('frequency/MIDI conversions round-trip and honor A4 reference', () => {
  assert.equal(midiToFreq(69), 440);
  assert.ok(Math.abs(midiToFreq(60) - 261.6256) < 0.01);
  assert.ok(Math.abs(midiToFreq(40) - 82.4069) < 0.01); // E2
  assert.ok(Math.abs(midiToFreq(45) - 110) < 0.001); // A2
  for (let midi = 24; midi <= 96; midi++) {
    assert.ok(Math.abs(freqToMidi(midiToFreq(midi)) - midi) < 1e-9, `midi ${midi}`);
  }
  assert.equal(midiToFreq(69, 432), 432);
  // 440 Hz against a 432 Hz reference is +31.8 cents sharp of A4=69.
  assert.ok(Math.abs(freqToMidi(440, 432) - 69.318) < 0.01);
  assert.ok(Math.abs(freqToMidi(440, 444) - 68.843) < 0.01);
});

/* ------------------------------------------------------------------ */
/* Scales & modes                                                      */
/* ------------------------------------------------------------------ */

test('every scale definition is a well-formed interval set', () => {
  assert.ok(SCALES.length >= 18);
  for (const scale of SCALES) {
    assert.equal(scale.intervals[0], 0, scale.id);
    const sorted = [...scale.intervals].sort((a, b) => a - b);
    assert.deepEqual(scale.intervals, sorted, `${scale.id} sorted`);
    assert.equal(new Set(scale.intervals).size, scale.intervals.length, `${scale.id} unique`);
    assert.ok(scale.intervals.every((i) => i >= 0 && i <= 11), scale.id);
    assert.ok(scale.characteristicIntervals.every((i) => scale.intervals.includes(i)), scale.id);
  }
});

test('canonical scale/mode intervals match music theory', () => {
  assert.deepEqual(scaleById('major').intervals, [0, 2, 4, 5, 7, 9, 11]); // Ionian
  assert.deepEqual(scaleById('dorian').intervals, [0, 2, 3, 5, 7, 9, 10]);
  assert.deepEqual(scaleById('phrygian').intervals, [0, 1, 3, 5, 7, 8, 10]);
  assert.deepEqual(scaleById('lydian').intervals, [0, 2, 4, 6, 7, 9, 11]);
  assert.deepEqual(scaleById('mixolydian').intervals, [0, 2, 4, 5, 7, 9, 10]);
  assert.deepEqual(scaleById('natural-minor').intervals, [0, 2, 3, 5, 7, 8, 10]); // Aeolian
  assert.deepEqual(scaleById('locrian').intervals, [0, 1, 3, 5, 6, 8, 10]);
  assert.deepEqual(scaleById('harmonic-minor').intervals, [0, 2, 3, 5, 7, 8, 11]);
  assert.deepEqual(scaleById('melodic-minor').intervals, [0, 2, 3, 5, 7, 9, 11]);
  assert.deepEqual(scaleById('minor-pentatonic').intervals, [0, 3, 5, 7, 10]);
  assert.deepEqual(scaleById('major-pentatonic').intervals, [0, 2, 4, 7, 9]);
  assert.deepEqual(scaleById('blues').intervals, [0, 3, 5, 6, 7, 10]);
});

test('modes are rotations of the major scale pitch-class set', () => {
  const pcsOf = (root, intervals) => new Set(intervals.map((i) => mod12(root + i)));
  const cMajor = pcsOf(0, scaleById('major').intervals);
  // D Dorian, E Phrygian, F Lydian, G Mixolydian, A Aeolian, B Locrian all = C major pcs.
  for (const [root, id] of [[2, 'dorian'], [4, 'phrygian'], [5, 'lydian'], [7, 'mixolydian'], [9, 'natural-minor'], [11, 'locrian']]) {
    assert.deepEqual(pcsOf(root, scaleById(id).intervals), cMajor, `${id} rotation`);
  }
  // Phrygian Dominant is the 5th mode of harmonic minor: E Phrygian Dom = A harmonic minor pcs.
  assert.deepEqual(
    pcsOf(4, scaleById('phrygian-dominant').intervals),
    pcsOf(9, scaleById('harmonic-minor').intervals),
  );
});

test('brightness spectrum lists the seven modes brightest-first and exists in SCALES', () => {
  assert.equal(MODE_BRIGHTNESS_SPECTRUM.length, 7);
  const brightness = MODE_BRIGHTNESS_SPECTRUM.map((m) => m.brightness);
  assert.deepEqual(brightness, [...brightness].sort((a, b) => b - a));
  for (const mode of MODE_BRIGHTNESS_SPECTRUM) {
    assert.ok(SCALES.some((s) => s.id === mode.id), mode.id);
  }
});

test('diatonic chords of C major and A natural minor are correct', () => {
  const cMajor = getDiatonicChords(0, scaleById('major'));
  assert.deepEqual(cMajor.map((c) => c.rootPc), [0, 2, 4, 5, 7, 9, 11]);
  assert.deepEqual(cMajor.map((c) => c.qualitySuffix), ['', 'm', 'm', '', '', 'm', 'dim']);
  assert.deepEqual(cMajor.map((c) => c.symbol), ['C', 'Dm', 'Em', 'F', 'G', 'Am', 'Bdim']);

  const aMinor = getDiatonicChords(9, scaleById('natural-minor'));
  assert.deepEqual(aMinor.map((c) => c.qualitySuffix), ['m', 'dim', '', 'm', 'm', '', '']);
  assert.equal(aMinor[0].symbol, 'Am');
  assert.equal(aMinor[2].symbol, 'C');
});

test('findScalesFromNotes exactly fits the C major pitch set at C major only', () => {
  const results = findScalesFromNotes([0, 2, 4, 5, 7, 9, 11]);
  assert.ok(results.length > 0);
  assert.equal(results[0].exactFit, true);
  assert.equal(results[0].rootPc, 0);
  assert.equal(results[0].scale.id, 'major');
  assert.deepEqual(findScalesFromNotes([]), []);
});

/* ------------------------------------------------------------------ */
/* Chord parsing, detection & voicings                                 */
/* ------------------------------------------------------------------ */

test('parseChordSymbol handles roots, qualities, slash bass and rejects junk', () => {
  const cases = [
    ['C', 0, [0, 4, 7], 0],
    ['Am', 9, [0, 3, 7], 9],
    ['Bbmaj7', 10, [0, 4, 7, 11], 10],
    ['F#m7b5', 6, [0, 3, 6, 10], 6],
    ['G7', 7, [0, 4, 7, 10], 7],
    ['D/F#', 2, [0, 4, 7], 6],
    ['Asus4', 9, [0, 5, 7], 9],
    ['Cadd9', 0, [0, 2, 4, 7], 0],
    ['Edim7', 4, [0, 3, 6, 9], 4],
    ['Eaug', 4, [0, 4, 8], 4],
    ['C5', 0, [0, 7], 0],
  ];
  for (const [symbol, rootPc, intervals, bassPc] of cases) {
    const parsed = parseChordSymbol(symbol);
    assert.ok(parsed, symbol);
    assert.equal(parsed.rootPc, rootPc, symbol);
    assert.deepEqual([...parsed.intervals].sort((a, b) => a - b), [...intervals].sort((a, b) => a - b), symbol);
    assert.equal(parsed.bassPc, bassPc, symbol);
  }
  assert.equal(parseChordSymbol(''), null);
  assert.equal(parseChordSymbol('H'), null);
  assert.equal(parseChordSymbol('123'), null);
  // Every advertised quality suffix round-trips through the parser.
  for (const q of CHORD_QUALITIES) {
    const parsed = parseChordSymbol(`C${q.suffix}`);
    assert.ok(parsed, q.suffix);
    assert.deepEqual(
      [...parsed.intervals].sort((a, b) => a - b),
      [...new Set(q.intervals.map(mod12))].sort((a, b) => a - b),
      q.suffix,
    );
  }
});

test('findChordsFromNotes reverse-identifies triads and slash bass', () => {
  const cMajor = findChordsFromNotes([0, 4, 7]);
  assert.equal(cMajor[0].symbol, 'C');
  assert.equal(cMajor[0].score, 100);

  const aMinor = findChordsFromNotes([9, 0, 4]);
  assert.equal(aMinor[0].symbol, 'Am');

  const slash = findChordsFromNotes([0, 4, 7], 4);
  assert.ok(slash[0].symbol.startsWith('C'), slash[0].symbol);
  assert.ok(slash[0].symbol.includes('/E'), slash[0].symbol);

  assert.deepEqual(findChordsFromNotes([0]), []);
  assert.deepEqual(findChordsFromNotes([]), []);
});

test('analyzeProgressionForScales ranks the home key first for common progressions', () => {
  const results = analyzeProgressionForScales(['Am', 'F', 'C', 'G']);
  assert.ok(results.length > 0);
  assert.ok(results[0].score >= 85, `top score ${results[0].score}`);
  const topKeys = results.slice(0, 3).map((r) => `${r.rootName} ${r.scale.id}`);
  assert.ok(
    topKeys.some((k) => k === 'C major' || k === 'A natural-minor' || k === 'C major-pentatonic'),
    topKeys.join(' | '),
  );
  assert.deepEqual(analyzeProgressionForScales([]), []);
  assert.deepEqual(analyzeProgressionForScales(['notachord']), []);
});

test('findChordVoicings only fret chord tones with the correct bass note', () => {
  const tunings = ['standard', 'bass-4', '7-standard', '8-standard', 'ukulele', 'mandolin']
    .map(tuningById);
  for (const chord of ['C', 'Am', 'G7', 'Bbmaj7', 'F#m7b5', 'D/F#']) {
    const parsed = parseChordSymbol(chord);
    const targetPcs = new Set(parsed.intervals.map((i) => mod12(parsed.rootPc + i)));
    for (const tuning of tunings) {
      const voicings = findChordVoicings(chord, tuning.stringsMidi);
      assert.ok(voicings.length > 0, `${chord} on ${tuning.id}`);
      for (const voicing of voicings) {
        assert.equal(voicing.frets.length, tuning.stringsMidi.length, `${chord}/${tuning.id} length`);
        const sounded = voicing.frets
          .map((fret, s) => (fret === null ? null : mod12(tuning.stringsMidi[s] + fret)))
          .filter((pc) => pc !== null);
        assert.ok(sounded.length >= 2, `${chord}/${tuning.id} sounds strings`);
        assert.ok(sounded.every((pc) => targetPcs.has(pc)), `${chord}/${tuning.id} only chord tones`);
        if (voicing.voicingType !== 'Drop-2' && voicing.voicingType !== 'Upper Triad') {
          assert.equal(sounded[0], parsed.bassPc, `${chord}/${tuning.id} bass pc`);
        }
      }
    }
  }
  assert.deepEqual(findChordVoicings('notachord', STANDARD), []);
});

test('roman numerals, suggestions and reharm stay tonal', () => {
  assert.equal(getRomanForChord('C', 0), 'I');
  assert.equal(getRomanForChord('G', 0), 'V');
  assert.equal(getRomanForChord('Am', 0), 'vi');
  assert.ok(getRomanForChord('Bdim', 0).includes('°'));
  assert.equal(getRomanForChord('notachord', 0), '?');

  const majorSuggestions = getSmartNextChordSuggestions(0, false);
  assert.deepEqual(
    [...new Set(majorSuggestions.map((s) => s.category))].sort(),
    ['Bass Voice-Lead', 'Borrowed / Spice', 'Diatonic', 'Secondary Dom'],
  );
  assert.ok(majorSuggestions.some((s) => s.chord === 'G' && s.category === 'Diatonic'));
  const minorSuggestions = getSmartNextChordSuggestions(9, true);
  assert.ok(minorSuggestions.some((s) => s.chord === 'Am' && s.category === 'Diatonic'));

  const jazz = reharmonizeProgression(['C', 'G', 'Am', 'F'], 'jazz', 0, false);
  assert.equal(jazz.length, 4);
  assert.equal(jazz[0], 'Cmaj7');
  assert.equal(jazz[3], 'Fmaj7');
  const rock = reharmonizeProgression(['C', 'Am'], 'rock', 0, false);
  assert.equal(parseChordSymbol(rock[rock.length - 1]).rootPc, 10); // bVII cadence
});

/* ------------------------------------------------------------------ */
/* CAGED boxes, 3NPS, capo & fret-to-MIDI                              */
/* ------------------------------------------------------------------ */

test('CAGED windows tile the neck in order with correct skeleton pitch classes', () => {
  for (const rootPc of [0, 4, 9, 10]) {
    for (const isMinor of [false, true]) {
      const windows = getCagedWindows(rootPc, STANDARD, 24, isMinor);
      assert.ok(windows.length >= 10, `root ${rootPc} minor=${isMinor}`);
      const shapes = new Set(windows.map((w) => w.shape));
      assert.deepEqual([...shapes].sort(), ['A', 'C', 'D', 'E', 'G']);
      for (let i = 1; i < windows.length; i++) {
        assert.ok(windows[i].minFret >= windows[i - 1].minFret, 'sorted by minFret');
      }
      for (const win of windows) {
        assert.ok(win.minFret >= 0 && win.maxFret <= 24, `bounds r${rootPc}`);
        assert.ok(win.maxFret - win.minFret <= 4, `span r${rootPc} ${win.shape}`);
        assert.ok(CAGED_ORDER.includes(win.shape));
        for (const note of win.chordSkeleton) {
          assert.ok(note.fret >= 0 && note.fret <= 24);
          assert.equal(
            mod12(STANDARD[note.stringIndex] + note.fret),
            mod12(rootPc + note.interval),
            `skeleton pc r${rootPc} ${win.shape} s${note.stringIndex} f${note.fret}`,
          );
        }
      }
    }
  }
});

test('CAGED windows repeat at +12 frets and shift with the root', () => {
  const eShapeRoots = getCagedWindows(4, STANDARD, 24).filter((w) => w.shape === 'E');
  const anchors = eShapeRoots.map((w) => w.anchorFret).sort((a, b) => a - b);
  assert.ok(anchors.includes(0), `E-shape at open E: ${anchors}`);
  assert.ok(anchors.includes(12), `E-shape repeats +12: ${anchors}`);

  // Transposing the root by +7 (a fifth) moves the E-shape anchor by +7 mod 12.
  const gAnchors = getCagedWindows(11, STANDARD, 24)
    .filter((w) => w.shape === 'E').map((w) => w.anchorFret);
  assert.ok(gAnchors.includes(7), `E-shape for B root anchors at 7: ${gAnchors}`);
});

test('capo transposition shifts sounding pitch while relative shapes stay put', () => {
  assert.equal(transposeChordSymbol('C', 2), 'D');
  assert.equal(transposeChordSymbol('Am', 3), 'Cm');
  assert.equal(transposeChordSymbol('G/B', 2), 'A/C#');
  assert.equal(transposeChordSymbol('Bb', 2, true), 'C');

  for (let capo = 0; capo <= 12; capo++) {
    const shifted = STANDARD.map((m) => m + capo);
    // Relative fret 0 with capo N sounds exactly open+N semitones.
    assert.equal(mod12(shifted[0]), mod12(STANDARD[0] + capo), `capo ${capo}`);
    // An Am shape played at relative capo 2 sounds Bm.
    const windows = getCagedWindows(11, shifted, 24 - capo, true);
    assert.ok(windows.length > 0, `capo ${capo} windows`);
    assert.ok(windows.every((w) => w.maxFret <= 24 - capo), `capo ${capo} bounds`);
    for (const win of windows) {
      for (const note of win.chordSkeleton) {
        assert.equal(
          mod12(shifted[note.stringIndex] + note.fret),
          mod12(11 + note.interval),
          `capo ${capo} skeleton`,
        );
      }
    }
  }
  // 12-semitone transposition is spelling-identical in pitch class.
  assert.equal(parseChordSymbol(transposeChordSymbol('F#m7', 12)).rootPc, 6);
});

test('fret-to-MIDI mapping is exact for every tuning preset', () => {
  assert.deepEqual(tuningById('standard').stringsMidi, [40, 45, 50, 55, 59, 64]);
  assert.deepEqual(tuningById('bass-4').stringsMidi, [28, 33, 38, 43]);
  assert.deepEqual(tuningById('8-standard').stringsMidi, [30, 35, 40, 45, 50, 55, 59, 64]);
  assert.equal(tuningById('ukulele').stringsMidi[0], 67); // re-entrant G4 first string

  for (const tuning of TUNING_PRESETS) {
    for (const open of tuning.stringsMidi) {
      // Fret 12 is the octave: same pitch class, +12 semitones, +x2 frequency.
      assert.equal(mod12(open + 12), mod12(open), tuning.id);
      assert.ok(Math.abs(midiToFreq(open + 12) / midiToFreq(open) - 2) < 1e-9, tuning.id);
    }
  }
  assert.ok(Math.abs(midiToFreq(40) - 82.41) < 0.01); // E2 in the task spec
});

test('3NPS positions stay in scale, in bounds, on 4/6/7/8-string tunings', () => {
  const tunings = [4, 6, 7, 8].map((n) => TUNING_PRESETS.find((t) => t.stringsMidi.length === n));
  for (const tuning of tunings) {
    assert.ok(tuning, 'tuning exists');
    const rootPc = 4;
    const scalePcs = new Set(scaleById('major').intervals.map((i) => mod12(rootPc + i)));
    const notes = getThreeNpsNotes(rootPc, scaleById('major').intervals, tuning.stringsMidi, 0, 20);
    assert.ok(notes.size > 0, tuning.id);
    for (const key of notes) {
      const [s, f] = key.split('-').map(Number);
      assert.ok(s >= 0 && s < tuning.stringsMidi.length, `${tuning.id} string ${key}`);
      assert.ok(f >= 0 && f <= 20, `${tuning.id} fret ${key}`);
      assert.ok(scalePcs.has(mod12(tuning.stringsMidi[s] + f)), `${tuning.id} pc ${key}`);
    }
  }
  // Scales with fewer than 5 notes have no 3NPS form.
  assert.equal(getThreeNpsNotes(0, [0, 2, 4], STANDARD, 0, 22).size, 0);
});

test('all 12 lick styles generate playable, deterministic phrases in-window', () => {
  const eMinorPent = scaleById('minor-pentatonic');
  const cMajor = parseChordSymbol('C');
  for (const meta of LICK_STYLE_META) {
    const lick = generateLickInWindow(4, eMinorPent, STANDARD, 5, 12, meta.id, cMajor, 3);
    assert.ok(lick.length >= 1 && lick.length <= 8, `${meta.id} length ${lick.length}`);
    for (const step of lick) {
      assert.ok(step.hits.length >= 1);
      for (const hit of step.hits) {
        assert.ok(hit.stringIndex >= 0 && hit.stringIndex < 6, `${meta.id} string`);
        assert.ok(hit.fret >= 0 && hit.fret <= 22, `${meta.id} fret`);
        assert.equal(hit.midi, STANDARD[hit.stringIndex] + hit.fret, `${meta.id} midi math`);
      }
    }
    const again = generateLickInWindow(4, eMinorPent, STANDARD, 5, 12, meta.id, cMajor, 3);
    assert.deepEqual(again, lick, `${meta.id} deterministic`);
  }
  // Arpeggio styles draw exclusively from chord tones.
  const sweep = generateLickInWindow(4, eMinorPent, STANDARD, 5, 12, 'arpeggio-sweep', cMajor, 0);
  const chordPcs = new Set(cMajor.intervals.map((i) => mod12(cMajor.rootPc + i)));
  assert.ok(sweep.every((step) => step.hits.every((h) => chordPcs.has(mod12(h.midi)))));
});

test('resolveCagedForState resolves every auto-switch mode', () => {
  const base = {
    scaleRootPc: 9,
    scaleIsMinor: true,
    relativeCaged: false,
    stringsMidi: STANDARD,
    maxFrets: 22,
    manualIndex: 1,
    preferredShape: 'E',
    activeChord: parseChordSymbol('Am'),
    nextChord: parseChordSymbol('F'),
    lastAnchorFret: 5,
    barIndex: 0,
  };
  for (const mode of ['off', 'chord-nearest', 'chord-shape-lock', 'chord-climb', 'chord-bridge', 'scale-cycle']) {
    const resolved = resolveCagedForState({ ...base, mode });
    assert.ok(resolved.activeWindow, mode);
    assert.ok(CAGED_ORDER.includes(resolved.activeWindow.shape), mode);
    assert.ok(resolved.reason.length > 0, mode);
  }
  const bridge = resolveCagedForState({ ...base, mode: 'chord-bridge' });
  assert.ok(bridge.nextWindow, 'bridge previews next chord shape');
  const locked = resolveCagedForState({ ...base, mode: 'chord-shape-lock' });
  assert.equal(locked.activeWindow.shape, 'E');
});

/* ------------------------------------------------------------------ */
/* Lyrics helpers                                                      */
/* ------------------------------------------------------------------ */

test('syllable counting and rhyme finding behave sanely', () => {
  assert.equal(countSyllablesInWord(''), 0);
  assert.equal(countSyllablesInWord('cat'), 1);
  assert.equal(countSyllablesInWord('hello'), 2);
  assert.equal(countSyllablesInLine('[Am] hello cat'), 3); // chord markers stripped
  assert.equal(countSyllablesInLine(''), 0);

  const rhymes = findRhymesForWord('night');
  assert.ok(rhymes.perfect.includes('light'));
  assert.deepEqual(findRhymesForWord(''), { perfect: [], slant: [] });
});

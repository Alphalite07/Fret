export const NOTES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
export const NOTES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

export const CIRCLE_OF_FIFTHS_ORDER = [
  { major: 0, minor: 9, label: 'C', minorLabel: 'Am', accidentals: '0' },
  { major: 7, minor: 4, label: 'G', minorLabel: 'Em', accidentals: '1#' },
  { major: 2, minor: 11, label: 'D', minorLabel: 'Bm', accidentals: '2#' },
  { major: 9, minor: 6, label: 'A', minorLabel: 'F#m', accidentals: '3#' },
  { major: 4, minor: 1, label: 'E', minorLabel: 'C#m', accidentals: '4#' },
  { major: 11, minor: 8, label: 'B', minorLabel: 'G#m', accidentals: '5#' },
  { major: 6, minor: 3, label: 'F#/Gb', minorLabel: 'D#m/Ebm', accidentals: '6#/6b' },
  { major: 1, minor: 10, label: 'Db', minorLabel: 'Bbm', accidentals: '5b' },
  { major: 8, minor: 5, label: 'Ab', minorLabel: 'Fm', accidentals: '4b' },
  { major: 3, minor: 0, label: 'Eb', minorLabel: 'Cm', accidentals: '3b' },
  { major: 10, minor: 7, label: 'Bb', minorLabel: 'Gm', accidentals: '2b' },
  { major: 5, minor: 2, label: 'F', minorLabel: 'Dm', accidentals: '1b' },
] as const;

const FLAT_MAJOR_ROOTS = new Set([5, 10, 3, 8, 1]); // F, Bb, Eb, Ab, Db
const FLAT_MINOR_ROOTS = new Set([2, 7, 0, 5, 10]); // Dm, Gm, Cm, Fm, Bbm

export function shouldUseFlats(rootPc: number, isMinor = false): boolean {
  return isMinor ? FLAT_MINOR_ROOTS.has(mod12(rootPc)) : FLAT_MAJOR_ROOTS.has(mod12(rootPc));
}

export function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}

export function noteName(pc: number, preferFlats = false): string {
  const idx = mod12(pc);
  return preferFlats ? NOTES_FLAT[idx] : NOTES_SHARP[idx];
}

export function midiToNoteName(midi: number, preferFlats = false): string {
  const octave = Math.floor(midi / 12) - 1;
  return `${noteName(midi, preferFlats)}${octave}`;
}

export function midiToFreq(midi: number, a4 = 440): number {
  return a4 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freq: number, a4 = 440): number {
  return 69 + 12 * Math.log2(freq / a4);
}

export function parseNoteToPc(name: string): number | null {
  const clean = name.trim();
  const match = /^([A-Ga-g])([#b♯♭]?)/.exec(clean);
  if (!match) return null;
  const baseMap: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let pc = baseMap[match[1].toUpperCase()];
  if (match[2] === '#' || match[2] === '♯') pc += 1;
  if (match[2] === 'b' || match[2] === '♭') pc -= 1;
  return mod12(pc);
}

export const INTERVAL_NAMES = [
  '1',
  'b2',
  '2',
  'b3',
  '3',
  '4',
  'b5',
  '5',
  'b6',
  '6',
  'b7',
  '7',
] as const;

export const INTERVAL_FULL_NAMES = [
  'Root (Unison)',
  'Minor 2nd',
  'Major 2nd',
  'Minor 3rd',
  'Major 3rd',
  'Perfect 4th',
  'Tritone (b5 / #4)',
  'Perfect 5th',
  'Minor 6th',
  'Major 6th',
  'Minor 7th',
  'Major 7th',
] as const;

export interface TuningPreset {
  id: string;
  name: string;
  category: 'Standard & Drop' | 'Open & Folk' | 'Low / Extended' | 'Other Instruments';
  /** MIDI pitches from lowest string (index 0, e.g. low E2 = 40) to highest string (e.g. high E4 = 64) */
  stringsMidi: number[];
  description: string;
}

export const TUNING_PRESETS: TuningPreset[] = [
  {
    id: 'standard',
    name: 'Standard (E A D G B E)',
    category: 'Standard & Drop',
    stringsMidi: [40, 45, 50, 55, 59, 64],
    description: 'Classic 6-string guitar tuning',
  },
  {
    id: 'drop-d',
    name: 'Drop D (D A D G B E)',
    category: 'Standard & Drop',
    stringsMidi: [38, 45, 50, 55, 59, 64],
    description: 'Low E dropped a whole step for one-finger power chords',
  },
  {
    id: 'eb-standard',
    name: 'Eb Standard (Half-Step Down)',
    category: 'Standard & Drop',
    stringsMidi: [39, 44, 49, 54, 58, 63],
    description: 'Hendrix, Stevie Ray Vaughan, Guns N’ Roses tuning',
  },
  {
    id: 'd-standard',
    name: 'D Standard (Whole-Step Down)',
    category: 'Standard & Drop',
    stringsMidi: [38, 43, 48, 53, 57, 62],
    description: 'Warm, looser string tension for rock and metal',
  },
  {
    id: 'drop-c',
    name: 'Drop C (C G C F A D)',
    category: 'Standard & Drop',
    stringsMidi: [36, 43, 48, 53, 57, 62],
    description: 'Heavy modern rock and metal drop tuning',
  },
  {
    id: 'drop-b',
    name: 'Drop B (B F# B E G# C#)',
    category: 'Standard & Drop',
    stringsMidi: [35, 42, 47, 52, 56, 61],
    description: 'Deep baritone-range heavy tuning',
  },
  {
    id: 'dadgad',
    name: 'DADGAD (Celtic / Modal)',
    category: 'Open & Folk',
    stringsMidi: [38, 45, 50, 55, 57, 62],
    description: 'D-sus4 open voicing — Led Zeppelin Kashmir, fingerstyle',
  },
  {
    id: 'open-g',
    name: 'Open G (D G D G B D)',
    category: 'Open & Folk',
    stringsMidi: [38, 43, 50, 55, 59, 62],
    description: 'Keith Richards / slide blues open G chord',
  },
  {
    id: 'open-d',
    name: 'Open D (D A D F# A D)',
    category: 'Open & Folk',
    stringsMidi: [38, 45, 50, 54, 57, 62],
    description: 'Lush open D major chord — Joni Mitchell, Duane Allman',
  },
  {
    id: 'open-e',
    name: 'Open E (E B E G# B E)',
    category: 'Open & Folk',
    stringsMidi: [40, 47, 52, 56, 59, 64],
    description: 'Bright open E major tuning for slide and rock',
  },
  {
    id: 'open-c',
    name: 'Open C (C G C G C E)',
    category: 'Open & Folk',
    stringsMidi: [36, 43, 48, 55, 60, 64],
    description: 'Wide resonant C major tuning — Devin Townsend, folk',
  },
  {
    id: 'all-fourths',
    name: 'All Fourths (E A D G C F)',
    category: 'Low / Extended',
    stringsMidi: [40, 45, 50, 55, 60, 65],
    description: 'Symmetrical shapes across every string set (Tom Quayle / Jazz)',
  },
  {
    id: '7-standard',
    name: '7-String Standard (B E A D G B E)',
    category: 'Low / Extended',
    stringsMidi: [35, 40, 45, 50, 55, 59, 64],
    description: 'Extended range 7-string with low B1',
  },
  {
    id: '7-drop-a',
    name: '7-String Drop A (A E A D G B E)',
    category: 'Low / Extended',
    stringsMidi: [33, 40, 45, 50, 55, 59, 64],
    description: 'Extended range 7-string with low A1',
  },
  {
    id: '8-standard',
    name: '8-String Standard (F# B E A D G B E)',
    category: 'Low / Extended',
    stringsMidi: [30, 35, 40, 45, 50, 55, 59, 64],
    description: 'Djent / prog 8-string with low F#1',
  },
  {
    id: 'baritone',
    name: 'Baritone Guitar (B E A D F# B)',
    category: 'Low / Extended',
    stringsMidi: [35, 40, 45, 50, 54, 59],
    description: 'Fourth below standard guitar — deep cinematic twang',
  },
  {
    id: 'bass-4',
    name: '4-String Bass (E A D G)',
    category: 'Other Instruments',
    stringsMidi: [28, 33, 38, 43],
    description: 'Standard 4-string electric bass guitar',
  },
  {
    id: 'bass-5',
    name: '5-String Bass (B E A D G)',
    category: 'Other Instruments',
    stringsMidi: [23, 28, 33, 38, 43],
    description: '5-string bass with low B0',
  },
  {
    id: 'ukulele',
    name: 'Ukulele (G C E A)',
    category: 'Other Instruments',
    stringsMidi: [67, 60, 64, 69],
    description: 'Standard re-entrant soprano/concert/tenor ukulele',
  },
  {
    id: 'mandolin',
    name: 'Mandolin (G D A E)',
    category: 'Other Instruments',
    stringsMidi: [55, 62, 69, 76],
    description: 'Fifths-tuned mandolin / violin family',
  },
];

export interface ScaleDefinition {
  id: string;
  name: string;
  category: 'Pentatonic & Blues' | 'Major & Modes' | 'Minor & Melodic' | 'Exotic & Jazz';
  intervals: number[];
  characteristicIntervals: number[]; // Intervals that define the flavor (e.g. nat6 in Dorian, #4 in Lydian)
  isMinorFeel: boolean;
  description: string;
  vibe: string;
  chordsOver: string;
}

export const SCALES: ScaleDefinition[] = [
  {
    id: 'minor-pentatonic',
    name: 'Minor Pentatonic',
    category: 'Pentatonic & Blues',
    intervals: [0, 3, 5, 7, 10],
    characteristicIntervals: [3, 10],
    isMinorFeel: true,
    description: 'The backbone of rock, blues, and pop guitar soloing. Five zero-avoid notes that always sound musical.',
    vibe: 'Soulful, punchy, rock & blues',
    chordsOver: 'm, m7, 7 (blues), power chords',
  },
  {
    id: 'major-pentatonic',
    name: 'Major Pentatonic',
    category: 'Pentatonic & Blues',
    intervals: [0, 2, 4, 7, 9],
    characteristicIntervals: [4, 9],
    isMinorFeel: false,
    description: 'Bright, singing 5-note scale used in country, classic rock (Allman Brothers), and melodic pop.',
    vibe: 'Uplifting, open, vocal',
    chordsOver: 'Major, maj7, 6, sus2',
  },
  {
    id: 'blues',
    name: 'Minor Blues',
    category: 'Pentatonic & Blues',
    intervals: [0, 3, 5, 6, 7, 10],
    characteristicIntervals: [6],
    isMinorFeel: true,
    description: 'Minor pentatonic plus the chromatic b5 "blue note" for tension and gritty bends.',
    vibe: 'Gritty, expressive, blues-rock',
    chordsOver: '7, m7, 12-bar blues',
  },
  {
    id: 'major-blues',
    name: 'Major Blues',
    category: 'Pentatonic & Blues',
    intervals: [0, 2, 3, 4, 7, 9],
    characteristicIntervals: [3],
    isMinorFeel: false,
    description: 'Major pentatonic with a passing b3 chromatic slide into the major 3rd.',
    vibe: 'Swing, BB King / SRV sweet spot',
    chordsOver: 'Major, dominant 7',
  },
  {
    id: 'major',
    name: 'Major (Ionian)',
    category: 'Major & Modes',
    intervals: [0, 2, 4, 5, 7, 9, 11],
    characteristicIntervals: [4, 11],
    isMinorFeel: false,
    description: 'The foundation of Western harmony. Every mode and diatonic chord progression derives from this scale.',
    vibe: 'Bright, resolved, triumphant',
    chordsOver: 'maj7, add9, I - IV - V',
  },
  {
    id: 'natural-minor',
    name: 'Natural Minor (Aeolian)',
    category: 'Major & Modes',
    intervals: [0, 2, 3, 5, 7, 8, 10],
    characteristicIntervals: [8, 10],
    isMinorFeel: true,
    description: 'The most common minor scale in rock, ballads, and metal. Dark, emotional b6 and b7.',
    vibe: 'Melancholic, epic, dramatic',
    chordsOver: 'm, m7, bVI - bVII - i',
  },
  {
    id: 'dorian',
    name: 'Dorian',
    category: 'Major & Modes',
    intervals: [0, 2, 3, 5, 7, 9, 10],
    characteristicIntervals: [9],
    isMinorFeel: true,
    description: 'Minor scale with a raised natural 6th. Groovy, soulful, never sounds too tragic — Santana, Pink Floyd, funk.',
    vibe: 'Groovy, jazzy minor, hypnotic',
    chordsOver: 'm7, m6, i - IV7 vamp',
  },
  {
    id: 'mixolydian',
    name: 'Mixolydian',
    category: 'Major & Modes',
    intervals: [0, 2, 4, 5, 7, 9, 10],
    characteristicIntervals: [10],
    isMinorFeel: false,
    description: 'Major scale with a b7. The quintessential classic rock, jam-band, and dominant-7th soloing scale.',
    vibe: 'Driving, bluesy-major, anthemic',
    chordsOver: '7, 9, I - bVII - IV',
  },
  {
    id: 'lydian',
    name: 'Lydian',
    category: 'Major & Modes',
    intervals: [0, 2, 4, 6, 7, 9, 11],
    characteristicIntervals: [6],
    isMinorFeel: false,
    description: 'Major scale with a dreamy #4. Floating, cinematic sound popularized by Steve Vai and Joe Satriani.',
    vibe: 'Dreamy, sci-fi, floating',
    chordsOver: 'maj7#11, I - II',
  },
  {
    id: 'phrygian',
    name: 'Phrygian',
    category: 'Major & Modes',
    intervals: [0, 1, 3, 5, 7, 8, 10],
    characteristicIntervals: [1],
    isMinorFeel: true,
    description: 'Minor scale with a tense b2 half-step above the root. Signature sound of metal riffs and Spanish flamenco.',
    vibe: 'Aggressive, Spanish, dark',
    chordsOver: 'm, sus4b9, i - bII',
  },
  {
    id: 'locrian',
    name: 'Locrian',
    category: 'Major & Modes',
    intervals: [0, 1, 3, 5, 6, 8, 10],
    characteristicIntervals: [1, 6],
    isMinorFeel: true,
    description: 'Diminished-5th mode used over half-diminished (m7b5) chords in jazz and dissonant metal.',
    vibe: 'Unsettled, tense, dissonant',
    chordsOver: 'm7b5 (half-diminished)',
  },
  {
    id: 'harmonic-minor',
    name: 'Harmonic Minor',
    category: 'Minor & Melodic',
    intervals: [0, 2, 3, 5, 7, 8, 11],
    characteristicIntervals: [8, 11],
    isMinorFeel: true,
    description: 'Natural minor with a raised major 7th creating an exotic 3-semitone leap. Yngwie Malmsteen & classical.',
    vibe: 'Neoclassical, dramatic, exotic',
    chordsOver: 'm(maj7), V7 -> i',
  },
  {
    id: 'melodic-minor',
    name: 'Melodic Minor (Jazz Minor)',
    category: 'Minor & Melodic',
    intervals: [0, 2, 3, 5, 7, 9, 11],
    characteristicIntervals: [9, 11],
    isMinorFeel: true,
    description: 'Major scale with a b3. Sophisticated modern jazz minor tonic sound.',
    vibe: 'Smooth, sophisticated, modern',
    chordsOver: 'm(maj7), m6/9',
  },
  {
    id: 'phrygian-dominant',
    name: 'Phrygian Dominant',
    category: 'Exotic & Jazz',
    intervals: [0, 1, 4, 5, 7, 8, 10],
    characteristicIntervals: [1, 4],
    isMinorFeel: false,
    description: '5th mode of Harmonic Minor. Flamenco, Middle Eastern, and fiery shred runs over V7 chords.',
    vibe: 'Flamenco, Middle Eastern, fiery',
    chordsOver: '7b9, V7 resolving to minor',
  },
  {
    id: 'lydian-dominant',
    name: 'Lydian Dominant',
    category: 'Exotic & Jazz',
    intervals: [0, 2, 4, 6, 7, 9, 10],
    characteristicIntervals: [6, 10],
    isMinorFeel: false,
    description: '4th mode of Melodic Minor. Bright #4 + b7 sound for non-resolving dominant 7th and tritone-sub chords.',
    vibe: 'Fusion, slick jazz, Simpson-theme',
    chordsOver: '7#11, 13#11',
  },
  {
    id: 'altered',
    name: 'Altered (Super Locrian)',
    category: 'Exotic & Jazz',
    intervals: [0, 1, 3, 4, 6, 8, 10],
    characteristicIntervals: [1, 3, 6, 8],
    isMinorFeel: false,
    description: '7th mode of Melodic Minor. Contains b9, #9, b5, and #5 tensions for maximum jazz V7alt pull.',
    vibe: 'Outside jazz, intense tension',
    chordsOver: '7alt, 7#9b13',
  },
  {
    id: 'hirajoshi',
    name: 'Hirajoshi',
    category: 'Exotic & Jazz',
    intervals: [0, 2, 3, 7, 8],
    characteristicIntervals: [3, 8],
    isMinorFeel: true,
    description: 'Traditional 5-note Japanese koto scale — eerie, wide-interval metal and ambient phrasing.',
    vibe: 'Haunting, atmospheric, Eastern',
    chordsOver: 'm, sus2, power chords',
  },
  {
    id: 'whole-tone',
    name: 'Whole Tone',
    category: 'Exotic & Jazz',
    intervals: [0, 2, 4, 6, 8, 10],
    characteristicIntervals: [6, 8],
    isMinorFeel: false,
    description: 'Symmetrical scale of all whole steps. Dreamy, floating augmented tension.',
    vibe: 'Impressionistic, floating',
    chordsOver: '7#5, aug',
  },
];

export type CagedShapeName = 'C' | 'A' | 'G' | 'E' | 'D';
export const CAGED_ORDER: CagedShapeName[] = ['C', 'A', 'G', 'E', 'D'];

export interface CagedWindow {
  shape: CagedShapeName;
  /** Equivalent minor/pentatonic box number 1..5 */
  pentatonicBox: number;
  minFret: number;
  maxFret: number;
  /** Primary root fret anchor */
  anchorFret: number;
  /** Chord shape skeleton notes: { stringIdx, fretOffsetFromZero (actual fret), interval } */
  chordSkeleton: { stringIndex: number; fret: number; interval: number }[];
  color: string;
  tip: string;
}

const CAGED_COLORS: Record<CagedShapeName, string> = {
  C: '#f59e0b', // Amber
  A: '#10b981', // Emerald
  G: '#38bdf8', // Sky
  E: '#f43f5e', // Rose
  D: '#a855f7', // Violet
};

/**
 * Compute all playable CAGED windows for a given root pitch class across the neck (0..maxFrets),
 * adapting dynamically to the active tuning!
 * Note: For minor scales, guitarists commonly view CAGED either relative to the Relative Major
 * (e.g. A Minor -> C Major shapes) OR centered directly on the tonic (Minor CAGED).
 * We anchor around the scale's CAGED root (either tonic major/minor or relative major).
 */
export function getCagedWindows(
  rootPc: number,
  stringsMidi: number[],
  maxFrets = 22,
  isMinorScale = false
): CagedWindow[] {
  // For minor scales, relative major is +3 semitones (e.g. A minor -> C major CAGED map),
  // OR if user prefers tonic-centered boxes, E-shape at A (fret 5) IS Box 1 of A minor pentatonic!
  // Let's keep tonic-anchored CAGED so E-shape at fret 5 for A is Box 1 (Am/A),
  // while clearly labeling both the Major/Minor CAGED name AND Pentatonic Box!
  const numStrings = stringsMidi.length;
  // Find lowest two standard-equivalent strings (typically index 0 = low E, index 1 = A, index 2 = D)
  // On 7-string, the 6-string core starts at index 1 (E2), whereas 6-string starts at index 0 (E2).
  // Extended guitar tunings prepend one (7 string) or two (8 string) low strings
  // before the familiar E-A-D-G-B-E CAGED core.
  const offset = numStrings >= 8 ? 2 : numStrings === 7 ? 1 : 0;
  const s6Midi = stringsMidi[offset] ?? 40;
  const s5Midi = stringsMidi[offset + 1] ?? 45;
  const s4Midi = stringsMidi[offset + 2] ?? 50;

  const s6Root = mod12(rootPc - mod12(s6Midi)); // 0..11
  const s5Root = mod12(rootPc - mod12(s5Midi)); // 0..11
  const s4Root = mod12(rootPc - mod12(s4Midi)); // 0..11

  const rawDefs: {
    shape: CagedShapeName;
    pentatonicBox: number;
    baseAnchor: number;
    relMin: number;
    relMax: number;
    tip: string;
    skeletonOffsets: (anchor: number) => { stringOffset: number; fret: number; interval: number }[];
  }[] = [
    {
      shape: 'E',
      pentatonicBox: isMinorScale ? 1 : 5,
      baseAnchor: s6Root,
      relMin: isMinorScale ? -1 : -1,
      relMax: 3,
      tip: isMinorScale
        ? 'Root on 6th, 4th & 1st strings. Classic Box 1 soloing home base.'
        : 'Root on 6th, 4th & 1st strings. Built around the open E barre chord.',
      skeletonOffsets: (a) => [
        { stringOffset: 0, fret: a, interval: 0 },
        { stringOffset: 1, fret: a + 2, interval: 7 },
        { stringOffset: 2, fret: a + 2, interval: 0 },
        { stringOffset: 3, fret: isMinorScale ? a : a + 1, interval: isMinorScale ? 3 : 4 },
        { stringOffset: 4, fret: a, interval: 7 },
        { stringOffset: 5, fret: a, interval: 0 },
      ],
    },
    {
      shape: 'D',
      pentatonicBox: isMinorScale ? 2 : 1,
      baseAnchor: s4Root,
      relMin: 0,
      relMax: 4,
      tip: 'Root on 4th & 2nd strings. Great for upper-string lyrical bends.',
      skeletonOffsets: (a) => [
        { stringOffset: 2, fret: a, interval: 0 },
        { stringOffset: 3, fret: a + 2, interval: 7 },
        { stringOffset: 4, fret: a + 3, interval: 0 },
        { stringOffset: 5, fret: isMinorScale ? a + 1 : a + 2, interval: isMinorScale ? 3 : 4 },
      ],
    },
    {
      shape: 'C',
      pentatonicBox: isMinorScale ? 3 : 2,
      baseAnchor: s5Root,
      relMin: -3,
      relMax: 1,
      tip: 'Root on 5th & 2nd strings. Diagonal stretch connecting A and D shapes.',
      skeletonOffsets: (a) => [
        { stringOffset: 1, fret: a, interval: 0 },
        { stringOffset: 2, fret: isMinorScale ? a - 2 : a - 1, interval: isMinorScale ? 3 : 4 },
        { stringOffset: 3, fret: a - 3, interval: 7 },
        { stringOffset: 4, fret: a - 2, interval: 0 },
        { stringOffset: 5, fret: isMinorScale ? a - 3 : a - 3, interval: isMinorScale ? 3 : 4 },
      ],
    },
    {
      shape: 'A',
      pentatonicBox: isMinorScale ? 4 : 3,
      baseAnchor: s5Root,
      relMin: -1,
      relMax: 3,
      tip: 'Root on 5th & 3rd strings. Built around the classic A-shape barre.',
      skeletonOffsets: (a) => [
        { stringOffset: 1, fret: a, interval: 0 },
        { stringOffset: 2, fret: a + 2, interval: 7 },
        { stringOffset: 3, fret: a + 2, interval: 0 },
        { stringOffset: 4, fret: isMinorScale ? a + 1 : a + 2, interval: isMinorScale ? 3 : 4 },
        { stringOffset: 5, fret: a, interval: 7 },
      ],
    },
    {
      shape: 'G',
      pentatonicBox: isMinorScale ? 5 : 4,
      baseAnchor: s6Root,
      relMin: -3,
      relMax: 1,
      tip: 'Root on 6th, 3rd & 1st strings. Leads right back into the E shape!',
      skeletonOffsets: (a) => [
        { stringOffset: 0, fret: a, interval: 0 },
        { stringOffset: 1, fret: isMinorScale ? a - 2 : a - 1, interval: isMinorScale ? 3 : 4 },
        { stringOffset: 2, fret: a - 3, interval: 7 },
        { stringOffset: 3, fret: a - 3, interval: 0 },
        { stringOffset: 4, fret: isMinorScale ? a - 2 : a - 3, interval: isMinorScale ? 7 : 4 },
        { stringOffset: 5, fret: a, interval: 0 },
      ],
    },
  ];

  const windows: CagedWindow[] = [];

  for (const def of rawDefs) {
    // Check base octave and +12 octave (and +24 if within neck)
    for (const octaveShift of [0, 12, 24]) {
      const anchor = def.baseAnchor + octaveShift;
      const minFret = anchor + def.relMin;
      const maxFret = anchor + def.relMax;
      if (maxFret < 1 || minFret > maxFrets) continue;
      // Only include shifted/open if at least 3 frets are inside [0, maxFrets]
      const clampedMin = Math.max(0, minFret);
      const clampedMax = Math.min(maxFrets, maxFret);
      if (clampedMax - clampedMin < 2) continue;

      const chordSkeleton = def
        .skeletonOffsets(anchor)
        .map((item) => ({
          stringIndex: offset + item.stringOffset,
          fret: item.fret,
          interval: item.interval,
        }))
        .filter((item) => item.stringIndex >= 0 && item.stringIndex < numStrings && item.fret >= 0 && item.fret <= maxFrets);

      windows.push({
        shape: def.shape,
        pentatonicBox: def.pentatonicBox,
        minFret: clampedMin,
        maxFret: clampedMax,
        anchorFret: anchor,
        chordSkeleton,
        color: CAGED_COLORS[def.shape],
        tip: def.tip,
      });
    }
  }

  return windows.sort((a, b) => a.minFret - b.minFret || a.maxFret - b.maxFret);
}

/**
 * Generate 3-Notes-Per-String (3NPS) coordinates for a 7-note scale starting from
 * a given position index (0..6) on the lowest string.
 */
export function getThreeNpsNotes(
  rootPc: number,
  scaleIntervals: number[],
  stringsMidi: number[],
  startFretHint = 0,
  maxFrets = 22
): Set<string> {
  const result = new Set<string>();
  if (scaleIntervals.length < 5) return result;

  // Find scale pitch classes ordered
  const scalePcs = scaleIntervals.map((i) => mod12(rootPc + i));

  // Pick starting fret on string 0 closest to startFretHint that belongs to the scale
  let prevMinFret = startFretHint;
  for (let f = Math.max(0, startFretHint - 2); f <= Math.min(maxFrets, startFretHint + 11); f++) {
    if (scalePcs.includes(mod12(stringsMidi[0] + f))) {
      prevMinFret = f;
      break;
    }
  }

  for (let s = 0; s < stringsMidi.length; s++) {
    const openMidi = stringsMidi[s];
    // Find first note on this string >= prevMinFret - 1
    let firstFret = -1;
    for (let f = Math.max(0, prevMinFret - 1); f <= maxFrets; f++) {
      if (scalePcs.includes(mod12(openMidi + f))) {
        firstFret = f;
        break;
      }
    }
    if (firstFret === -1) continue;

    // Collect 3 notes on this string
    let count = 0;
    for (let f = firstFret; f <= Math.min(maxFrets, firstFret + 6); f++) {
      if (scalePcs.includes(mod12(openMidi + f))) {
        result.add(`${s}-${f}`);
        count++;
        if (count === 3) break;
      }
    }
    prevMinFret = firstFret;
  }

  return result;
}

export interface ChordQualityDef {
  suffix: string;
  label: string;
  intervals: number[];
  category: 'Triad' | '7th' | 'Extended / Sus';
}

export const CHORD_QUALITIES: ChordQualityDef[] = [
  { suffix: '', label: 'Major', intervals: [0, 4, 7], category: 'Triad' },
  { suffix: 'm', label: 'Minor', intervals: [0, 3, 7], category: 'Triad' },
  { suffix: 'dim', label: 'Diminished', intervals: [0, 3, 6], category: 'Triad' },
  { suffix: 'aug', label: 'Augmented', intervals: [0, 4, 8], category: 'Triad' },
  { suffix: '5', label: 'Power (5)', intervals: [0, 7], category: 'Triad' },
  { suffix: 'maj7', label: 'Major 7th', intervals: [0, 4, 7, 11], category: '7th' },
  { suffix: 'm7', label: 'Minor 7th', intervals: [0, 3, 7, 10], category: '7th' },
  { suffix: '7', label: 'Dominant 7th', intervals: [0, 4, 7, 10], category: '7th' },
  { suffix: 'm7b5', label: 'Half-Dim (m7b5)', intervals: [0, 3, 6, 10], category: '7th' },
  { suffix: 'dim7', label: 'Diminished 7th', intervals: [0, 3, 6, 9], category: '7th' },
  { suffix: 'm(maj7)', label: 'Minor Maj7', intervals: [0, 3, 7, 11], category: '7th' },
  { suffix: 'sus2', label: 'Sus2', intervals: [0, 2, 7], category: 'Extended / Sus' },
  { suffix: 'sus4', label: 'Sus4', intervals: [0, 5, 7], category: 'Extended / Sus' },
  { suffix: 'add9', label: 'Add9', intervals: [0, 4, 7, 14], category: 'Extended / Sus' },
  { suffix: '9', label: 'Dominant 9th', intervals: [0, 4, 7, 10, 14], category: 'Extended / Sus' },
  { suffix: 'm9', label: 'Minor 9th', intervals: [0, 3, 7, 10, 14], category: 'Extended / Sus' },
  { suffix: '6', label: 'Major 6th', intervals: [0, 4, 7, 9], category: 'Extended / Sus' },
  { suffix: 'm6', label: 'Minor 6th', intervals: [0, 3, 7, 9], category: 'Extended / Sus' },
];

export interface ParsedChord {
  symbol: string;
  rootPc: number;
  bassPc: number;
  intervals: number[]; // mod12 intervals from rootPc
  qualityLabel: string;
}

export function parseChordSymbol(symbol: string): ParsedChord | null {
  const clean = symbol.trim();
  if (!clean) return null;

  const [mainPart, slashPart] = clean.split('/');
  const rootMatch = /^([A-Ga-g])([#b♯♭]?)(.*)$/.exec(mainPart.trim());
  if (!rootMatch) return null;

  const rootPc = parseNoteToPc(rootMatch[1] + rootMatch[2]);
  if (rootPc === null) return null;

  const rest = rootMatch[3].trim();
  const bassPc = slashPart ? parseNoteToPc(slashPart) ?? rootPc : rootPc;

  // Match suffix longest-first or exact
  const sortedQualities = [...CHORD_QUALITIES].sort((a, b) => b.suffix.length - a.suffix.length);
  for (const q of sortedQualities) {
    if (rest === q.suffix || rest.toLowerCase() === q.suffix.toLowerCase()) {
      return {
        symbol: clean,
        rootPc,
        bassPc,
        intervals: Array.from(new Set(q.intervals.map(mod12))),
        qualityLabel: q.label,
      };
    }
  }

  // Fallback heuristics
  if (rest.startsWith('min') || rest.startsWith('-')) {
    const ints = rest.includes('7') ? [0, 3, 7, 10] : [0, 3, 7];
    return { symbol: clean, rootPc, bassPc, intervals: ints, qualityLabel: 'Minor' };
  }
  if (rest.includes('7')) {
    return { symbol: clean, rootPc, bassPc, intervals: [0, 4, 7, 10], qualityLabel: 'Dominant 7th' };
  }

  return { symbol: clean, rootPc, bassPc, intervals: [0, 4, 7], qualityLabel: 'Major' };
}

export interface DiatonicChord {
  degree: string;
  roman: string;
  symbol: string;
  rootPc: number;
  qualitySuffix: string;
  intervals: number[];
  modeName: string;
}

const ROMAN_MAJOR = ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'];
const ROMAN_MINOR = ['i', 'ii°', 'III', 'iv', 'v', 'VI', 'VII'];

export function getDiatonicChords(rootPc: number, scale: ScaleDefinition): DiatonicChord[] {
  if (scale.intervals.length < 7) {
    // Fall back to natural minor or major for pentatonics
    const base = scale.isMinorFeel
      ? SCALES.find((s) => s.id === 'natural-minor')!
      : SCALES.find((s) => s.id === 'major')!;
    return getDiatonicChords(rootPc, base);
  }

  const flats = shouldUseFlats(rootPc, scale.isMinorFeel);
  const scalePcs = scale.intervals.map((i) => mod12(rootPc + i));
  const modes = ['Ionian', 'Dorian', 'Phrygian', 'Lydian', 'Mixolydian', 'Aeolian', 'Locrian'];

  return scalePcs.map((chordRoot, idx) => {
    const third = scalePcs[(idx + 2) % scalePcs.length];
    const fifth = scalePcs[(idx + 4) % scalePcs.length];
    const seventh = scalePcs[(idx + 6) % scalePcs.length];

    const i3 = mod12(third - chordRoot);
    const i5 = mod12(fifth - chordRoot);
    const i7 = mod12(seventh - chordRoot);

    let qualitySuffix = '';
    let roman = scale.isMinorFeel ? ROMAN_MINOR[idx] ?? `${idx + 1}` : ROMAN_MAJOR[idx] ?? `${idx + 1}`;
    if (i3 === 3 && i5 === 7) qualitySuffix = 'm';
    else if (i3 === 3 && i5 === 6) qualitySuffix = 'dim';
    else if (i3 === 4 && i5 === 8) qualitySuffix = 'aug';

    // Update roman if harmonic/melodic minor changes chord quality
    if (qualitySuffix === 'm') roman = roman.toLowerCase().replace('°', '');
    else if (qualitySuffix === 'dim') roman = roman.toLowerCase().replace('°', '') + '°';
    else if (qualitySuffix === '') roman = roman.toUpperCase().replace('°', '');

    return {
      degree: `${idx + 1}`,
      roman,
      symbol: `${noteName(chordRoot, flats)}${qualitySuffix}`,
      rootPc: chordRoot,
      qualitySuffix,
      intervals: [0, i3, i5, i7],
      modeName: modes[idx % 7],
    };
  });
}

export interface ProgressionBar {
  id: string;
  chord: string;
  beats: number;
}

export interface ProgressionPreset {
  id: string;
  title: string;
  subtitle: string;
  genre: string;
  bpm: number;
  grooveId: string;
  suggestedRoot: number;
  suggestedScaleId: string;
  bars: { chord: string; beats: number }[];
  theoryNotes: string;
}

export const PROGRESSION_PRESETS: ProgressionPreset[] = [
  {
    id: 'black-pj',
    title: 'Pearl Jam — "Black" Feel',
    subtitle: 'E Major -> E Minor / Dorian Modal Interchange',
    genre: '90s Grunge / Rock',
    bpm: 78,
    grooveId: 'rock-ballad',
    suggestedRoot: 4, // E
    suggestedScaleId: 'minor-pentatonic',
    bars: [
      { chord: 'E', beats: 4 },
      { chord: 'A', beats: 4 },
      { chord: 'C', beats: 4 },
      { chord: 'D', beats: 4 },
      { chord: 'Em', beats: 4 },
      { chord: 'C', beats: 4 },
      { chord: 'D', beats: 4 },
      { chord: 'Em', beats: 4 },
    ],
    theoryNotes:
      'Classic Hooktheory gem! Starts on E Major (I - IV) then borrows bVI (C) and bVII (D) from E Natural Minor before resolving to Em. Target G# on the E chord and G natural on C/D/Em!',
  },
  {
    id: 'blues-a',
    title: '12-Bar Blues in A',
    subtitle: 'I7 - IV7 - V7 Texas Shuffle',
    genre: 'Blues',
    bpm: 96,
    grooveId: 'blues-shuffle',
    suggestedRoot: 9, // A
    suggestedScaleId: 'blues',
    bars: [
      { chord: 'A7', beats: 4 },
      { chord: 'A7', beats: 4 },
      { chord: 'A7', beats: 4 },
      { chord: 'A7', beats: 4 },
      { chord: 'D7', beats: 4 },
      { chord: 'D7', beats: 4 },
      { chord: 'A7', beats: 4 },
      { chord: 'A7', beats: 4 },
      { chord: 'E7', beats: 4 },
      { chord: 'D7', beats: 4 },
      { chord: 'A7', beats: 4 },
      { chord: 'E7', beats: 4 },
    ],
    theoryNotes:
      'Mix A Minor Pentatonic / Blues with A Major Pentatonic (specifically bending b3 C up toward 3 C# on the A7 bar, and hitting F# / C on D7)!',
  },
  {
    id: 'dorian-vamp',
    title: 'Dorian Soul Vamp (Am7 - D9)',
    subtitle: 'Santana / Pink Floyd "Breathe" Vibe',
    genre: 'Funk / Psychedelic',
    bpm: 92,
    grooveId: 'funk-pocket',
    suggestedRoot: 9, // A
    suggestedScaleId: 'dorian',
    bars: [
      { chord: 'Am7', beats: 4 },
      { chord: 'D9', beats: 4 },
      { chord: 'Am7', beats: 4 },
      { chord: 'D9', beats: 4 },
    ],
    theoryNotes:
      'The D9 chord brings an F# (major 6th of A), which instantly defines the A Dorian mode. Lean on that F# over the D9 bar!',
  },
  {
    id: 'pop-rock-g',
    title: 'Anthem Ballad (G - D - Em - C)',
    subtitle: 'I - V - vi - IV Progression',
    genre: 'Pop / Rock',
    bpm: 86,
    grooveId: 'pop-groove',
    suggestedRoot: 7, // G
    suggestedScaleId: 'major-pentatonic',
    bars: [
      { chord: 'G', beats: 4 },
      { chord: 'D', beats: 4 },
      { chord: 'Em7', beats: 4 },
      { chord: 'Cadd9', beats: 4 },
    ],
    theoryNotes:
      'Works effortlessly with G Major (E Natural Minor) or G Major Pentatonic. Try switching CAGED shapes on each chord change!',
  },
  {
    id: 'jazz-ii-v-i',
    title: 'Jazz ii - V - I - VI (Bb)',
    subtitle: 'Cm7 - F7 - Bbmaj7 - G7',
    genre: 'Jazz',
    bpm: 112,
    grooveId: 'jazz-swing',
    suggestedRoot: 10, // Bb
    suggestedScaleId: 'major',
    bars: [
      { chord: 'Cm7', beats: 4 },
      { chord: 'F7', beats: 4 },
      { chord: 'Bbmaj7', beats: 4 },
      { chord: 'G7', beats: 4 },
    ],
    theoryNotes:
      'Follow guide tones (3rds & 7ths): Eb->E? No, Eb->A on F7, then D->A on Bbmaj7, then B->F on G7 (outside the Bb key!).',
  },
  {
    id: 'phrygian-metal',
    title: 'Phrygian Riffage (Em - F - G - F)',
    subtitle: 'i - bII - bIII - bII Spanish/Metal Tension',
    genre: 'Metal / Flamenco',
    bpm: 124,
    grooveId: 'metal-drive',
    suggestedRoot: 4, // E
    suggestedScaleId: 'phrygian',
    bars: [
      { chord: 'Em', beats: 4 },
      { chord: 'F', beats: 4 },
      { chord: 'G', beats: 4 },
      { chord: 'F', beats: 4 },
    ],
    theoryNotes:
      'The F major chord introduces the flat-2nd (F natural) against E. Emphasize F resolving down a half-step to E!',
  },
  {
    id: 'lofi-chill',
    title: 'Lo-Fi Neo-Soul (Fmaj7 - E7 - Am7 - C7)',
    subtitle: 'IVmaj7 - V7/vi - vi7 - V7/IV',
    genre: 'Lo-Fi / Neo-Soul',
    bpm: 76,
    grooveId: 'lofi-chill',
    suggestedRoot: 9, // A
    suggestedScaleId: 'natural-minor',
    bars: [
      { chord: 'Fmaj7', beats: 4 },
      { chord: 'E7', beats: 4 },
      { chord: 'Am7', beats: 4 },
      { chord: 'Gm7', beats: 2 },
      { chord: 'C7', beats: 2 },
    ],
    theoryNotes:
      'Over Fmaj7 & Am7 play A Minor Pentatonic / C Major. When E7 hits, switch to A Harmonic Minor (G#!) for instant neoclassical/soul pull!',
  },
  {
    id: 'hendrix-hey-joe',
    title: 'Hendrix — "Hey Joe" Walk',
    subtitle: 'C - G - D - A - E (Circle of Fifths Climb)',
    genre: 'Classic Rock',
    bpm: 84,
    grooveId: 'rock-ballad',
    suggestedRoot: 4, // E
    suggestedScaleId: 'minor-pentatonic',
    bars: [
      { chord: 'C', beats: 2 },
      { chord: 'G', beats: 2 },
      { chord: 'D', beats: 2 },
      { chord: 'A', beats: 2 },
      { chord: 'E', beats: 4 },
      { chord: 'E', beats: 4 },
    ],
    theoryNotes:
      'Walks clockwise around the Circle of Fifths (C -> G -> D -> A -> E)! Play E Minor Pentatonic over the whole groove, or outline each CAGED major triad as it climbs.',
  },
  {
    id: 'mayer-slow-dancing',
    title: 'Modern Blues-Pop (C#m - A - E)',
    subtitle: 'vi - IV - I Soulful Expressive Soloing',
    genre: 'Blues / Pop',
    bpm: 72,
    grooveId: 'pop-groove',
    suggestedRoot: 1, // C#
    suggestedScaleId: 'minor-pentatonic',
    bars: [
      { chord: 'C#m7', beats: 4 },
      { chord: 'A', beats: 4 },
      { chord: 'E', beats: 4 },
      { chord: 'E', beats: 4 },
    ],
    theoryNotes:
      'Switch between C# Minor Pentatonic (emotional minor bends) and E Major / C# Natural Minor on the A and E bars for singing John Mayer phrasing.',
  },
];

export interface ScaleMatch {
  rootPc: number;
  rootName: string;
  scale: ScaleDefinition;
  score: number; // 0..100
  matchedNotes: number;
  totalChordNotes: number;
}

/**
 * improvis.io-style analyzer: ranks scales across all 12 roots for a given chord progression.
 */
export function analyzeProgressionForScales(chordSymbols: string[]): ScaleMatch[] {
  const parsed = chordSymbols.map(parseChordSymbol).filter((c): c is ParsedChord => c !== null);
  if (parsed.length === 0) return [];

  // Weight roots higher than 3rds/5ths/7ths
  const weightedPcs = new Map<number, number>();
  for (const ch of parsed) {
    for (const iv of ch.intervals) {
      const pc = mod12(ch.rootPc + iv);
      const weight = iv === 0 ? 3 : iv === 3 || iv === 4 ? 2 : 1;
      weightedPcs.set(pc, (weightedPcs.get(pc) ?? 0) + weight);
    }
  }

  let totalWeight = 0;
  for (const w of weightedPcs.values()) totalWeight += w;

  const matches: ScaleMatch[] = [];
  const candidateScales = SCALES.filter((s) =>
    ['minor-pentatonic', 'major-pentatonic', 'major', 'natural-minor', 'dorian', 'mixolydian', 'lydian', 'phrygian', 'harmonic-minor', 'blues'].includes(s.id)
  );

  for (let root = 0; root < 12; root++) {
    for (const scale of candidateScales) {
      const scaleSet = new Set(scale.intervals.map((i) => mod12(root + i)));
      let hitWeight = 0;
      let hitCount = 0;
      for (const [pc, w] of weightedPcs.entries()) {
        if (scaleSet.has(pc)) {
          hitWeight += w;
          hitCount++;
        }
      }
      // Bonus if the first chord's root matches the scale root
      const firstChordBonus = parsed[0].rootPc === root ? 8 : 0;
      const rawPct = totalWeight > 0 ? (hitWeight / totalWeight) * 92 : 0;
      const score = Math.min(100, Math.round(rawPct + firstChordBonus));
      const flats = shouldUseFlats(root, scale.isMinorFeel);
      matches.push({
        rootPc: root,
        rootName: noteName(root, flats),
        scale,
        score,
        matchedNotes: hitCount,
        totalChordNotes: weightedPcs.size,
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score).slice(0, 8);
}

/**
 * Generates common guitar chord voicings (open/barre/triad shapes) for a chord symbol
 * in Standard-like tunings or dynamically via CAGED/root search.
 */
export interface ChordVoicing {
  name: string;
  voicingType: 'Open / Standard' | 'Barre' | 'Drop-2' | 'Shell (1-3-7)' | 'Upper Triad';
  frets: (number | null)[]; // null = muted, 0 = open, >0 = fret
  fingers: (number | null)[]; // 1=Index, 2=Middle, 3=Ring, 4=Pinky, null=open/mute
  baseFret: number;
}

function assignLeftHandFingers(frets: (number | null)[]): (number | null)[] {
  const nonZero = frets.filter((f): f is number => f !== null && f > 0);
  if (nonZero.length === 0) return frets.map(() => null);
  const minF = Math.min(...nonZero);
  return frets.map((f) => {
    if (f === null || f === 0) return null;
    const offset = f - minF;
    return Math.min(4, offset + 1);
  });
}

export function findChordVoicings(chordSymbol: string, stringsMidi: number[]): ChordVoicing[] {
  const parsed = parseChordSymbol(chordSymbol);
  if (!parsed) return [];
  const targetPcs = new Set(parsed.intervals.map((i) => mod12(parsed.rootPc + i)));
  const voicings: ChordVoicing[] = [];

  // Scan playable 4-fret windows across the neck (0, 1..4, 2..5 ... 12..15)
  const seenKeys = new Set<string>();
  for (let start = 0; start <= 12; start++) {
    const maxF = start === 0 ? 4 : start + 3;
    const frets: (number | null)[] = new Array(stringsMidi.length).fill(null);

    let bassString = -1;
    for (let s = 0; s < Math.min(3, stringsMidi.length); s++) {
      const openPc = mod12(stringsMidi[s]);
      for (let f = start === 0 ? 0 : start; f <= maxF; f++) {
        if (mod12(openPc + f) === parsed.bassPc) {
          frets[s] = f;
          bassString = s;
          break;
        }
      }
      if (bassString !== -1) break;
    }

    if (bassString === -1) continue;

    const coveredPcs = new Set<number>([parsed.bassPc]);
    for (let s = bassString + 1; s < stringsMidi.length; s++) {
      const openPc = mod12(stringsMidi[s]);
      let bestFret: number | null = null;
      let bestScore = -1;

      const candidates = start === 0 ? [0, 1, 2, 3, 4] : Array.from({ length: 4 }, (_, i) => start + i);
      for (const f of candidates) {
        const pc = mod12(openPc + f);
        if (!targetPcs.has(pc)) continue;
        const uncoveredBonus = !coveredPcs.has(pc) ? 10 : 0;
        const distPenalty = Math.abs(f - (frets[s - 1] ?? start));
        const score = uncoveredBonus - distPenalty;
        if (score > bestScore) {
          bestScore = score;
          bestFret = f;
        }
      }
      if (bestFret !== null) {
        frets[s] = bestFret;
        coveredPcs.add(mod12(openPc + bestFret));
      }
    }

    const minCoverage = Math.min(targetPcs.size, 3);
    if (coveredPcs.size >= minCoverage) {
      const key = frets.map((f) => (f === null ? 'x' : f)).join('-');
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        const nonZero = frets.filter((f): f is number => f !== null && f > 0);
        const minNonZero = nonZero.length > 0 ? Math.min(...nonZero) : 0;
        const maxNonZero = nonZero.length > 0 ? Math.max(...nonZero) : 0;
        if (maxNonZero - minNonZero <= 4) {
          voicings.push({
            name: start === 0 ? 'Open Position' : `Fret ${minNonZero} Barre`,
            voicingType: start === 0 ? 'Open / Standard' : 'Barre',
            frets,
            fingers: assignLeftHandFingers(frets),
            baseFret: start === 0 ? 1 : minNonZero,
          });
        }
      }
    }
    if (voicings.length >= 3) break;
  }

  // Generate a Jazz Shell Voicing (1 - 3 - 7 on bass + middle strings) if >= 5 strings
  if (stringsMidi.length >= 5) {
    const thirdIv = parsed.intervals.find((iv) => iv === 3 || iv === 4) ?? 4;
    const seventhIv = parsed.intervals.find((iv) => iv === 9 || iv === 10 || iv === 11) ?? 7;
    const shellPcs = [mod12(parsed.rootPc), mod12(parsed.rootPc + thirdIv), mod12(parsed.rootPc + seventhIv)];
    for (const rootStr of [0, 1]) {
      const rootFret = mod12(parsed.rootPc - mod12(stringsMidi[rootStr]));
      if (rootFret < 1 || rootFret > 11) continue;
      const frets: (number | null)[] = new Array(stringsMidi.length).fill(null);
      frets[rootStr] = rootFret;
      const nextStr1 = rootStr + 1;
      const nextStr2 = rootStr + 2;
      const f1 = Array.from({ length: 5 }, (_, d) => Math.max(0, rootFret - 2 + d)).find((f) =>
        shellPcs.slice(1).includes(mod12(stringsMidi[nextStr1] + f))
      );
      const f2 = Array.from({ length: 5 }, (_, d) => Math.max(0, rootFret - 2 + d)).find((f) =>
        shellPcs.slice(1).includes(mod12(stringsMidi[nextStr2] + f)) &&
        mod12(stringsMidi[nextStr2] + f) !== (f1 !== undefined ? mod12(stringsMidi[nextStr1] + f1) : -1)
      );
      if (f1 !== undefined && f2 !== undefined) {
        frets[nextStr1] = f1;
        frets[nextStr2] = f2;
        const nonZero = frets.filter((f): f is number => f !== null && f > 0);
        const minNZ = nonZero.length > 0 ? Math.min(...nonZero) : 1;
        voicings.push({
          name: `Shell (1-3-7/5) @ f${minNZ}`,
          voicingType: 'Shell (1-3-7)',
          frets,
          fingers: assignLeftHandFingers(frets),
          baseFret: minNZ,
        });
        break;
      }
    }
  }

  // Generate an Upper Drop-2 / Triad Voicing on top 4 strings
  if (stringsMidi.length >= 4) {
    const topStart = stringsMidi.length - 4;
    for (let start = 3; start <= 10; start += 2) {
      const frets: (number | null)[] = new Array(stringsMidi.length).fill(null);
      const covered = new Set<number>();
      for (let s = topStart; s < stringsMidi.length; s++) {
        const hit = [start, start + 1, start + 2, start + 3].find((f) => {
          const pc = mod12(stringsMidi[s] + f);
          return targetPcs.has(pc) && !covered.has(pc);
        }) ?? [start, start + 1, start + 2, start + 3].find((f) => targetPcs.has(mod12(stringsMidi[s] + f)));
        if (hit !== undefined) {
          frets[s] = hit;
          covered.add(mod12(stringsMidi[s] + hit));
        }
      }
      if (covered.size >= Math.min(3, targetPcs.size)) {
        const nonZero = frets.filter((f): f is number => f !== null && f > 0);
        const minNZ = nonZero.length > 0 ? Math.min(...nonZero) : 1;
        voicings.push({
          name: `Drop-2 / Upper @ f${minNZ}`,
          voicingType: parsed.intervals.length >= 4 ? 'Drop-2' : 'Upper Triad',
          frets,
          fingers: assignLeftHandFingers(frets),
          baseFret: minNZ,
        });
        break;
      }
    }
  }

  return voicings.slice(0, 6);
}

/**
 * Compute Hooktheory-style Roman numeral for any chord relative to a tonal center.
 */
export function getRomanForChord(chordSymbol: string, keyRootPc: number, isMinorKey = false): string {
  const parsed = parseChordSymbol(chordSymbol);
  if (!parsed) return '?';
  const semi = mod12(parsed.rootPc - keyRootPc);
  const degreeNames = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];
  let base = degreeNames[semi] ?? 'I';
  if (isMinorKey && (semi === 3 || semi === 8 || semi === 10)) {
    // Common minor diatonic III, VI, VII without redundant flat if minor context
    const minorMap: Record<number, string> = { 3: 'III', 8: 'VI', 10: 'VII' };
    base = minorMap[semi] ?? base;
  }
  const isMinorChord = parsed.intervals.includes(3) && !parsed.intervals.includes(4);
  const isDim = parsed.intervals.includes(3) && parsed.intervals.includes(6);
  let formatted = isMinorChord || isDim ? base.toLowerCase() : base;
  if (isDim) formatted += '°';
  else if (parsed.intervals.includes(10)) formatted += '7';
  else if (parsed.intervals.includes(11)) formatted += 'maj7';
  return formatted;
}

export type LickStyle =
  | 'pentatonic-run'
  | 'caged-slide'
  | 'arpeggio-sweep'
  | 'blues-phrase'
  | 'harmonic-shred'
  | 'legato-3nps'
  | 'string-skipping'
  | 'double-stops'
  | 'jazz-enclosure'
  | 'country-chicken'
  | 'tapping-arpeggio'
  | 'octaves-wes';

export const LICK_STYLE_META: { id: LickStyle; label: string; badge: string; tip: string }[] = [
  { id: 'pentatonic-run', label: 'Pentatonic Box Run', badge: 'Rock/Blues', tip: 'Fluid ascending box phrasing across adjacent strings.' },
  { id: 'caged-slide', label: 'CAGED Position Slide', badge: 'Bridge', tip: 'Connects lower box tones via a diagonal slide into the next shape.' },
  { id: 'arpeggio-sweep', label: 'Sweep Arpeggio', badge: '1-3-5-7', tip: 'Chord-tone sweep outlining the active harmony across strings.' },
  { id: 'blues-phrase', label: 'Blues Bend & Resolve', badge: 'Expressive', tip: 'Targets b3/b5 tension notes with a bend resolving to the root.' },
  { id: 'harmonic-shred', label: 'Pedal-Tone Shred', badge: 'Neoclassical', tip: 'Alternates a high pedal note against descending scale tones.' },
  { id: 'legato-3nps', label: 'Legato 3NPS Sequence', badge: 'Hammer/Pull', tip: 'Three-notes-per-string hammer-on and pull-off flow.' },
  { id: 'string-skipping', label: 'String-Skipping Arpeggio', badge: 'Modern/Fusion', tip: 'Wide-interval leaps skipping middle strings (Paul Gilbert style).' },
  { id: 'double-stops', label: 'Hendrix Double-Stops', badge: 'R&B/Soul', tip: 'Harmonized 3rds & 4ths played two strings at a time.' },
  { id: 'jazz-enclosure', label: 'Bebop Enclosure', badge: 'Jazz', tip: 'Surrounds active chord tones from a half-step above and below.' },
  { id: 'country-chicken', label: 'Hybrid Chicken-Pickin', badge: 'Country', tip: 'Snappy 6th intervals and b3-to-3 chromatic twang.' },
  { id: 'tapping-arpeggio', label: 'Two-Hand Tapping', badge: '80s/Prog', tip: 'Right-hand tap on the 5th/octave pulling off to left-hand triad.' },
  { id: 'octaves-wes', label: 'Wes Jazz Octaves', badge: 'Octaves', tip: 'Melodic octave dyads voiced across string pairs.' },
];

export interface LickHit {
  stringIndex: number;
  fret: number;
  midi: number;
  noteName: string;
  interval: string;
}

export interface LickStep {
  hits: LickHit[];
  technique?: 'slide' | 'bend' | 'hammer' | 'pull' | 'tap' | 'target' | 'ds' | 'oct';
}

/**
 * Generate playable 8-step guitar licks in 12 authentic styles inside [minFret..maxFret]
 */
export function generateLickInWindow(
  rootPc: number,
  scale: ScaleDefinition,
  stringsMidi: number[],
  minFret: number,
  maxFret: number,
  style: LickStyle,
  activeChord: ParsedChord | null,
  variantSeed = 0
): LickStep[] {
  const flats = shouldUseFlats(rootPc, scale.isMinorFeel);
  const scalePcs = new Set(scale.intervals.map((i) => mod12(rootPc + i)));
  const chordPcs = activeChord
    ? new Set(activeChord.intervals.map((i) => mod12(activeChord.rootPc + i)))
    : new Set([mod12(rootPc), mod12(rootPc + 3), mod12(rootPc + 4), mod12(rootPc + 7)]);

  const pool: { stringIndex: number; fret: number; midi: number; pc: number }[] = [];
  const lo = Math.max(0, minFret);
  const hi = Math.min(22, Math.max(lo + 3, maxFret));

  for (let s = 0; s < stringsMidi.length; s++) {
    for (let f = lo; f <= hi; f++) {
      const midi = stringsMidi[s] + f;
      const pc = mod12(midi);
      if (style === 'arpeggio-sweep' || style === 'tapping-arpeggio') {
        if (chordPcs.has(pc)) pool.push({ stringIndex: s, fret: f, midi, pc });
      } else if (scalePcs.has(pc)) {
        pool.push({ stringIndex: s, fret: f, midi, pc });
      }
    }
  }

  if (pool.length === 0) return [];
  pool.sort((a, b) => a.midi - b.midi || a.stringIndex - b.stringIndex);

  const toHit = (item: { stringIndex: number; fret: number; midi: number; pc: number }): LickHit => ({
    stringIndex: item.stringIndex,
    fret: item.fret,
    midi: item.midi,
    noteName: noteName(item.pc, flats),
    interval: INTERVAL_NAMES[mod12(item.pc - rootPc)],
  });

  const shift = variantSeed % Math.max(1, Math.floor(pool.length / 3));

  if (style === 'double-stops') {
    const steps: LickStep[] = [];
    for (let i = 0; i < Math.min(6, pool.length - 1); i++) {
      const base = pool[(i + shift) % (pool.length - 1)];
      const partner = pool.find(
        (p) => p.stringIndex === base.stringIndex + 1 && Math.abs(p.fret - base.fret) <= 2
      );
      if (partner) {
        steps.push({ hits: [toHit(base), toHit(partner)], technique: 'ds' });
      } else {
        steps.push({ hits: [toHit(base)] });
      }
    }
    return steps.slice(0, 8);
  }

  if (style === 'octaves-wes') {
    const steps: LickStep[] = [];
    const midPool = pool.filter((p) => p.stringIndex <= stringsMidi.length - 3);
    const src = midPool.length >= 4 ? midPool : pool;
    for (let i = 0; i < Math.min(8, src.length); i++) {
      const low = src[(i + shift) % src.length];
      const targetStr = low.stringIndex + 2;
      const fretOffset = targetStr >= stringsMidi.length - 2 ? 3 : 2;
      const octFret = low.fret + fretOffset;
      if (targetStr < stringsMidi.length && octFret <= 22) {
        const highMidi = stringsMidi[targetStr] + octFret;
        steps.push({
          hits: [
            toHit(low),
            {
              stringIndex: targetStr,
              fret: octFret,
              midi: highMidi,
              noteName: noteName(mod12(highMidi), flats),
              interval: INTERVAL_NAMES[mod12(highMidi - rootPc)],
            },
          ],
          technique: 'oct',
        });
      }
    }
    return steps;
  }

  if (style === 'harmonic-shred') {
    const topNotes = pool.filter((p) => p.stringIndex >= stringsMidi.length - 2);
    const src = topNotes.length >= 4 ? topNotes : pool;
    const pedal = src[src.length - 1];
    const desc = [...src].reverse().slice(1, 5);
    const steps: LickStep[] = [];
    desc.forEach((n) => {
      steps.push({ hits: [toHit(pedal)], technique: 'pull' });
      steps.push({ hits: [toHit(n)] });
    });
    return steps.slice(0, 8);
  }

  if (style === 'string-skipping') {
    const evenStrings = pool.filter((p) => p.stringIndex % 2 === 0);
    const oddStrings = pool.filter((p) => p.stringIndex % 2 === 1);
    const mixed: typeof pool = [];
    for (let i = 0; i < 4; i++) {
      if (evenStrings[i]) mixed.push(evenStrings[i]);
      if (oddStrings[oddStrings.length - 1 - i]) mixed.push(oddStrings[oddStrings.length - 1 - i]);
    }
    const chosen = mixed.length >= 4 ? mixed : pool.slice(0, 8);
    return chosen.map((n, idx) => ({ hits: [toHit(n)], technique: idx % 2 === 1 ? 'hammer' : undefined }));
  }

  if (style === 'jazz-enclosure') {
    const target =
      pool.find((n) => n.pc === mod12((activeChord?.rootPc ?? rootPc) + 4)) ??
      pool.find((n) => n.pc === mod12((activeChord?.rootPc ?? rootPc) + 3)) ??
      pool[Math.floor(pool.length / 2)];
    const approachAbove = {
      stringIndex: target.stringIndex,
      fret: Math.min(22, target.fret + 1),
      midi: target.midi + 1,
      pc: mod12(target.pc + 1),
    };
    const approachBelow = {
      stringIndex: target.stringIndex,
      fret: Math.max(0, target.fret - 1),
      midi: target.midi - 1,
      pc: mod12(target.pc - 1),
    };
    const leadIn = pool[Math.max(0, pool.indexOf(target) - 2)] ?? pool[0];
    const resolve = pool[Math.min(pool.length - 1, pool.indexOf(target) + 1)] ?? target;
    return [
      { hits: [toHit(leadIn)] },
      { hits: [toHit(approachAbove)], technique: 'slide' },
      { hits: [toHit(approachBelow)], technique: 'hammer' },
      { hits: [toHit(target)], technique: 'target' },
      { hits: [toHit(resolve)] },
      { hits: [toHit(target)], technique: 'target' },
    ];
  }

  if (style === 'tapping-arpeggio') {
    const upperStrings = pool.filter((p) => p.stringIndex >= Math.max(1, stringsMidi.length - 3));
    const src = upperStrings.length >= 2 ? upperStrings : pool;
    const steps: LickStep[] = [];
    for (let s = Math.max(0, stringsMidi.length - 3); s < stringsMidi.length; s++) {
      const onStr = src.filter((p) => p.stringIndex === s);
      if (onStr.length >= 2) {
        const low = onStr[0];
        const mid = onStr[1];
        const tapFret = Math.min(22, mid.fret + 5);
        const tapMidi = stringsMidi[s] + tapFret;
        steps.push({
          hits: [
            {
              stringIndex: s,
              fret: tapFret,
              midi: tapMidi,
              noteName: noteName(mod12(tapMidi), flats),
              interval: INTERVAL_NAMES[mod12(tapMidi - rootPc)],
            },
          ],
          technique: 'tap',
        });
        steps.push({ hits: [toHit(low)], technique: 'pull' });
        steps.push({ hits: [toHit(mid)], technique: 'hammer' });
      }
    }
    return steps.slice(0, 8);
  }

  if (style === 'legato-3nps') {
    const slice = pool.slice(shift, shift + 8);
    return slice.map((n, idx) => ({
      hits: [toHit(n)],
      technique: idx % 3 === 1 ? 'hammer' : idx % 3 === 2 ? 'pull' : undefined,
    }));
  }

  if (style === 'country-chicken') {
    const mid = pool.slice(Math.floor(pool.length * 0.3), Math.floor(pool.length * 0.3) + 6);
    const src = mid.length >= 4 ? mid : pool.slice(0, 6);
    return [...src, ...src.slice(0, 2)].slice(0, 8).map((n, idx) => ({
      hits: [toHit(n)],
      technique: idx === 2 ? 'bend' : idx === 5 ? 'target' : undefined,
    }));
  }

  // Default 4 core styles: pentatonic-run, arpeggio-sweep, caged-slide, blues-phrase
  let selected: typeof pool = [];
  if (style === 'pentatonic-run') {
    const midStart = Math.max(0, Math.floor(pool.length / 4) + shift) % Math.max(1, pool.length - 4);
    const slice = pool.slice(midStart, midStart + 8);
    selected = slice.length >= 4 ? slice : pool.slice(0, 8);
  } else if (style === 'arpeggio-sweep') {
    const byString = new Map<number, (typeof pool)[0]>();
    for (const item of pool) {
      if (!byString.has(item.stringIndex)) byString.set(item.stringIndex, item);
    }
    const asc = Array.from(byString.values()).sort((a, b) => a.stringIndex - b.stringIndex);
    selected = [...asc, ...asc.slice(0, -1).reverse()].slice(0, 8);
  } else if (style === 'caged-slide') {
    const base = pool.slice(Math.floor(pool.length * 0.2), Math.floor(pool.length * 0.2) + 5);
    const tail = pool.slice(-3);
    selected = [...base, ...tail].slice(0, 8);
  } else {
    const upper = pool.filter((p) => p.stringIndex >= Math.max(1, stringsMidi.length - 4));
    const src = upper.length >= 5 ? upper : pool;
    const rev = [...src].reverse().slice(0, 6);
    const rootTarget = src.find((n) => n.pc === mod12(rootPc)) ?? src[0];
    selected = [...rev, rootTarget].slice(0, 8);
  }

  return selected.map((item, idx) => {
    const isTarget = chordPcs.has(item.pc) && (idx === selected.length - 1 || idx === 0);
    let technique: LickStep['technique'] = isTarget ? 'target' : undefined;
    if (style === 'caged-slide' && idx === 4) technique = 'slide';
    if (style === 'blues-phrase' && idx === 1) technique = 'bend';
    return { hits: [toHit(item)], technique };
  });
}

export type CagedAutoMode =
  | 'off'
  | 'chord-nearest'
  | 'chord-shape-lock'
  | 'chord-climb'
  | 'chord-bridge'
  | 'scale-cycle';

export interface ResolvedCagedDisplay {
  activeWindow: CagedWindow | undefined;
  nextWindow: CagedWindow | undefined;
  cagedRootPc: number;
  cagedIsMinor: boolean;
  reason: string;
}

/**
 * Resolves which CAGED window (and optional next bridge window) should be active
 * for the current chord bar & selected auto-switch strategy.
 */
export function resolveCagedForState(params: {
  mode: CagedAutoMode;
  scaleRootPc: number;
  scaleIsMinor: boolean;
  relativeCaged: boolean;
  stringsMidi: number[];
  maxFrets: number;
  manualIndex: number;
  preferredShape: CagedShapeName;
  activeChord: ParsedChord | null;
  nextChord: ParsedChord | null;
  lastAnchorFret: number;
  barIndex: number;
}): ResolvedCagedDisplay {
  const {
    mode,
    scaleRootPc,
    scaleIsMinor,
    relativeCaged,
    stringsMidi,
    maxFrets,
    manualIndex,
    preferredShape,
    activeChord,
    nextChord,
    lastAnchorFret,
    barIndex,
  } = params;

  // Base scale CAGED windows
  const baseRoot = relativeCaged && scaleIsMinor ? mod12(scaleRootPc + 3) : scaleRootPc;
  const baseMinor = relativeCaged ? false : scaleIsMinor;
  const baseWindows = getCagedWindows(baseRoot, stringsMidi, maxFrets, baseMinor);

  if (mode === 'off' || mode === 'scale-cycle' || !activeChord) {
    const idx = ((manualIndex % Math.max(1, baseWindows.length)) + baseWindows.length) % Math.max(1, baseWindows.length);
    const activeWindow = baseWindows[idx];
    const nextWindow = baseWindows.length > 1 ? baseWindows[(idx + 1) % baseWindows.length] : undefined;
    return {
      activeWindow,
      nextWindow,
      cagedRootPc: baseRoot,
      cagedIsMinor: baseMinor,
      reason: mode === 'scale-cycle' ? 'Auto-cycling scale shapes per bar' : 'Scale-centered CAGED',
    };
  }

  // Chord-aware CAGED modes!
  const chordIsMinor = activeChord.intervals.includes(3) && !activeChord.intervals.includes(4);
  const chordWindows = getCagedWindows(activeChord.rootPc, stringsMidi, maxFrets, chordIsMinor);

  const pickNearest = (wins: CagedWindow[], targetFret: number): CagedWindow | undefined => {
    if (wins.length === 0) return undefined;
    return [...wins].sort(
      (a, b) =>
        Math.abs((a.minFret + a.maxFret) / 2 - targetFret) -
        Math.abs((b.minFret + b.maxFret) / 2 - targetFret)
    )[0];
  };

  let chosen: CagedWindow | undefined;
  let reason = '';

  if (mode === 'chord-nearest') {
    chosen = pickNearest(chordWindows, lastAnchorFret);
    reason = `Voice-led to nearest ${activeChord.symbol} shape (minimal hand shift)`;
  } else if (mode === 'chord-shape-lock') {
    const sameFamily = chordWindows.filter((w) => w.shape === preferredShape);
    chosen = pickNearest(sameFamily.length > 0 ? sameFamily : chordWindows, lastAnchorFret);
    reason = `Tracking ${activeChord.symbol} using ${preferredShape}-Shape family`;
  } else if (mode === 'chord-climb') {
    const idx = barIndex % Math.max(1, chordWindows.length);
    chosen = chordWindows[idx];
    reason = `Climbing neck on ${activeChord.symbol} (${chosen?.shape ?? ''}-Shape)`;
  } else {
    // chord-bridge
    chosen = pickNearest(chordWindows, lastAnchorFret);
    reason = `Bridging ${activeChord.symbol} → ${nextChord?.symbol ?? activeChord.symbol}`;
  }

  let nextWin: CagedWindow | undefined;
  if (nextChord) {
    const nextIsMinor = nextChord.intervals.includes(3) && !nextChord.intervals.includes(4);
    const nextWins = getCagedWindows(nextChord.rootPc, stringsMidi, maxFrets, nextIsMinor);
    nextWin = pickNearest(nextWins, chosen ? (chosen.minFret + chosen.maxFret) / 2 : lastAnchorFret);
  }

  return {
    activeWindow: chosen ?? baseWindows[0],
    nextWindow: nextWin,
    cagedRootPc: activeChord.rootPc,
    cagedIsMinor: chordIsMinor,
    reason,
  };
}

export const MODE_BRIGHTNESS_SPECTRUM = [
  { id: 'lydian', name: 'Lydian', brightness: 7, charInterval: '#4', mood: 'Dreamy, cosmic, uplifting' },
  { id: 'major', name: 'Ionian (Major)', brightness: 6, charInterval: '4 / 7', mood: 'Pure, bright, resolved' },
  { id: 'mixolydian', name: 'Mixolydian', brightness: 5, charInterval: 'b7', mood: 'Bluesy major, driving rock' },
  { id: 'dorian', name: 'Dorian', brightness: 4, charInterval: 'nat6', mood: 'Groovy, soulful minor' },
  { id: 'natural-minor', name: 'Aeolian (Minor)', brightness: 3, charInterval: 'b6', mood: 'Emotional, cinematic' },
  { id: 'phrygian', name: 'Phrygian', brightness: 2, charInterval: 'b2', mood: 'Spanish, dark, metal' },
  { id: 'locrian', name: 'Locrian', brightness: 1, charInterval: 'b2 / b5', mood: 'Dissonant, unstable' },
] as const;

export interface ReverseScaleMatch {
  rootPc: number;
  rootName: string;
  scale: ScaleDefinition;
  matchedCount: number;
  totalInput: number;
  exactFit: boolean;
  fitPct: number;
}

/**
 * Reverse Scale Finder: given any clicked notes on the neck, find what scales/keys contain them.
 */
export function findScalesFromNotes(inputPcs: number[]): ReverseScaleMatch[] {
  const unique = Array.from(new Set(inputPcs.map(mod12)));
  if (unique.length === 0) return [];

  const results: ReverseScaleMatch[] = [];
  for (let root = 0; root < 12; root++) {
    for (const scale of SCALES) {
      const scaleSet = new Set(scale.intervals.map((i) => mod12(root + i)));
      let hits = 0;
      for (const pc of unique) {
        if (scaleSet.has(pc)) hits++;
      }
      if (hits === 0) continue;
      const exactFit = hits === unique.length;
      const fitPct = Math.round((hits / unique.length) * 100);
      const flats = shouldUseFlats(root, scale.isMinorFeel);
      results.push({
        rootPc: root,
        rootName: noteName(root, flats),
        scale,
        matchedCount: hits,
        totalInput: unique.length,
        exactFit,
        fitPct,
      });
    }
  }

  return results
    .sort((a, b) => {
      if (a.exactFit !== b.exactFit) return a.exactFit ? -1 : 1;
      if (b.fitPct !== a.fitPct) return b.fitPct - a.fitPct;
      // Prefer tighter scales (fewer extra notes) and root present in input
      const aHasRoot = unique.includes(a.rootPc) ? 1 : 0;
      const bHasRoot = unique.includes(b.rootPc) ? 1 : 0;
      if (bHasRoot !== aHasRoot) return bHasRoot - aHasRoot;
      return a.scale.intervals.length - b.scale.intervals.length;
    })
    .slice(0, 14);
}

export interface ReverseChordMatch {
  symbol: string;
  label: string;
  rootPc: number;
  score: number;
}

/**
 * Reverse Chord Finder: given clicked frets or notes, identify matching chord names.
 */
export function findChordsFromNotes(inputPcs: number[], bassPc?: number): ReverseChordMatch[] {
  const unique = Array.from(new Set(inputPcs.map(mod12)));
  if (unique.length < 2) return [];

  const matches: ReverseChordMatch[] = [];
  for (const candidateRoot of unique) {
    for (const q of CHORD_QUALITIES) {
      const chordPcs = new Set(q.intervals.map((i) => mod12(candidateRoot + i)));
      const allInputInChord = unique.every((pc) => chordPcs.has(pc));
      const allChordInInput = Array.from(chordPcs).every((pc) => unique.includes(pc));
      if (!allInputInChord) continue;

      let score = allChordInInput ? 100 : 75;
      if (bassPc !== undefined && mod12(bassPc) === candidateRoot) score += 20;
      const flats = shouldUseFlats(candidateRoot, q.suffix.startsWith('m'));
      const rootStr = noteName(candidateRoot, flats);
      const slash =
        bassPc !== undefined && mod12(bassPc) !== candidateRoot
          ? `/${noteName(bassPc, flats)}`
          : '';
      matches.push({
        symbol: `${rootStr}${q.suffix}${slash}`,
        label: q.label,
        rootPc: candidateRoot,
        score,
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score).slice(0, 8);
}

/* ============================================================================
 * SONG MAKER ENGINE: Sections, Blueprints, Transposition & Smart Harmony
 * ========================================================================== */

export type SongSectionType =
  | 'Intro'
  | 'Verse'
  | 'Pre-Chorus'
  | 'Chorus'
  | 'Bridge'
  | 'Guitar Solo'
  | 'Outro';

export interface StrumPatternDef {
  id: string;
  name: string;
  /** 8 eighth-note or 16th slots: D = down, U = up, x = mute chuck, - = rest */
  hits: string[];
  feel: string;
}

export const STRUM_PATTERNS: StrumPatternDef[] = [
  { id: 'pop-rock', name: 'Universal Rock / Folk', hits: ['D', '-', 'D', 'U', '-', 'U', 'D', 'U'], feel: '8th Pop/Rock' },
  { id: 'driving-8', name: 'Driving 8ths', hits: ['D', 'D', 'D', 'D', 'D', 'D', 'D', 'D'], feel: 'Punk / Alt' },
  { id: 'ballad-arp', name: 'Ballad Arpeggio (P-I-M-A)', hits: ['P', 'I', 'M', 'A', 'M', 'I', 'P', 'M'], feel: 'Fingerpick' },
  { id: 'funk-chuck', name: 'Funk Pocket Chuck', hits: ['D', 'x', 'U', 'x', 'D', 'U', 'x', 'U'], feel: 'Funk / Groove' },
  { id: 'reggae-skank', name: 'Off-Beat Skank', hits: ['-', 'D', '-', 'D', '-', 'D', '-', 'D'], feel: 'Reggae / Ska' },
  { id: 'country-boom', name: 'Boom-Chick Country', hits: ['B', '-', 'D', 'U', 'B', '-', 'D', 'U'], feel: 'Country / Folk' },
];

export interface SectionRiffStep {
  stringIndex: number;
  fret: number;
}

export interface SongSection {
  id: string;
  type: SongSectionType;
  label: string;
  chords: string[];
  beatsPerChord: number;
  repeats: number;
  energy: 'low' | 'medium' | 'high';
  strumPatternId: string;
  lyrics: string;
  riffSteps?: (SectionRiffStep | null)[];
}

export interface SongProject {
  id: string;
  title: string;
  keyRootPc: number;
  isMinorKey: boolean;
  bpm: number;
  grooveId: string;
  sections: SongSection[];
}

export const SONG_BLUEPRINTS: SongProject[] = [
  {
    id: 'bp-grunge-ballad',
    title: '90s Grunge / Rock Ballad',
    keyRootPc: 4, // E
    isMinorKey: false,
    bpm: 78,
    grooveId: 'rock-ballad',
    sections: [
      {
        id: 'sec-1',
        type: 'Intro',
        label: 'Intro (Clean Arpeggio)',
        chords: ['E', 'A', 'E', 'A'],
        beatsPerChord: 4,
        repeats: 1,
        energy: 'low',
        strumPatternId: 'ballad-arp',
        lyrics: '(Clean ringing E & A arpeggios, let open strings sustain)',
      },
      {
        id: 'sec-2',
        type: 'Verse',
        label: 'Verse 1',
        chords: ['E', 'A', 'E', 'A'],
        beatsPerChord: 4,
        repeats: 2,
        energy: 'medium',
        strumPatternId: 'pop-rock',
        lyrics: 'Sheets of empty canvas, untouched sheets of clay...',
      },
      {
        id: 'sec-3',
        type: 'Chorus',
        label: 'Chorus (Modal Lift)',
        chords: ['C', 'D', 'Em', 'Em'],
        beatsPerChord: 4,
        repeats: 2,
        energy: 'high',
        strumPatternId: 'pop-rock',
        lyrics: 'Borrowed bVI (C) & bVII (D) lifting into Em...',
      },
      {
        id: 'sec-4',
        type: 'Guitar Solo',
        label: 'Outro / Guitar Solo',
        chords: ['C', 'D', 'Em', 'G'],
        beatsPerChord: 4,
        repeats: 2,
        energy: 'high',
        strumPatternId: 'driving-8',
        lyrics: '(Solo in E Minor Pentatonic / E Natural Minor, target G & B on Em)',
      },
    ],
  },
  {
    id: 'bp-pop-anthem',
    title: 'Modern Anthem (I - V - vi - IV)',
    keyRootPc: 7, // G
    isMinorKey: false,
    bpm: 94,
    grooveId: 'pop-groove',
    sections: [
      {
        id: 'p-1',
        type: 'Intro',
        label: 'Intro',
        chords: ['G', 'D/F#', 'Em7', 'Cadd9'],
        beatsPerChord: 4,
        repeats: 1,
        energy: 'low',
        strumPatternId: 'ballad-arp',
        lyrics: '(Walking bassline G -> F# -> E -> C)',
      },
      {
        id: 'p-2',
        type: 'Verse',
        label: 'Verse',
        chords: ['G', 'D', 'Em7', 'Cadd9'],
        beatsPerChord: 4,
        repeats: 2,
        energy: 'medium',
        strumPatternId: 'pop-rock',
        lyrics: 'Write your verse melody here...',
      },
      {
        id: 'p-3',
        type: 'Pre-Chorus',
        label: 'Pre-Chorus (Tension)',
        chords: ['Am7', 'G/B', 'Cadd9', 'D'],
        beatsPerChord: 4,
        repeats: 1,
        energy: 'medium',
        strumPatternId: 'driving-8',
        lyrics: 'Rising tension ii -> I6 -> IV -> V...',
      },
      {
        id: 'p-4',
        type: 'Chorus',
        label: 'Chorus',
        chords: ['G', 'D', 'Em', 'C'],
        beatsPerChord: 4,
        repeats: 2,
        energy: 'high',
        strumPatternId: 'pop-rock',
        lyrics: 'Big anthemic hook...',
      },
      {
        id: 'p-5',
        type: 'Bridge',
        label: 'Bridge (Minor Shift)',
        chords: ['Em', 'C', 'Am7', 'D7'],
        beatsPerChord: 4,
        repeats: 1,
        energy: 'medium',
        strumPatternId: 'pop-rock',
        lyrics: 'Contrast section before final chorus...',
      },
      {
        id: 'p-6',
        type: 'Outro',
        label: 'Outro',
        chords: ['G', 'Cadd9', 'G', 'G'],
        beatsPerChord: 4,
        repeats: 1,
        energy: 'low',
        strumPatternId: 'ballad-arp',
        lyrics: '(Fade out on G major pentatonic)',
      },
    ],
  },
  {
    id: 'bp-blues-song',
    title: 'Full Blues-Rock Song (A)',
    keyRootPc: 9, // A
    isMinorKey: false,
    bpm: 98,
    grooveId: 'blues-shuffle',
    sections: [
      {
        id: 'b-1',
        type: 'Intro',
        label: 'Turnaround Intro',
        chords: ['A7', 'D7', 'A7', 'E7'],
        beatsPerChord: 4,
        repeats: 1,
        energy: 'medium',
        strumPatternId: 'funk-chuck',
        lyrics: '(Classic V-IV-I-V turnaround)',
      },
      {
        id: 'b-2',
        type: 'Verse',
        label: '12-Bar Verse',
        chords: ['A7', 'A7', 'A7', 'A7', 'D7', 'D7', 'A7', 'A7', 'E7', 'D7', 'A7', 'E7'],
        beatsPerChord: 4,
        repeats: 1,
        energy: 'medium',
        strumPatternId: 'country-boom',
        lyrics: 'Line 1 (A7) / Repeat Line 1 (D7->A7) / Punchline (E7->D7->A7)',
      },
      {
        id: 'b-3',
        type: 'Guitar Solo',
        label: 'Guitar Solo Chorus',
        chords: ['A7', 'D7', 'A7', 'A7', 'D7', 'D7', 'A7', 'A7', 'E7', 'D7', 'A7', 'E7'],
        beatsPerChord: 4,
        repeats: 1,
        energy: 'high',
        strumPatternId: 'driving-8',
        lyrics: '(Mix A Minor Blues + A Major Pentatonic over A7)',
      },
    ],
  },
  {
    id: 'bp-neosoul',
    title: 'Neo-Soul / R&B Song (Am)',
    keyRootPc: 9, // A
    isMinorKey: true,
    bpm: 76,
    grooveId: 'lofi-chill',
    sections: [
      {
        id: 'n-1',
        type: 'Intro',
        label: 'Lush Maj7 Intro',
        chords: ['Fmaj7', 'Em7', 'Dm7', 'Cmaj7'],
        beatsPerChord: 4,
        repeats: 1,
        energy: 'low',
        strumPatternId: 'ballad-arp',
        lyrics: '(Descending neo-soul seventh chords)',
      },
      {
        id: 'n-2',
        type: 'Verse',
        label: 'Verse Groove',
        chords: ['Am9', 'Dm7', 'G7', 'Cmaj7'],
        beatsPerChord: 4,
        repeats: 2,
        energy: 'medium',
        strumPatternId: 'funk-chuck',
        lyrics: 'Smooth circle-of-fifths motion...',
      },
      {
        id: 'n-3',
        type: 'Chorus',
        label: 'Chorus (V7/vi Lift)',
        chords: ['Fmaj7', 'E7', 'Am7', 'C7'],
        beatsPerChord: 4,
        repeats: 2,
        energy: 'high',
        strumPatternId: 'funk-chuck',
        lyrics: 'E7 secondary dominant pulls cleanly back to Am7...',
      },
    ],
  },
];

export function transposeChordSymbol(symbol: string, semitones: number, preferFlats = false): string {
  const parsed = parseChordSymbol(symbol);
  if (!parsed) return symbol;
  const [mainPart, slashPart] = symbol.trim().split('/');
  const rootMatch = /^([A-Ga-g])([#b♯♭]?)(.*)$/.exec(mainPart.trim());
  if (!rootMatch) return symbol;
  const suffix = rootMatch[3] ?? '';
  const newRoot = noteName(parsed.rootPc + semitones, preferFlats);
  if (slashPart) {
    const bassPc = parseNoteToPc(slashPart);
    if (bassPc !== null) {
      return `${newRoot}${suffix}/${noteName(bassPc + semitones, preferFlats)}`;
    }
  }
  return `${newRoot}${suffix}`;
}

export interface ChordSuggestion {
  chord: string;
  roman: string;
  category: 'Diatonic' | 'Borrowed / Spice' | 'Secondary Dom' | 'Bass Voice-Lead';
  why: string;
}

/**
 * Songwriter Harmony Engine: suggests next chords based on key and last chord.
 */
export function getSmartNextChordSuggestions(
  keyRootPc: number,
  isMinorKey: boolean,
  lastChordSymbol?: string
): ChordSuggestion[] {
  const flats = shouldUseFlats(keyRootPc, isMinorKey);
  const n = (semi: number) => noteName(keyRootPc + semi, flats);
  const parsedLast = lastChordSymbol ? parseChordSymbol(lastChordSymbol) : null;

  const suggestions: ChordSuggestion[] = [];

  if (!isMinorKey) {
    // Major key diatonic core
    suggestions.push(
      { chord: n(0), roman: 'I', category: 'Diatonic', why: 'Home tonic resolution' },
      { chord: n(5), roman: 'IV', category: 'Diatonic', why: 'Warm subdominant lift' },
      { chord: n(7), roman: 'V', category: 'Diatonic', why: 'Strong dominant tension back to I' },
      { chord: `${n(9)}m`, roman: 'vi', category: 'Diatonic', why: 'Emotional relative minor' },
      { chord: `${n(2)}m7`, roman: 'ii7', category: 'Diatonic', why: 'Pre-dominant setup before V' },
      { chord: `${n(4)}m`, roman: 'iii', category: 'Diatonic', why: 'Melancholic mediant color' }
    );
    // Borrowed / Modal interchange (from parallel minor)
    suggestions.push(
      { chord: n(8), roman: 'bVI', category: 'Borrowed / Spice', why: 'Epic rock/grunge modal lift' },
      { chord: n(10), roman: 'bVII', category: 'Borrowed / Spice', why: 'Classic rock Mixolydian cadence' },
      { chord: `${n(5)}m`, roman: 'iv', category: 'Borrowed / Spice', why: 'Heartbreaking minor 4th pull to I' },
      { chord: n(3), roman: 'bIII', category: 'Borrowed / Spice', why: 'Gritty blues-rock major III' }
    );
    // Secondary dominants
    suggestions.push(
      { chord: `${n(4)}7`, roman: 'V7/vi', category: 'Secondary Dom', why: `Pulls sharply into ${n(9)}m` },
      { chord: `${n(2)}7`, roman: 'V7/V', category: 'Secondary Dom', why: `Brightens up before ${n(7)}` },
      { chord: `${n(9)}7`, roman: 'V7/ii', category: 'Secondary Dom', why: `Jazz/soul setup into ${n(2)}m7` }
    );
    // Smooth bass voice-leading slash chords
    suggestions.push(
      { chord: `${n(7)}/${n(11)}`, roman: 'V/7', category: 'Bass Voice-Lead', why: `Stepwise bass between ${n(0)} and ${n(9)}m` },
      { chord: `${n(0)}/${n(4)}`, roman: 'I/3', category: 'Bass Voice-Lead', why: `Smooth bass climb to ${n(5)}` },
      { chord: `${n(5)}add9`, roman: 'IVadd9', category: 'Bass Voice-Lead', why: 'Open ringing guitar arpeggio color' }
    );
  } else {
    // Minor key diatonic core
    suggestions.push(
      { chord: `${n(0)}m`, roman: 'i', category: 'Diatonic', why: 'Minor tonic home' },
      { chord: `${n(5)}m`, roman: 'iv', category: 'Diatonic', why: 'Deep minor subdominant' },
      { chord: n(8), roman: 'VI', category: 'Diatonic', why: 'Soaring major VI lift' },
      { chord: n(10), roman: 'VII', category: 'Diatonic', why: 'Driving rock cadence into i' },
      { chord: n(3), roman: 'III', category: 'Diatonic', why: 'Bright relative major release' },
      { chord: `${n(7)}7`, roman: 'V7', category: 'Diatonic', why: 'Harmonic minor pull back to i' }
    );
    // Borrowed / Modal spice
    suggestions.push(
      { chord: n(5), roman: 'IV', category: 'Borrowed / Spice', why: 'Dorian major IV groove lift' },
      { chord: n(1), roman: 'bII', category: 'Borrowed / Spice', why: 'Dark Phrygian / Neapolitan tension' },
      { chord: n(0), roman: 'I', category: 'Borrowed / Spice', why: 'Picardy third bright major ending' },
      { chord: `${n(2)}m7b5`, roman: 'ii°7', category: 'Borrowed / Spice', why: 'Minor ii-V turnaround setup' }
    );
    // Secondary dominants
    suggestions.push(
      { chord: `${n(10)}7`, roman: 'V7/III', category: 'Secondary Dom', why: `Sets up ${n(3)} chorus lift` },
      { chord: `${n(0)}7`, roman: 'V7/iv', category: 'Secondary Dom', why: `Bluesy pull into ${n(5)}m` },
      { chord: `${n(2)}7`, roman: 'V7/VII', category: 'Secondary Dom', why: `Lifts into ${n(10)}` }
    );
    // Bass voice leading
    suggestions.push(
      { chord: `${n(0)}m/${n(10)}`, roman: 'i/b7', category: 'Bass Voice-Lead', why: 'Classic descending Stairway/ballad bass' },
      { chord: `${n(7)}/${n(11)}`, roman: 'V/7', category: 'Bass Voice-Lead', why: 'Smooth leading-tone bass' }
    );
  }

  // Filter out exact duplicate of last chord at top if desired, or keep sorted cleanly
  if (parsedLast) {
    return suggestions.map((s) => s);
  }
  return suggestions;
}

/* ============================================================================
 * LYRIC SYLLABLE COUNTER & SONGWRITER RHYME HELPER
 * ========================================================================== */

export function countSyllablesInWord(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return 0;
  if (clean.length <= 3) return 1;
  const trimmed = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

export function countSyllablesInLine(line: string): number {
  // Strip inline chord markers like [Am] before counting syllables
  const stripped = line.replace(/\[[^\]]+\]/g, ' ');
  return stripped
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .reduce((sum, w) => sum + countSyllablesInWord(w), 0);
}

const RHYME_FAMILIES: string[][] = [
  ['night', 'light', 'sight', 'fight', 'bright', 'flight', 'tight', 'right', 'height', 'might', 'tonight', 'quiet'],
  ['day', 'way', 'say', 'stay', 'play', 'away', 'gray', 'clay', 'pray', 'sway', 'today', 'fade'],
  ['rain', 'pain', 'vain', 'chain', 'brain', 'stain', 'remain', 'train', 'again', 'lane', 'vein'],
  ['fire', 'wire', 'higher', 'desire', 'liar', 'choir', 'tire', 'retire', 'inspire'],
  ['heart', 'start', 'apart', 'part', 'art', 'dark', 'spark', 'chart'],
  ['love', 'above', 'dove', 'shove', 'glove', 'enough'],
  ['time', 'rhyme', 'climb', 'crime', 'shine', 'mine', 'line', 'fine', 'sign', 'wind', 'mind', 'find', 'blind', 'behind'],
  ['alone', 'stone', 'bone', 'tone', 'home', 'roam', 'known', 'shown', 'blown', 'own', 'throne', 'phone'],
  ['fall', 'call', 'wall', 'all', 'small', 'tall', 'hall', 'soul', 'cold', 'hold', 'gold', 'told', 'old'],
  ['sky', 'fly', 'high', 'cry', 'try', 'why', 'die', 'lie', 'sigh', 'goodbye', 'eye', 'by'],
  ['run', 'sun', 'done', 'one', 'gun', 'spun', 'begun', 'none', 'son', 'fun'],
  ['dream', 'seem', 'stream', 'scream', 'team', 'beam', 'clean', 'mean', 'seen', 'green', 'between'],
  ['break', 'ache', 'wake', 'shake', 'take', 'make', 'lake', 'fake', 'sake', 'mistake'],
  ['blue', 'true', 'you', 'through', 'knew', 'new', 'flew', 'view', 'few', 'do', 'who'],
  ['tears', 'fears', 'years', 'clears', 'hears', 'near', 'here', 'clear', 'fear', 'disappear'],
  ['free', 'see', 'be', 'me', 'tree', 'sea', 'key', 'we', 'believe', 'breathe'],
  ['burn', 'turn', 'learn', 'return', 'yearn', 'earn'],
  ['down', 'town', 'crown', 'drown', 'ground', 'sound', 'found', 'around', 'bound'],
  ['away', 'yesterday', 'bay', 'ray', 'lay', 'may', 'pay', 'stray'],
  ['hand', 'sand', 'stand', 'land', 'band', 'grand', 'understand'],
];

export function findRhymesForWord(input: string): { perfect: string[]; slant: string[] } {
  const clean = input.trim().toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return { perfect: [], slant: [] };

  const perfectSet = new Set<string>();
  const slantSet = new Set<string>();

  for (const group of RHYME_FAMILIES) {
    if (group.includes(clean)) {
      group.forEach((w) => {
        if (w !== clean) perfectSet.add(w);
      });
    }
  }

  // Suffix fallback matching across full dictionary
  const allWords = RHYME_FAMILIES.flat();
  const tail3 = clean.slice(-3);
  const tail2 = clean.slice(-2);
  for (const w of allWords) {
    if (w === clean || perfectSet.has(w)) continue;
    if (tail3.length === 3 && w.endsWith(tail3)) perfectSet.add(w);
    else if (tail2.length === 2 && w.endsWith(tail2)) slantSet.add(w);
  }

  // Generate simple consonant-onset rhymes if nothing matched
  if (perfectSet.size === 0 && clean.length >= 2) {
    const rime = clean.replace(/^[^aeiouy]+/, '');
    if (rime.length >= 2) {
      for (const onset of ['b', 'c', 'd', 'f', 'h', 'l', 'm', 'n', 'r', 's', 't', 'w']) {
        const candidate = `${onset}${rime}`;
        if (candidate !== clean) slantSet.add(candidate);
      }
    }
  }

  return {
    perfect: Array.from(perfectSet).slice(0, 14),
    slant: Array.from(slantSet).slice(0, 10),
  };
}

export type ReharmStyle = 'jazz' | 'neosoul' | 'rock';

/**
 * Reharmonization Lab: transforms any chord progression into Jazz, Neo-Soul, or Rock/Grunge flavor.
 */
export function reharmonizeProgression(
  chords: string[],
  style: ReharmStyle,
  keyRootPc: number,
  isMinorKey: boolean
): string[] {
  const flats = shouldUseFlats(keyRootPc, isMinorKey);
  const out: string[] = [];

  chords.forEach((sym, idx) => {
    const parsed = parseChordSymbol(sym);
    if (!parsed) {
      out.push(sym);
      return;
    }
    const rootStr = noteName(parsed.rootPc, flats);
    const isMin = parsed.intervals.includes(3) && !parsed.intervals.includes(4);
    const isDom = parsed.intervals.includes(4) && parsed.intervals.includes(10);
    const semiFromKey = mod12(parsed.rootPc - keyRootPc);

    if (style === 'jazz') {
      if (isMin) {
        out.push(`${rootStr}m7`);
      } else if (semiFromKey === 7 || isDom) {
        // Turn V into ii -> V -> or tritone sub on last chord
        if (idx === chords.length - 1) {
          out.push(`${noteName(keyRootPc + 1, true)}7`); // bII7 tritone sub
        } else {
          out.push(`${rootStr}9`);
        }
      } else {
        out.push(`${rootStr}maj7`);
      }
    } else if (style === 'neosoul') {
      if (isMin) {
        out.push(`${rootStr}m9`);
      } else if (semiFromKey === 7) {
        out.push(`${rootStr}sus4`);
      } else {
        out.push(`${rootStr}maj7`);
      }
      // Insert chromatic passing diminished chord halfway if space allows
      if (idx === 1 && chords.length <= 6) {
        out.push(`${noteName(parsed.rootPc + 1, flats)}dim7`);
      }
    } else {
      // Rock / Grunge modal interchange
      if (idx === chords.length - 1 && !isMinorKey) {
        out.push(noteName(keyRootPc + 10, flats)); // bVII rock cadence
      } else if (semiFromKey === 7 && !isMin) {
        out.push(`${rootStr}/${noteName(parsed.rootPc + 4, flats)}`); // V/3rd slash bass
      } else if (isMin) {
        out.push(`${rootStr}m7`);
      } else {
        out.push(`${rootStr}add9`);
      }
    }
  });

  return out;
}

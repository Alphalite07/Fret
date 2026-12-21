import { Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  BookOpen,
  Check,
  Clock,
  Copy,
  Disc3,
  FileMusic,
  HelpCircle,
  Keyboard,
  Layers,
  Maximize2,
  Mic,
  Minus,
  Music4,
  Plug,
  Plus,
  Printer,
  QrCode,
  Radio,
  Search,
  Share2,
  SlidersHorizontal,
  Volume2,
  X,
} from 'lucide-react';
import type {
  CagedAutoMode,
  CagedShapeName,
  ProgressionBar,
  SongProject,
  TuningPreset,
} from './engine/theory';
import {
  NOTES_FLAT,
  NOTES_SHARP,
  PROGRESSION_PRESETS,
  SCALES,
  TUNING_PRESETS,
  getCagedWindows,
  mod12,
  noteName,
  parseChordSymbol,
  shouldUseFlats,
} from './engine/theory';
import { useUndoableState } from './hooks/useUndoableState';
import { audioEngine, normalizeGuitarTone } from './engine/audioEngine';
import type { GuitarTone } from './engine/audioEngine';
import { setMidiActionHandlers } from './engine/midi';
import { generateQrMatrix } from './engine/qrCode';
import { RoomErrorBoundary } from './components/RoomErrorBoundary';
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
} from './engine/storage';
import { MidiLearnModal } from './components/MidiLearnModal';
import { StageMode } from './components/StageMode';
import { ShortcutsCheatSheet } from './components/ShortcutsCheatSheet';
import type { FretboardFinishId, FretboardInlayStyle, FretboardViewMode } from './components/Fretboard';

const Fretboard = lazy(() => import('./components/Fretboard').then((module) => ({ default: module.Fretboard })));
const BackingStudio = lazy(() => import('./components/BackingStudio').then((module) => ({ default: module.BackingStudio })));
const TheoryLab = lazy(() => import('./components/TheoryLab').then((module) => ({ default: module.TheoryLab })));
const TunerPanel = lazy(() => import('./components/TunerPanel').then((module) => ({ default: module.TunerPanel })));
const GuidePanel = lazy(() => import('./components/GuidePanel').then((module) => ({ default: module.GuidePanel })));
const ScaleFinderMachine = lazy(() => import('./components/ScaleFinderMachine').then((module) => ({ default: module.ScaleFinderMachine })));
const SongMaker = lazy(() => import('./components/SongMaker').then((module) => ({ default: module.SongMaker })));
const PracticeLooper = lazy(() => import('./components/PracticeLooper').then((module) => ({ default: module.PracticeLooper })));
const TabStudio = lazy(() => import('./components/TabStudio').then((module) => ({ default: module.TabStudio })));
const LiveAudioLab = lazy(() => import('./components/LiveAudioLab').then((module) => ({ default: module.LiveAudioLab })));
const AudioTranscriber = lazy(() => import('./components/AudioTranscriber').then((module) => ({ default: module.AudioTranscriber })));
const SoloCinema = lazy(() => import('./components/SoloCinema').then((module) => ({ default: module.SoloCinema })));

type StudioRoom = 'jam' | 'live' | 'song' | 'tab' | 'finder' | 'looper' | 'theory' | 'tuner' | 'guide' | 'slowdowner';
type NavGroup = 'PLAY & STUDY' | 'CREATE' | 'STUDIO TOOLS';

const STUDIO_NAV: {
  id: StudioRoom;
  group: NavGroup;
  label: string;
  subtitle: string;
  icon: typeof Layers;
}[] = [
  { id: 'jam', group: 'PLAY & STUDY', label: 'Fretboard & Jam', subtitle: 'Interactive neck, CAGED switcher, licks & backing studio', icon: Layers },
  { id: 'slowdowner', group: 'PLAY & STUDY', label: 'Solo Cinema', subtitle: 'Focus-box solo study, YouTube capture & slowdowner', icon: AudioWaveform },
  { id: 'live', group: 'PLAY & STUDY', label: 'Live Sound AI', subtitle: 'Detect live chords, notes, TABs & BPM from sound/mic', icon: Mic },
  { id: 'theory', group: 'PLAY & STUDY', label: 'Theory & Modes', subtitle: 'Drop-2/Shell chords, Circle of Fifths, modes drone & sight reading', icon: BookOpen },
  { id: 'song', group: 'CREATE', label: 'Song Maker', subtitle: 'Multi-section arranger, smart harmony, riffs, .MID & .WAV', icon: FileMusic },
  { id: 'tab', group: 'CREATE', label: 'TAB Studio', subtitle: 'Multitrack scrolling guitar TAB editor & player', icon: Music4 },
  { id: 'looper', group: 'CREATE', label: 'Looper & Practice', subtitle: 'Live amp sim, pedalboard FX, looper & ghost click', icon: Disc3 },
  { id: 'finder', group: 'STUDIO TOOLS', label: 'Scale & Key Finder', subtitle: 'Reverse neck finder, hum-to-key mic, Note & Arpeggio machines', icon: Search },
  { id: 'tuner', group: 'STUDIO TOOLS', label: 'Tuner & Rig', subtitle: 'Chromatic mic tuner, bass/ukulele/8-string & custom tunings', icon: Radio },
  { id: 'guide', group: 'STUDIO TOOLS', label: 'Field Manual', subtitle: 'Complete workflow guide, CAGED switching & shortcuts', icon: HelpCircle },
];

const NAV_GROUPS: NavGroup[] = ['PLAY & STUDY', 'CREATE', 'STUDIO TOOLS'];

function parseInitialShareHash(): {
  r?: number;
  s?: string;
  t?: string;
  b?: number;
  c?: string[];
} {
  try {
    const hash = window.location.hash;
    if (hash.startsWith('#jam=')) {
      const json = decodeURIComponent(atob(hash.slice(5)));
      return JSON.parse(json) as { r?: number; s?: string; t?: string; b?: number; c?: string[] };
    }
  } catch {
    // ignore malformed URL hashes
  }
  return {};
}

/** FretLab brand mark — mirrors public/favicon.svg: jet-black tile, single solid-gold 351 pick. Gradient ID is per-instance (useId) so multiple marks never collide. */
function FretLabMark({ className = 'h-8 w-8' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const goldId = `fl-gold-${uid}`;
  const pickPath =
    'M18 10C24 8.6 40 8.6 46 10C53 12.2 55.2 18 54 26C52.2 38.5 42.2 48.8 32 55.2C21.8 48.8 11.8 38.5 10 26C8.8 18 11 12.2 18 10Z';
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label="FretLab Ultimate">
      <defs>
        <linearGradient id={goldId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff1b8" />
          <stop offset="0.55" stopColor="#f5c451" />
          <stop offset="1" stopColor="#b88214" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="14" fill="#050507" />
      <path d={pickPath} fill={`url(#${goldId})`} />
      <path
        d={pickPath}
        fill="none"
        stroke="#fffadc"
        strokeOpacity="0.35"
        strokeWidth="1"
        transform="translate(32 32) scale(0.9) translate(-32 -32)"
      />
    </svg>
  );
}

export function App() {
  const [initialShare] = useState(parseInitialShareHash);
  const [savedWorkspace] = useState(() => readStoredObject('fretlab_workspace', {}));
  const [room, setRoom] = useState<StudioRoom>('jam');

  // Scale & Root State
  const [rootPc, setRootPc] = useState<number>(() =>
    typeof initialShare.r === 'number'
      ? mod12(initialShare.r)
      : typeof savedWorkspace.rootPc === 'number'
        ? mod12(savedWorkspace.rootPc)
        : 4
  );
  const [scaleId, setScaleId] = useState<string>(() =>
    initialShare.s ?? (typeof savedWorkspace.scaleId === 'string' ? savedWorkspace.scaleId : 'minor-pentatonic')
  );

  // Tuning & Capo State
  const initialTuning = initialShare.t
    ? TUNING_PRESETS.find((p) => p.id === initialShare.t) ?? TUNING_PRESETS[0]
    : typeof savedWorkspace.selectedTuningId === 'string'
      ? TUNING_PRESETS.find((p) => p.id === savedWorkspace.selectedTuningId) ?? TUNING_PRESETS[0]
      : TUNING_PRESETS[0];
  const [selectedTuningId, setSelectedTuningId] = useState<string>(initialTuning.id);
  const [stringsMidi, setStringsMidi] = useState<number[]>(() =>
    isSupportedStringsMidi(savedWorkspace.stringsMidi)
      ? [...(savedWorkspace.stringsMidi as number[])]
      : [...initialTuning.stringsMidi]
  );
  const [capo, setCapo] = useState<number>(() =>
    typeof savedWorkspace.capo === 'number' ? Math.round(Math.max(0, Math.min(12, savedWorkspace.capo))) : 0
  );
  const [leftHanded, setLeftHanded] = useState<boolean>(() =>
    typeof savedWorkspace.leftHanded === 'boolean' ? savedWorkspace.leftHanded : false
  );
  const [stringOrientationFlip, setStringOrientationFlip] = useState<boolean>(() =>
    typeof savedWorkspace.stringOrientationFlip === 'boolean' ? savedWorkspace.stringOrientationFlip : false
  );
  const [a4ReferenceHz, setA4ReferenceHz] = useState<number>(() =>
    typeof savedWorkspace.a4ReferenceHz === 'number'
      ? Math.max(430, Math.min(450, savedWorkspace.a4ReferenceHz))
      : 440
  );

  // Fretboard CAGED & View State
  const [viewMode, setViewMode] = useState<FretboardViewMode>(() =>
    typeof savedWorkspace.viewMode === 'string' ? savedWorkspace.viewMode as FretboardViewMode : 'caged'
  );
  const [selectedCagedIndex, setSelectedCagedIndex] = useState<number>(() =>
    typeof savedWorkspace.selectedCagedIndex === 'number' ? savedWorkspace.selectedCagedIndex : 1
  );
  const [cagedAutoMode, setCagedAutoMode] = useState<CagedAutoMode>(() =>
    typeof savedWorkspace.cagedAutoMode === 'string' ? savedWorkspace.cagedAutoMode as CagedAutoMode : 'chord-nearest'
  );
  const [preferredCagedShape, setPreferredCagedShape] = useState<CagedShapeName>(() =>
    typeof savedWorkspace.preferredCagedShape === 'string' ? savedWorkspace.preferredCagedShape as CagedShapeName : 'E'
  );
  const [showChordSkeleton, setShowChordSkeleton] = useState<boolean>(() =>
    typeof savedWorkspace.showChordSkeleton === 'boolean' ? savedWorkspace.showChordSkeleton : true
  );

  // Backing Track & Audio State
  const defaultPreset = PROGRESSION_PRESETS[0];
  const [bars, setBars] = useUndoableState<ProgressionBar[]>(() =>
    Array.isArray(initialShare.c) && initialShare.c.length > 0
      ? initialShare.c.map((ch, idx) => ({ id: `url-${idx}`, chord: ch, beats: 4 }))
      : Array.isArray(savedWorkspace.bars)
        ? savedWorkspace.bars.filter((b): b is ProgressionBar => typeof b === 'object' && b !== null &&
          typeof (b as ProgressionBar).id === 'string' && typeof (b as ProgressionBar).chord === 'string')
        : defaultPreset.bars.map((b, idx) => ({
            id: `init-${idx}`,
            chord: b.chord,
            beats: b.beats,
          })),
    room === 'jam'
  );
  const [activeBarIndex, setActiveBarIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [bpm, setBpm] = useState<number>(() =>
    typeof initialShare.b === 'number'
      ? initialShare.b
      : typeof savedWorkspace.bpm === 'number'
        ? Math.max(30, Math.min(300, savedWorkspace.bpm))
        : defaultPreset.bpm
  );
  const [masterVol, setMasterVol] = useState<number>(() =>
    typeof savedWorkspace.masterVol === 'number' ? Math.max(0, Math.min(1, savedWorkspace.masterVol)) : 0.8
  );
  const [guitarTone, setGuitarTone] = useState<GuitarTone>(() =>
    normalizeGuitarTone(savedWorkspace.guitarTone)
  );
  const [droneActive, setDroneActive] = useState<boolean>(false);

  // Sync the (possibly restored) guitar tone into the Karplus-Strong voice.
  useEffect(() => {
    audioEngine.setGuitarTone(guitarTone);
  }, [guitarTone]);

  // Preload recorded SoundFont band samples on the first user gesture.
  useEffect(() => {
    let started = false;
    const warm = () => {
      if (started) return;
      started = true;
      void audioEngine.warmupBandSamples();
      window.removeEventListener('pointerdown', warm);
      window.removeEventListener('keydown', warm);
    };
    window.addEventListener('pointerdown', warm, { passive: true });
    window.addEventListener('keydown', warm);
    return () => {
      window.removeEventListener('pointerdown', warm);
      window.removeEventListener('keydown', warm);
    };
  }, []);

  // Practice Timer & Hardware MIDI / Share state
  const [practiceSeconds, setPracticeSeconds] = useState<number>(0);
  const [midiNoteLabel, setMidiNoteLabel] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState<boolean>(false);
  const [shareModalUrl, setShareModalUrl] = useState<string | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [midiLearnOpen, setMidiLearnOpen] = useState(false);
  const [stageModeOpen, setStageModeOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [rigDrawerOpen, setRigDrawerOpen] = useState(false);
  const [reverbMix, setReverbMix] = useState(0.18);
  const [savedFinishPrefs] = useState(() => readStoredObject('fretlab_fretboard_finish', {}));
  const [fretboardFinish, setFretboardFinish] = useState<FretboardFinishId>(() =>
    savedFinishPrefs.finish === 'ebony' ||
    savedFinishPrefs.finish === 'rosewood' ||
    savedFinishPrefs.finish === 'maple'
      ? savedFinishPrefs.finish
      : 'obsidian'
  );
  const [fretInlay, setFretInlay] = useState<FretboardInlayStyle>(() =>
    savedFinishPrefs.inlay === 'trapezoids' || savedFinishPrefs.inlay === 'sharkfins'
      ? savedFinishPrefs.inlay
      : 'dots'
  );
  const [metroOn, setMetroOn] = useState(false);
  const projectInputRef = useRef<HTMLInputElement | null>(null);
  const [finderImport, setFinderImport] = useState<{ id: number; query: string } | null>(null);
  const [tabImport, setTabImport] = useState<{
    id: number;
    cells: { stringIndex: number; fret: number; art?: string }[];
  } | null>(null);
  const [slowdownerMode, setSlowdownerMode] = useState<'cinema' | 'slowdowner'>('cinema');
  const [handoffToast, setHandoffToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((message: string) => {
    setHandoffToast(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setHandoffToast(null), 3200);
  }, []);
  useEffect(() => () => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
  }, []);

  // Live Chord Override when Song Maker plays
  const [songLiveState, setSongLiveState] = useState<{
    chord: string | null;
    nextChord: string | null;
    barIdx: number;
  }>({ chord: null, nextChord: null, barIdx: 0 });

  // Song Slowdowner jam-along: live chord from the playing track.
  const [jamAlongChord, setJamAlongChord] = useState<string | null>(null);
  const [jamAlongActive, setJamAlongActive] = useState(false);
  const [transcriberSongImport, setTranscriberSongImport] = useState<{
    song: SongProject;
    nonce: number;
  } | null>(null);

  // WebMIDI hardware input listener
  useEffect(() => {
    const nav = navigator as unknown as {
      requestMIDIAccess?: () => Promise<{
        inputs: Map<string, { onmidimessage: ((ev: { data: Uint8Array }) => void) | null }>;
      }>;
    };
    if (!nav.requestMIDIAccess) return;
    let active = true;
    nav
      .requestMIDIAccess()
      .then((access) => {
        if (!active) return;
        const bindInputs = () => {
          access.inputs.forEach((input) => {
            input.onmidimessage = (ev) => {
              const [status, note, velocity] = ev.data;
              if ((status & 0xf0) === 0x90 && velocity > 0) {
                audioEngine.playGuitarNote(note, 0.9, Math.min(0.6, velocity / 127));
                setMidiNoteLabel(noteName(mod12(note)));
              }
            };
          });
        };
        bindInputs();
      })
      .catch(() => {
        // WebMIDI unavailable or permission declined
      });
    return () => {
      active = false;
    };
  }, []);

  // Tap tempo (shared by the T shortcut and MIDI Learn "Tap Tempo")
  const tapTimesRef = useRef<number[]>([]);
  const handleTapTempo = useCallback(() => {
    const now = performance.now();
    const taps = tapTimesRef.current.filter((t) => now - t < 2500);
    taps.push(now);
    tapTimesRef.current = taps;
    if (taps.length >= 2) {
      const diffs = taps.slice(1).map((t, i) => t - taps[i]);
      const avg = diffs.reduce((a, b) => a + b, 0) / diffs.length;
      const nextBpm = Math.max(40, Math.min(220, Math.round(60000 / avg)));
      setBpm(nextBpm);
    }
  }, []);

  // Global metronome (M shortcut)
  useEffect(() => {
    if (!metroOn) return;
    const ctx = audioEngine.ensureContext();
    let nextTime = ctx.currentTime + 0.05;
    let beat = 0;
    const tick = () => {
      if (ctx.currentTime >= nextTime) {
        audioEngine.playMetronomeClick(beat % 4 === 0, 0.5, nextTime);
        beat += 1;
        nextTime += 60 / bpm / 1;
      }
    };
    const id = window.setInterval(tick, 25);
    return () => window.clearInterval(id);
  }, [metroOn, bpm]);

  // Looper controls registration (MIDI Learn: Looper Record / Overdub)
  const looperControlsRef = useRef<{ recordLayer: () => void; overdubLayer: () => void } | null>(null);

  // WebMIDI action handlers
  useEffect(() => {
    setMidiActionHandlers({
      'play-pause': () => {
        audioEngine.ensureContext();
        setIsPlaying((p) => !p);
      },
      'looper-record': () => {
        looperControlsRef.current?.recordLayer();
      },
      'looper-overdub': () => {
        looperControlsRef.current?.overdubLayer();
      },
      'next-section': () => {
        setActiveBarIndex((prev) => (prev + 1) % Math.max(1, bars.length));
      },
      'prev-section': () => {
        setActiveBarIndex((prev) => (prev - 1 + Math.max(1, bars.length)) % Math.max(1, bars.length));
      },
      'tap-tempo': () => handleTapTempo(),
    });
  }, [bars.length, handleTapTempo]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setPracticeSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => {
      writeStoredObject('fretlab_workspace', {
        rootPc,
        scaleId,
        selectedTuningId,
        stringsMidi,
        capo,
        leftHanded,
        stringOrientationFlip,
        a4ReferenceHz,
        viewMode,
        selectedCagedIndex,
        cagedAutoMode,
        preferredCagedShape,
        showChordSkeleton,
        bars,
        bpm,
        masterVol,
        guitarTone,
      });
    }, 350);
    return () => window.clearTimeout(id);
  }, [
    rootPc,
    scaleId,
    selectedTuningId,
    stringsMidi,
    capo,
    leftHanded,
    stringOrientationFlip,
    a4ReferenceHz,
    viewMode,
    selectedCagedIndex,
    cagedAutoMode,
    preferredCagedShape,
    showChordSkeleton,
    bars,
    bpm,
    masterVol,
    guitarTone,
  ]);

  const currentScale = useMemo(
    () => SCALES.find((s) => s.id === scaleId) ?? SCALES[0],
    [scaleId]
  );

  const preferFlats = shouldUseFlats(rootPc, currentScale.isMinorFeel);
  const notePalette = preferFlats ? NOTES_FLAT : NOTES_SHARP;

  const activeBar = bars[activeBarIndex % Math.max(1, bars.length)];
  const nextBar = bars[(activeBarIndex + 1) % Math.max(1, bars.length)];
  const activeChordSymbol = jamAlongChord ?? songLiveState.chord ?? activeBar?.chord ?? null;
  const nextChordSymbol = songLiveState.nextChord ?? nextBar?.chord ?? null;
  const effectiveBarIndex = songLiveState.chord ? songLiveState.barIdx : activeBarIndex;

  const activeChord = useMemo(
    () => (activeChordSymbol ? parseChordSymbol(activeChordSymbol) : null),
    [activeChordSymbol]
  );
  const nextChord = useMemo(
    () => (nextChordSymbol ? parseChordSymbol(nextChordSymbol) : null),
    [nextChordSymbol]
  );

  const cagedWindows = useMemo(
    () => getCagedWindows(
      rootPc,
      stringsMidi.map((midi) => midi + capo),
      Math.max(0, 24 - capo),
      currentScale.isMinorFeel
    ),
    [rootPc, stringsMidi, capo, currentScale.isMinorFeel]
  );

  useEffect(() => {
    if (droneActive) {
      audioEngine.startDrone(rootPc);
    }
  }, [rootPc, droneActive]);

  const handleToggleDrone = useCallback(() => {
    setDroneActive((prev) => {
      if (prev) {
        audioEngine.stopDrone();
        return false;
      }
      audioEngine.startDrone(rootPc);
      return true;
    });
  }, [rootPc]);

  const handleSelectTuningPreset = (preset: TuningPreset) => {
    setSelectedTuningId(preset.id);
    setStringsMidi([...preset.stringsMidi]);
  };

  const handleChangeCustomStrings = (nextMidi: number[]) => {
    if (!isSupportedStringsMidi(nextMidi)) return;
    setSelectedTuningId('custom');
    setStringsMidi(nextMidi);
  };

  const handleExportProject = useCallback(() => {
    const bundle = buildWorkspaceBundle(
      {
        rootPc,
        scaleId,
        selectedTuningId,
        stringsMidi,
        capo,
        leftHanded,
        stringOrientationFlip,
        a4ReferenceHz,
        viewMode,
        selectedCagedIndex,
        cagedAutoMode,
        preferredCagedShape,
        showChordSkeleton,
        bars,
        bpm,
        masterVol,
        guitarTone,
      },
      {
        savedJams: readStoredArray('fretlab_saved_jams', isSavedJam),
        savedSongs: readStoredArray('fretlab_saved_songs', isSavedSong),
        masteredKeys: readStoredArray('fretlab_mastered_keys', (value): value is string => typeof value === 'string'),
      },
    );
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'FretLab-Project.fretlab.json';
    anchor.click();
    URL.revokeObjectURL(url);
  }, [
    rootPc,
    scaleId,
    selectedTuningId,
    stringsMidi,
    capo,
    leftHanded,
    stringOrientationFlip,
    a4ReferenceHz,
    viewMode,
    selectedCagedIndex,
    cagedAutoMode,
    preferredCagedShape,
    showChordSkeleton,
    bars,
    bpm,
    masterVol,
    guitarTone,
  ]);

  const handleImportProject = async (file: File) => {
    try {
      const parsedBundle = parseWorkspaceBundle(JSON.parse(await file.text()));
      if (!parsedBundle) {
        throw new Error('This is not a supported FretLab project bundle.');
      }
      const w = parsedBundle.workspace;
      if (typeof w.rootPc === 'number') setRootPc(mod12(w.rootPc));
      if (typeof w.scaleId === 'string') setScaleId(w.scaleId);
      if (typeof w.selectedTuningId === 'string') setSelectedTuningId(w.selectedTuningId);
      if (isSupportedStringsMidi(w.stringsMidi)) setStringsMidi(w.stringsMidi);
      if (typeof w.capo === 'number') setCapo(Math.round(Math.max(0, Math.min(12, w.capo))));
      if (typeof w.leftHanded === 'boolean') setLeftHanded(w.leftHanded);
      if (typeof w.stringOrientationFlip === 'boolean') setStringOrientationFlip(w.stringOrientationFlip);
      if (typeof w.a4ReferenceHz === 'number' && Number.isFinite(w.a4ReferenceHz)) {
        setA4ReferenceHz(Math.max(430, Math.min(450, w.a4ReferenceHz)));
      }
      if (typeof w.viewMode === 'string') setViewMode(w.viewMode as FretboardViewMode);
      if (typeof w.selectedCagedIndex === 'number') setSelectedCagedIndex(w.selectedCagedIndex);
      if (typeof w.cagedAutoMode === 'string') setCagedAutoMode(w.cagedAutoMode as CagedAutoMode);
      if (typeof w.preferredCagedShape === 'string') setPreferredCagedShape(w.preferredCagedShape as CagedShapeName);
      if (typeof w.showChordSkeleton === 'boolean') setShowChordSkeleton(w.showChordSkeleton);
      if (Array.isArray(w.bars)) {
        setBars(w.bars.filter((b): b is ProgressionBar => {
          return typeof b === 'object' && b !== null &&
            typeof (b as ProgressionBar).id === 'string' &&
            typeof (b as ProgressionBar).chord === 'string';
        }));
      }
      if (typeof w.bpm === 'number') setBpm(Math.max(30, Math.min(300, w.bpm)));
      if (typeof w.masterVol === 'number') {
        const volume = Math.max(0, Math.min(1, w.masterVol));
        setMasterVol(volume);
        audioEngine.setMasterVolume(volume);
      }
    if (typeof w.guitarTone === 'string') {
      const tone = normalizeGuitarTone(w.guitarTone);
      setGuitarTone(tone);
      audioEngine.setGuitarTone(tone);
    }
      if (parsedBundle.libraries) {
        writeStoredArray('fretlab_saved_jams', parsedBundle.libraries.savedJams);
        writeStoredArray('fretlab_saved_songs', parsedBundle.libraries.savedSongs);
        writeStoredArray('fretlab_mastered_keys', parsedBundle.libraries.masteredKeys);
      }
      setCommandPaletteOpen(false);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Could not import this FretLab project.');
    }
  };

  const handleSelectScaleAndRoot = useCallback((newRoot: number, newScaleId: string) => {
    setRootPc(mod12(newRoot));
    setScaleId(newScaleId);
    setSelectedCagedIndex(0);
  }, []);

  const handleAdvanceCagedIfEnabled = useCallback(() => {
    if (cagedAutoMode !== 'scale-cycle' || cagedWindows.length === 0) return;
    setSelectedCagedIndex((prev) => (prev + 1) % cagedWindows.length);
  }, [cagedAutoMode, cagedWindows.length]);

  const handleJumpToCagedShape = (windowIdx: number, bridgeMode: boolean) => {
    setSelectedCagedIndex(windowIdx);
    setViewMode(bridgeMode ? 'bridge' : 'caged');
    setRoom('jam');
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
        setCommandQuery('');
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')
      ) {
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      // Modals own the keyboard while open (Esc/backdrop close); transport
      // keys must not fire behind them. Stage Mode intentionally allows
      // Space so performers can start/stop playback live.
      if (commandPaletteOpen || shareModalUrl !== null || midiLearnOpen || shortcutsOpen) return;
      if (e.code === 'Space') {
        // Let a focused button receive its native Space activation instead
        // of hijacking the keystroke for global play/pause.
        if (target?.tagName === 'BUTTON') return;
        e.preventDefault();
        audioEngine.ensureContext();
        setIsPlaying((p) => !p);
      } else if (e.key.toLowerCase() === 'm') {
        setMetroOn((prev) => !prev);
      } else if (e.key.toLowerCase() === 't') {
        handleTapTempo();
      } else if (e.key === ']' || e.key === '}') {
        setBpm((value) => Math.min(300, value + 5));
      } else if (e.key === '[' || e.key === '{') {
        setBpm((value) => Math.max(30, value - 5));
      } else if (/^[1-9]$/.test(e.key) || e.key === '0') {
        const index = e.key === '0' ? 9 : Number(e.key) - 1;
        if (STUDIO_NAV[index]) setRoom(STUDIO_NAV[index].id);
      } else if (e.key === '?') {
        setShortcutsOpen(true);
      } else if (e.key === 'ArrowLeft') {
        setActiveBarIndex((prev) => (prev - 1 + Math.max(1, bars.length)) % Math.max(1, bars.length));
      } else if (e.key === 'ArrowRight') {
        setActiveBarIndex((prev) => (prev + 1) % Math.max(1, bars.length));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cagedWindows.length, bars.length, handleTapTempo, commandPaletteOpen, shareModalUrl, midiLearnOpen, shortcutsOpen]);

  // Share modal dismissal via Esc (backdrop click is wired on the modal itself)
  useEffect(() => {
    if (!shareModalUrl && !rigDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShareModalUrl(null);
        setRigDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shareModalUrl, rigDrawerOpen]);

  const formattedTime = `${String(Math.floor(practiceSeconds / 60)).padStart(2, '0')}:${String(
    practiceSeconds % 60
  ).padStart(2, '0')}`;

  const activeRoomMeta = STUDIO_NAV.find((n) => n.id === room) ?? STUDIO_NAV[0];
  const showFretboard = room === 'jam' || room === 'song' || room === 'theory';

  return (
    <div className="min-h-screen bg-[#08090c] text-[#f4f4f6] flex flex-col lg:flex-row">
      {/* Left Studio Sidebar Rail (Desktop) */}
      <aside className="hidden lg:flex lg:w-56 lg:shrink-0 lg:flex-col border-r border-white/[0.07] bg-[#0a0b10] px-3 py-4 justify-between">
        <div className="space-y-5">
          {/* Brand */}
          <div className="flex items-center gap-2.5 px-2.5">
            <FretLabMark className="h-7 w-7 shrink-0" />
            <div className="leading-tight">
              <div className="font-display text-sm font-bold tracking-tight text-[#f4f4f6]">FretLab</div>
              <div className="font-mono text-[10px] text-[#64748b] uppercase tracking-wider">Studio v1.2</div>
            </div>
          </div>

          {/* Grouped Navigation Rooms */}
          <nav className="space-y-4">
            {NAV_GROUPS.map((groupName) => (
              <div key={groupName} className="space-y-1">
                <div className="px-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#64748b]">
                  {groupName}
                </div>
                <div className="space-y-0.5">
                  {STUDIO_NAV.filter((item) => item.group === groupName).map((item) => {
                    const Icon = item.icon;
                    const active = room === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => setRoom(item.id)}
                        className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition cursor-pointer border-l-2 ${
                          active
                            ? 'border-[#f5b942] bg-[#171a23] text-[#f4f4f6] font-semibold'
                            : 'border-transparent text-[#9ca3af] hover:bg-white/[0.03] hover:text-[#f4f4f6]'
                        }`}
                      >
                        <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#f5b942]' : 'text-[#64748b]'}`} />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </div>

        {/* Sidebar Bottom Status */}
        <div className="space-y-2 border-t border-white/[0.07] pt-3 text-[11px] text-[#64748b] px-2">
          <div className="flex items-center justify-between">
            <span>Session</span>
            <span className="font-mono tabular-nums text-[#9ca3af] flex items-center gap-1">
              <Clock className="h-3 w-3" /> {formattedTime}
            </span>
          </div>
          <div className="text-[10px] text-[#64748b]">
            <span className="font-mono text-[#9ca3af]">Space</span> Play ·{' '}
            <span className="font-mono text-[#9ca3af]">⌘K</span> Jump ·{' '}
            <span className="font-mono text-[#9ca3af]">?</span> Keys
          </div>
        </div>
      </aside>

      {/* Main Studio Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Calm 56px Top Studio Bar */}
        <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#08090c]/92 backdrop-blur-md">
          <div className="h-14 px-4 lg:px-6 flex items-center justify-between gap-3">
            {/* Left: Brand (mobile) + Room Label */}
            <div className="flex items-center gap-2.5 min-w-0">
              <FretLabMark className="h-7 w-7 shrink-0 lg:hidden" />
              <span className="font-display text-sm font-bold text-[#f4f4f6] lg:hidden">FretLab</span>
              <span className="hidden lg:inline font-display text-sm font-semibold text-[#f4f4f6] truncate">
                {activeRoomMeta.label}
              </span>
              <span className="hidden xl:inline text-xs text-[#64748b] truncate">
                — {activeRoomMeta.subtitle}
              </span>
            </div>

            {/* Center: Core Musical Rig Only (Key/Scale, Tuning, BPM) */}
            <div className="hidden md:flex items-center gap-2">
              <div className="flex items-center rounded-lg border border-white/[0.07] bg-[#101218] p-0.5">
                <select
                  aria-label="Key root"
                  value={mod12(rootPc)}
                  onChange={(e) => setRootPc(Number(e.target.value))}
                  className="bg-transparent px-2 py-1 font-mono text-xs font-bold text-[#f5b942] focus:outline-none cursor-pointer"
                >
                  {notePalette.map((label, pc) => (
                    <option key={pc} value={pc} className="bg-[#101218] text-[#f4f4f6]">
                      {label}
                    </option>
                  ))}
                </select>
                <span className="h-4 w-px bg-white/[0.07]" />
                <select
                  aria-label="Scale"
                  value={scaleId}
                  onChange={(e) => setScaleId(e.target.value)}
                  className="bg-transparent px-2 py-1 text-xs font-medium text-[#f4f4f6] focus:outline-none cursor-pointer max-w-[165px]"
                >
                  {(['Pentatonic & Blues', 'Major & Modes', 'Minor & Melodic', 'Exotic & Jazz'] as const).map(
                    (cat) => (
                      <optgroup key={cat} label={cat} className="bg-[#101218]">
                        {SCALES.filter((s) => s.category === cat).map((s) => (
                          <option key={s.id} value={s.id} className="bg-[#101218] text-[#f4f4f6]">
                            {s.name}
                          </option>
                        ))}
                      </optgroup>
                    )
                  )}
                </select>
              </div>

              <select
                value={selectedTuningId}
                onChange={(e) => {
                  const found = TUNING_PRESETS.find((t) => t.id === e.target.value);
                  if (found) handleSelectTuningPreset(found);
                }}
                title="Instrument & Tuning"
                aria-label="Instrument tuning"
                className="h-8 rounded-lg border border-white/[0.07] bg-[#101218] px-2.5 text-xs text-[#f4f4f6] focus:outline-none cursor-pointer max-w-[170px]"
              >
                {(['Standard & Drop', 'Open & Folk', 'Low / Extended', 'Other Instruments'] as const).map(
                  (cat) => (
                    <optgroup key={cat} label={cat} className="bg-[#101218]">
                      {TUNING_PRESETS.filter((t) => t.category === cat).map((t) => (
                        <option key={t.id} value={t.id} className="bg-[#101218] text-[#f4f4f6]">
                          {t.name}
                        </option>
                      ))}
                    </optgroup>
                  )
                )}
                {selectedTuningId === 'custom' && <option value="custom">Custom Tuning</option>}
              </select>

              <div className="flex items-center h-8 rounded-lg border border-white/[0.07] bg-[#101218] px-1">
                <button
                  type="button"
                  aria-label="Decrease BPM"
                  onClick={() => setBpm((v) => Math.max(30, v - 1))}
                  className="p-1 text-[#9ca3af] hover:text-[#f4f4f6] cursor-pointer"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <span className="px-1.5 font-mono text-xs font-semibold tabular-nums text-[#f4f4f6]">
                  {bpm}
                </span>
                <button
                  type="button"
                  aria-label="Increase BPM"
                  onClick={() => setBpm((v) => Math.min(300, v + 1))}
                  className="p-1 text-[#9ca3af] hover:text-[#f4f4f6] cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                </button>
                <span className="h-4 w-px bg-white/[0.07] mx-0.5" />
                <button
                  type="button"
                  onClick={handleTapTempo}
                  title="Tap Tempo (T)"
                  className="px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#9ca3af] hover:text-[#f5b942] cursor-pointer"
                >
                  TAP
                </button>
              </div>
            </div>

            {/* Right: 4 Crisp Icon Controls */}
            <div className="flex items-center gap-1.5">
              {midiNoteLabel && (
                <span className="hidden sm:inline rounded-md border border-[#10b981]/40 bg-[#10b981]/10 px-2 py-1 font-mono text-[11px] font-semibold text-[#10b981]">
                  {midiNoteLabel}
                </span>
              )}

              <button
                type="button"
                onClick={() => setStageModeOpen(true)}
                title="Stage / Focus Mode"
                aria-label="Stage mode"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.07] bg-[#101218] text-[#9ca3af] hover:bg-[#171a23] hover:text-[#f4f4f6] cursor-pointer transition"
              >
                <Maximize2 className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setCommandPaletteOpen(true);
                  setCommandQuery('');
                }}
                title="Command Palette (⌘K)"
                aria-label="Command palette"
                className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#101218] px-2.5 text-xs text-[#9ca3af] hover:bg-[#171a23] hover:text-[#f4f4f6] cursor-pointer transition"
              >
                <Search className="h-3.5 w-3.5" />
                <kbd className="hidden sm:inline font-mono text-[10px] text-[#64748b]">⌘K</kbd>
              </button>

              <button
                type="button"
                onClick={() => setRigDrawerOpen(true)}
                title="Rig & Audio Drawer (Capo, Tone, Reverb, Finishes, Export)"
                aria-label="Open Rig and Audio Drawer"
                className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium cursor-pointer transition ${
                  capo > 0 || droneActive || leftHanded
                    ? 'border-[#f5b942]/45 bg-[#f5b942]/10 text-[#f5b942]'
                    : 'border-white/[0.07] bg-[#101218] text-[#9ca3af] hover:bg-[#171a23] hover:text-[#f4f4f6]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Rig</span>
              </button>

              <button
                type="button"
                onClick={() => setShortcutsOpen(true)}
                title="Keyboard Shortcuts (?)"
                aria-label="Keyboard shortcuts"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.07] bg-[#101218] text-[#9ca3af] hover:bg-[#171a23] hover:text-[#f4f4f6] cursor-pointer transition"
              >
                <Keyboard className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Mobile/Tablet Navigation Strip */}
          <nav className="flex lg:hidden w-full overflow-x-auto gap-1 px-4 pb-2">
            {STUDIO_NAV.map((item) => {
              const Icon = item.icon;
              const active = room === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setRoom(item.id)}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium shrink-0 cursor-pointer transition ${
                    active
                      ? 'bg-[#f5b942] text-[#08090c] font-semibold'
                      : 'bg-[#101218] text-[#9ca3af] border border-white/[0.07]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </header>

        {/* Room Workspace */}
        <main className="flex-1 mx-auto w-full max-w-[1400px] px-4 lg:px-6 py-5 space-y-5">

          <RoomErrorBoundary key={room}>
          <Suspense fallback={<div className="rounded-xl border border-white/[0.08] bg-[#111115] p-6 text-sm text-zinc-400">Loading studio room…</div>}>
          {/* Interactive Fretboard */}
          {showFretboard && (
            <Fretboard
              rootPc={rootPc}
              scale={currentScale}
              stringsMidi={stringsMidi}
              activeChord={activeChord}
              nextChord={nextChord}
              activeBarIndex={effectiveBarIndex}
              bpm={bpm}
              selectedCagedIndex={selectedCagedIndex}
              onSelectCagedIndex={setSelectedCagedIndex}
              viewMode={viewMode}
              onChangeViewMode={setViewMode}
              cagedAutoMode={cagedAutoMode}
              onChangeCagedAutoMode={setCagedAutoMode}
              preferredCagedShape={preferredCagedShape}
              onChangePreferredCagedShape={setPreferredCagedShape}
              showChordSkeleton={showChordSkeleton}
              onToggleChordSkeleton={() => setShowChordSkeleton((v) => !v)}
              capo={capo}
              onChangeCapo={setCapo}
              leftHanded={leftHanded}
              stringOrientationFlip={stringOrientationFlip}
              onChangeStringOrientationFlip={setStringOrientationFlip}
              fretboardFinish={fretboardFinish}
              onChangeFretboardFinish={(f) => {
                setFretboardFinish(f);
                writeStoredObject('fretlab_fretboard_finish', { finish: f, inlay: fretInlay });
              }}
              fretInlay={fretInlay}
              onChangeFretInlay={(inlay) => {
                setFretInlay(inlay);
                writeStoredObject('fretlab_fretboard_finish', { finish: fretboardFinish, inlay });
              }}
              isPlaying={isPlaying}
              backingSlot={
                room === 'jam' ? (
                  <BackingStudio
                    bars={bars}
                    onChangeBars={setBars}
                    activeBarIndex={activeBarIndex}
                    onChangeActiveBarIndex={setActiveBarIndex}
                    isPlaying={isPlaying}
                    onChangeIsPlaying={setIsPlaying}
                    bpm={bpm}
                    onChangeBpm={setBpm}
                    onSelectScaleAndRoot={handleSelectScaleAndRoot}
                    currentScale={currentScale}
                    currentRootPc={rootPc}
                    stringsMidi={stringsMidi}
                    capo={capo}
                    onAdvanceCagedIfEnabled={handleAdvanceCagedIfEnabled}
                  />
                ) : undefined
              }
            />
          )}

          {/* Dedicated Studio Room Content */}

          {room === 'live' && (
            <LiveAudioLab
              stringsMidi={stringsMidi}
              capo={capo}
              rootPc={rootPc}
              scale={currentScale}
              bpm={bpm}
              onChangeBpm={setBpm}
              onSendChordsToJam={(chords, nextRoot, nextScaleId) => {
                setBars(
                  chords.map((c, idx) => ({
                    id: `live-${Date.now()}-${idx}`,
                    chord: c,
                    beats: 4,
                  }))
                );
                setActiveBarIndex(0);
                handleSelectScaleAndRoot(nextRoot, nextScaleId);
                setRoom('jam');
              }}
              onSendChordsToFinder={(query) => {
                setFinderImport({ id: Date.now(), query });
                setRoom('finder');
              }}
              onSendRiffToTabStudio={(cells) => {
                setTabImport({ id: Date.now(), cells });
                setRoom('tab');
              }}
            />
          )}

          {room === 'tab' && (
            <TabStudio
              key={tabImport ? `tab-${tabImport.id}` : 'tab-default'}
              stringsMidi={stringsMidi}
              capo={capo}
              stringOrientationFlip={stringOrientationFlip}
              rootPc={rootPc}
              scale={currentScale}
              bpm={bpm}
              onChangeBpm={setBpm}
              initialRiff={tabImport}
            />
          )}

          {room === 'song' && (
            <SongMaker
              bpm={bpm}
              stringsMidi={stringsMidi}
              capo={capo}
              onChangeBpm={setBpm}
              onSyncLiveChord={(chord, nextChordSym, barIdx) =>
                setSongLiveState({ chord, nextChord: nextChordSym, barIdx })
              }
              onSendSectionToJam={(sectionBars, r, sId) => {
                setBars(sectionBars);
                setActiveBarIndex(0);
                handleSelectScaleAndRoot(r, sId);
                setRoom('jam');
              }}
            onApplyScale={handleSelectScaleAndRoot}
            importedSong={transcriberSongImport}
          />
          )}

          {room === 'finder' && (
            <ScaleFinderMachine
              key={finderImport ? `finder-${finderImport.id}` : 'finder-default'}
              stringsMidi={stringsMidi}
              capo={capo}
              leftHanded={leftHanded}
              stringOrientationFlip={stringOrientationFlip}
              rootPc={rootPc}
              initialChordQuery={finderImport?.query}
              onApplyScale={(r, sId) => {
                handleSelectScaleAndRoot(r, sId);
                setRoom('jam');
              }}
            />
          )}

          {room === 'looper' && (
            <PracticeLooper
              bpm={bpm}
              onChangeBpm={setBpm}
              stringsMidi={stringsMidi}
              onRegisterLooperControls={(controls) => {
                looperControlsRef.current = controls;
              }}
            />
          )}

          {room === 'theory' && (
            <TheoryLab
              rootPc={rootPc}
              scale={currentScale}
              stringsMidi={stringsMidi}
              capo={capo}
              leftHanded={leftHanded}
              stringOrientationFlip={stringOrientationFlip}
              onSelectRootAndScale={handleSelectScaleAndRoot}
              onJumpToCagedShape={handleJumpToCagedShape}
              droneActive={droneActive}
              onToggleDrone={handleToggleDrone}
            />
          )}

          {room === 'tuner' && (
            <TunerPanel
              selectedTuningId={selectedTuningId}
              stringsMidi={stringsMidi}
              capo={capo}
              a4ReferenceHz={a4ReferenceHz}
              onChangeA4ReferenceHz={setA4ReferenceHz}
              onSelectTuningPreset={handleSelectTuningPreset}
              onChangeCustomStrings={handleChangeCustomStrings}
            />
          )}

          {room === 'guide' && <GuidePanel />}

          {room === 'slowdowner' && slowdownerMode === 'cinema' && (
            <Suspense fallback={<div className="rounded-2xl border border-white/[0.07] bg-[#101218] p-8 text-center text-sm text-[#9ca3af]">Loading Solo Cinema…</div>}>
              <SoloCinema
                stringsMidi={stringsMidi}
                capo={capo}
                selectedTuningId={selectedTuningId}
                rootPc={rootPc}
                scale={currentScale}
                onOpenSlowdowner={() => setSlowdownerMode('slowdowner')}
                onSendTabToStudio={(notes, _strings, title) => {
                  const cells = notes
                    .slice()
                    .sort((a, b) => a.startSec - b.startSec || a.stringIndex - b.stringIndex)
                    .slice(0, 64)
                    .map((n) => ({
                      stringIndex: n.stringIndex,
                      fret: n.fret,
                      art: n.muted
                        ? 'x'
                        : n.bend > 0
                          ? 'b'
                          : n.vibrato
                            ? '~'
                            : n.legato
                              ? n.legato
                              : n.slide === '/'
                                ? '/'
                                : '',
                    }));
                  if (cells.length === 0) return;
                  setTabImport({ id: Date.now(), cells });
                  showToast(`Sent ${cells.length} notes from “${title}” to TAB Studio`);
                  setRoom('tab');
                }}
                onSendChordsToJam={(chords, detectedBpm, r, isMinor) => {
                  if (chords.length === 0) return;
                  setBars(chords.map((ch, idx) => ({ id: `cinema-${Date.now()}-${idx}`, chord: ch, beats: 4 })));
                  setBpm(Math.max(30, Math.min(300, Math.round(detectedBpm) || 120)));
                  setActiveBarIndex(0);
                  handleSelectScaleAndRoot(r, isMinor ? 'natural-minor' : 'major');
                  setJamAlongChord(null);
                  setJamAlongActive(false);
                  showToast(`Sent ${chords.length} chords to Fretboard & Jam`);
                  setRoom('jam');
                }}
                onSendToSong={(song) => {
                  setTranscriberSongImport({ song, nonce: Date.now() });
                  setJamAlongChord(null);
                  setJamAlongActive(false);
                  showToast(`Sent “${song.title}” chords to Song Maker`);
                  setRoom('song');
                }}
              />
            </Suspense>
          )}

          {(room === 'slowdowner' || jamAlongActive) && (
            <div
              className={room === 'slowdowner' && slowdownerMode === 'slowdowner' ? 'space-y-3' : 'hidden'}
              aria-hidden={!(room === 'slowdowner' && slowdownerMode === 'slowdowner')}
            >
              {room === 'slowdowner' && slowdownerMode === 'slowdowner' && (
                <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#101218] px-4 py-2.5">
                  <span className="font-editorial text-lg text-[#f4f4f6]">Slowdowner &amp; Chord Transcriber</span>
                  <button
                    type="button"
                    onClick={() => setSlowdownerMode('cinema')}
                    className="rounded-lg border border-white/[0.07] bg-[#171a23] px-3 py-1.5 text-xs font-medium text-[#f5b942] hover:bg-[#1e222e] cursor-pointer"
                  >
                    ← Back to Solo Cinema
                  </button>
                </div>
              )}
              <Suspense fallback={<div className="rounded-2xl border border-white/[0.07] bg-[#101218] p-8 text-center text-sm text-[#9ca3af]">Loading Song Slowdowner…</div>}>
                <AudioTranscriber
                  onJamAlong={(chord, active) => {
                    setJamAlongChord(chord);
                    setJamAlongActive(active);
                  }}
                  onSendToJam={(chords, detectedBpm, r, isMinor) => {
                    setBars(chords.map((ch, idx) => ({ id: `transcribed-${Date.now()}-${idx}`, chord: ch, beats: 4 })));
                    setBpm(Math.max(30, Math.min(300, Math.round(detectedBpm) || 120)));
                    setActiveBarIndex(0);
                    handleSelectScaleAndRoot(r, isMinor ? 'natural-minor' : 'major');
                    setJamAlongChord(null);
                    setJamAlongActive(false);
                    setRoom('jam');
                  }}
                  onSendToSong={(song) => {
                    setTranscriberSongImport({ song, nonce: Date.now() });
                    setJamAlongChord(null);
                    setJamAlongActive(false);
                    setRoom('song');
                  }}
                />
              </Suspense>
            </div>
          )}
          </Suspense>
          </RoomErrorBoundary>
        </main>
      </div>

      {commandPaletteOpen && (
        <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/70 px-4 pt-20 backdrop-blur-sm" onMouseDown={() => setCommandPaletteOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-white/[0.1] bg-[#111115] shadow-2xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="border-b border-white/[0.07] p-3">
              <input
                autoFocus
                value={commandQuery}
                onChange={(event) => setCommandQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setCommandPaletteOpen(false);
                  if (event.key === 'Enter') {
                    const match = STUDIO_NAV.find((item) =>
                      `${item.label} ${item.subtitle}`.toLowerCase().includes(commandQuery.trim().toLowerCase())
                    );
                    if (match) setRoom(match.id);
                    setCommandPaletteOpen(false);
                  }
                }}
                placeholder="Jump to a room, export, or tune…"
                className="w-full rounded-xl border border-white/[0.08] bg-zinc-950 px-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400/50 focus:outline-none"
              />
            </div>
            <div className="max-h-80 overflow-y-auto p-2">
              {STUDIO_NAV.filter((item) =>
                `${item.label} ${item.subtitle}`.toLowerCase().includes(commandQuery.trim().toLowerCase())
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setRoom(item.id);
                      setCommandPaletteOpen(false);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-zinc-300 hover:bg-white/[0.05] hover:text-white"
                  >
                    <Icon className="h-4 w-4 text-amber-400" />
                    <span className="flex-1">{item.label}</span>
                    <kbd className="rounded border border-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                      {STUDIO_NAV.indexOf(item) === 9 ? '0' : STUDIO_NAV.indexOf(item) + 1}
                    </kbd>
                  </button>
                );
              })}
              {commandQuery.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setCommandPaletteOpen(false);
                    handleExportProject();
                  }}
                  className="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-zinc-300 hover:bg-white/[0.05]"
                >
                  <Copy className="h-4 w-4 text-sky-400" />
                  Export portable project
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Offline Share & QR Code Modal */}
      {shareModalUrl && (() => {
        const matrix = generateQrMatrix(shareModalUrl);
        const dim = matrix.length;
        return (
          <div className="no-print fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4" onMouseDown={() => setShareModalUrl(null)}>
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Share jam session"
              className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#0f1014] p-5 shadow-2xl space-y-4"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <QrCode className="h-4 w-4 text-amber-400" />
                  <h3 className="font-display text-sm font-bold text-white">
                    Share Jam Session & Offline QR
                  </h3>
                </div>
                <button
                  onClick={() => setShareModalUrl(null)}
                  aria-label="Close share dialog"
                  className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p className="text-xs text-zinc-400">
                Scan this offline-generated QR code with any phone or bandmate device to open your exact Key, Scale, Tuning, BPM, and Chord Progression.
              </p>

              <div className="flex justify-center">
                <div className="rounded-xl bg-white p-3.5 shadow-inner">
                  <svg
                    viewBox={`-2 -2 ${dim + 4} ${dim + 4}`}
                    className="w-48 h-48"
                    shapeRendering="crispEdges"
                  >
                    <rect x="-2" y="-2" width={dim + 4} height={dim + 4} fill="#ffffff" />
                    {matrix.map((row, rIdx) =>
                      row.map((dark, cIdx) =>
                        dark ? (
                          <rect
                            key={`${rIdx}-${cIdx}`}
                            x={cIdx}
                            y={rIdx}
                            width="1"
                            height="1"
                            fill="#09090b"
                          />
                        ) : null
                      )
                    )}
                  </svg>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={shareModalUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-3 py-2 font-mono text-[11px] text-zinc-300 focus:outline-none"
                />
                <button
                  onClick={() => {
                    void navigator.clipboard?.writeText(shareModalUrl);
                    setCopiedShare(true);
                    window.setTimeout(() => setCopiedShare(false), 1600);
                  }}
                  className="flex items-center gap-1 rounded-lg bg-amber-400 px-3 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 cursor-pointer shrink-0"
                >
                  {copiedShare ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedShare ? 'Copied' : 'Copy'}
                </button>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
                <span className="font-mono text-[11px] text-zinc-500">
                  {noteName(rootPc, preferFlats)} {currentScale.name} • {bpm} BPM
                </span>
                <button
                  onClick={() => {
                    setShareModalUrl(null);
                    window.setTimeout(() => window.print(), 80);
                  }}
                  className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5 text-sky-400" /> Print / Save PDF
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Cross-room handoff toast */}
      {handoffToast && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-[70] -translate-x-1/2 rounded-xl border border-amber-400/40 bg-[#121216]/95 px-4 py-2.5 text-xs font-semibold text-amber-200 shadow-2xl backdrop-blur"
        >
          {handoffToast}
        </div>
      )}

      {/* MIDI Learn Modal */}
      {midiLearnOpen && <MidiLearnModal open={midiLearnOpen} onClose={() => setMidiLearnOpen(false)} />}

      {/* Slide-Over Rig & Audio Drawer */}
      {rigDrawerOpen && (
        <div
          className="no-print fixed inset-0 z-[55] flex justify-end bg-black/60 backdrop-blur-xs"
          onMouseDown={() => setRigDrawerOpen(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Rig and Audio Settings"
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-sm h-full overflow-y-auto border-l border-white/[0.07] bg-[#101218] p-5 shadow-2xl space-y-5"
          >
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
              <div>
                <h2 className="font-display text-sm font-bold text-[#f4f4f6]">Rig &amp; Audio Studio</h2>
                <p className="text-[11px] text-[#64748b]">Hardware, neck ergonomics, tone &amp; project bundle</p>
              </div>
              <button
                type="button"
                aria-label="Close Rig drawer"
                onClick={() => setRigDrawerOpen(false)}
                className="rounded-lg p-1.5 text-[#9ca3af] hover:bg-[#171a23] hover:text-[#f4f4f6] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Audio & Tone */}
            <div className="space-y-3">
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#64748b]">Audio &amp; Amp</div>
              <div className="space-y-2.5">
                <label className="block text-xs text-[#9ca3af]">
                  Guitar Tone
                  <select
                    value={guitarTone}
                    onChange={(e) => {
                      const t = e.target.value as GuitarTone;
                      setGuitarTone(t);
                      audioEngine.setGuitarTone(t);
                    }}
                    className="mt-1 w-full rounded-lg border border-white/[0.07] bg-[#171a23] px-3 py-2 text-xs text-[#f4f4f6] focus:outline-none cursor-pointer"
                  >
                    <option value="acoustic">Acoustic Steel</option>
                    <option value="clean">Clean Electric</option>
                    <option value="warm">Warm Jazz</option>
                    <option value="crunch">Crunch Lead</option>
                  </select>
                </label>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs text-[#9ca3af]">
                    <span>Studio Reverb Mix</span>
                    <span className="font-mono tabular-nums text-[#f5b942]">{Math.round(reverbMix * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={reverbMix}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setReverbMix(v);
                      audioEngine.setReverbMix(v);
                    }}
                    className="w-full accent-[#f5b942]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs text-[#9ca3af]">
                    <span className="flex items-center gap-1.5"><Volume2 className="h-3.5 w-3.5" /> Master Volume</span>
                    <span className="font-mono tabular-nums text-[#f4f4f6]">{Math.round(masterVol * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Master volume"
                    min={0}
                    max={1}
                    step={0.05}
                    value={masterVol}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setMasterVol(v);
                      audioEngine.setMasterVolume(v);
                    }}
                    className="w-full accent-[#f5b942]"
                  />
                </div>

                <button
                  type="button"
                  aria-pressed={droneActive}
                  onClick={handleToggleDrone}
                  className={`w-full rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer transition ${
                    droneActive
                      ? 'border-[#f5b942]/50 bg-[#f5b942]/15 text-[#f5b942]'
                      : 'border-white/[0.07] bg-[#171a23] text-[#9ca3af] hover:text-[#f4f4f6]'
                  }`}
                >
                  Modal Drone ({noteName(rootPc, preferFlats)} + 5th) — {droneActive ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            {/* Neck & Luthier Setup */}
            <div className="space-y-3 border-t border-white/[0.07] pt-4">
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#64748b]">Neck &amp; Luthier</div>
              <label className="block text-xs text-[#9ca3af]">
                Capo Position
                <select
                  aria-label="Global capo"
                  value={capo}
                  onChange={(e) => setCapo(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-white/[0.07] bg-[#171a23] px-3 py-2 text-xs text-[#f5b942] focus:outline-none cursor-pointer"
                >
                  {Array.from({ length: 13 }, (_, fret) => (
                    <option key={fret} value={fret}>
                      {fret === 0 ? 'No Capo' : `Capo Fret ${fret}`}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={leftHanded}
                  onClick={() => setLeftHanded((v) => !v)}
                  className={`rounded-lg border px-3 py-2 text-xs cursor-pointer ${
                    leftHanded
                      ? 'border-[#f5b942]/50 bg-[#f5b942]/15 text-[#f5b942]'
                      : 'border-white/[0.07] bg-[#171a23] text-[#9ca3af] hover:text-[#f4f4f6]'
                  }`}
                >
                  {leftHanded ? 'Left-Handed' : 'Right-Handed'}
                </button>
                <button
                  type="button"
                  aria-pressed={stringOrientationFlip}
                  onClick={() => setStringOrientationFlip((v) => !v)}
                  className={`rounded-lg border px-3 py-2 text-xs cursor-pointer ${
                    stringOrientationFlip
                      ? 'border-[#f5b942]/50 bg-[#f5b942]/15 text-[#f5b942]'
                      : 'border-white/[0.07] bg-[#171a23] text-[#9ca3af] hover:text-[#f4f4f6]'
                  }`}
                >
                  {stringOrientationFlip ? 'Low Strings Top' : 'High Strings Top'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-[#9ca3af]">
                  Fretboard Wood
                  <select
                    value={fretboardFinish}
                    onChange={(e) => {
                      const f = e.target.value as FretboardFinishId;
                      setFretboardFinish(f);
                      writeStoredObject('fretlab_fretboard_finish', { finish: f, inlay: fretInlay });
                    }}
                    className="mt-1 w-full rounded-lg border border-white/[0.07] bg-[#171a23] px-2.5 py-2 text-xs text-[#f4f4f6] cursor-pointer"
                  >
                    <option value="obsidian">Obsidian</option>
                    <option value="ebony">Ebony</option>
                    <option value="rosewood">Rosewood</option>
                    <option value="maple">Roasted Maple</option>
                  </select>
                </label>
                <label className="text-xs text-[#9ca3af]">
                  Inlay Style
                  <select
                    value={fretInlay}
                    onChange={(e) => {
                      const inlay = e.target.value as FretboardInlayStyle;
                      setFretInlay(inlay);
                      writeStoredObject('fretlab_fretboard_finish', { finish: fretboardFinish, inlay });
                    }}
                    className="mt-1 w-full rounded-lg border border-white/[0.07] bg-[#171a23] px-2.5 py-2 text-xs text-[#f4f4f6] cursor-pointer"
                  >
                    <option value="dots">Dots</option>
                    <option value="trapezoids">Trapezoids</option>
                    <option value="sharkfins">Sharkfins</option>
                  </select>
                </label>
              </div>
            </div>

            {/* Hardware, Share & Bundle */}
            <div className="space-y-2.5 border-t border-white/[0.07] pt-4">
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#64748b]">MIDI, Share &amp; Project</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRigDrawerOpen(false);
                    setMidiLearnOpen(true);
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#171a23] px-3 py-2 text-xs text-[#f4f4f6] hover:bg-[#1e222e] cursor-pointer"
                >
                  <Plug className="h-3.5 w-3.5 text-[#10b981]" /> MIDI Learn
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRigDrawerOpen(false);
                    window.print();
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#171a23] px-3 py-2 text-xs text-[#f4f4f6] hover:bg-[#1e222e] cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5 text-[#9ca3af]" /> Print PDF
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const payload = btoa(
                    encodeURIComponent(
                      JSON.stringify({
                        r: rootPc,
                        s: scaleId,
                        t: selectedTuningId,
                        b: bpm,
                        c: bars.map((x) => x.chord),
                      })
                    )
                  );
                  const nextUrl = `${window.location.origin}${window.location.pathname}#jam=${payload}`;
                  window.history.replaceState(null, '', `#jam=${payload}`);
                  void navigator.clipboard?.writeText(nextUrl);
                  setCopiedShare(true);
                  window.setTimeout(() => setCopiedShare(false), 1600);
                  setRigDrawerOpen(false);
                  setShareModalUrl(nextUrl);
                }}
                className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-[#f5b942] px-3 py-2 text-xs font-semibold text-[#08090c] hover:bg-amber-300 cursor-pointer"
              >
                <Share2 className="h-3.5 w-3.5" /> Share Offline QR Code &amp; Link
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => projectInputRef.current?.click()}
                  className="rounded-lg border border-white/[0.07] bg-[#171a23] px-3 py-2 text-xs text-[#9ca3af] hover:text-[#f4f4f6] cursor-pointer"
                >
                  Import .fretlab.json
                </button>
                <button
                  type="button"
                  onClick={handleExportProject}
                  className="rounded-lg border border-white/[0.07] bg-[#171a23] px-3 py-2 text-xs text-[#9ca3af] hover:text-[#f4f4f6] cursor-pointer"
                >
                  Export .fretlab.json
                </button>
              </div>
              <input
                ref={projectInputRef}
                type="file"
                accept=".json,.fretlab.json,application/json"
                className="hidden"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  if (file) void handleImportProject(file);
                  event.currentTarget.value = '';
                }}
              />
            </div>
          </aside>
        </div>
      )}

      {/* Keyboard Shortcuts Cheat Sheet */}
      {shortcutsOpen && <ShortcutsCheatSheet open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />}

      {/* Stage / Focus Mode */}
      {stageModeOpen && (
        <StageMode
          stringsMidi={stringsMidi}
          activeChord={activeChord}
          nextChord={nextChord}
          bpm={bpm}
          onClose={() => setStageModeOpen(false)}
        />
      )}
    </div>
  );
}

export default App;

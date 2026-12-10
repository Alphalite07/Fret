import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Clock,
  FileMusic,
  Guitar,
  Layers,
  Radio,
  Search,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type {
  CagedAutoMode,
  CagedShapeName,
  ProgressionBar,
  TuningPreset,
} from './engine/theory';
import {
  INTERVAL_NAMES,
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
import { audioEngine } from './engine/audioEngine';
import type { GuitarTone } from './engine/audioEngine';
import { Fretboard } from './components/Fretboard';
import type { FretboardViewMode } from './components/Fretboard';
import { BackingStudio } from './components/BackingStudio';
import { TheoryLab } from './components/TheoryLab';
import { TunerPanel } from './components/TunerPanel';
import { GuidePanel } from './components/GuidePanel';
import { ScaleFinderMachine } from './components/ScaleFinderMachine';
import { SongMaker } from './components/SongMaker';

type MainTab = 'jam' | 'song' | 'finder' | 'theory' | 'tuner';

export function App() {
  const [mainTab, setMainTab] = useState<MainTab>('jam');

  // Scale & Root State
  const [rootPc, setRootPc] = useState<number>(4); // E
  const [scaleId, setScaleId] = useState<string>('minor-pentatonic');

  // Tuning & Capo State
  const [selectedTuningId, setSelectedTuningId] = useState<string>('standard');
  const [stringsMidi, setStringsMidi] = useState<number[]>(TUNING_PRESETS[0].stringsMidi);
  const [capo, setCapo] = useState<number>(0);

  // Fretboard CAGED & View State
  const [viewMode, setViewMode] = useState<FretboardViewMode>('caged');
  const [selectedCagedIndex, setSelectedCagedIndex] = useState<number>(1);
  const [cagedAutoMode, setCagedAutoMode] = useState<CagedAutoMode>('chord-nearest');
  const [preferredCagedShape, setPreferredCagedShape] = useState<CagedShapeName>('E');
  const [showChordSkeleton, setShowChordSkeleton] = useState<boolean>(true);

  // Backing Track & Audio State
  const defaultPreset = PROGRESSION_PRESETS[0];
  const [bars, setBars] = useState<ProgressionBar[]>(() =>
    defaultPreset.bars.map((b, idx) => ({
      id: `init-${idx}`,
      chord: b.chord,
      beats: b.beats,
    }))
  );
  const [activeBarIndex, setActiveBarIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [bpm, setBpm] = useState<number>(defaultPreset.bpm);
  const [masterVol, setMasterVol] = useState<number>(0.8);
  const [guitarTone, setGuitarTone] = useState<GuitarTone>('clean');
  const [droneActive, setDroneActive] = useState<boolean>(false);

  // Practice Timer (seconds)
  const [practiceSeconds, setPracticeSeconds] = useState<number>(0);

  // Live Chord Override when Song Maker is playing a full song
  const [songLiveState, setSongLiveState] = useState<{
    chord: string | null;
    nextChord: string | null;
    barIdx: number;
  }>({ chord: null, nextChord: null, barIdx: 0 });

  useEffect(() => {
    const id = window.setInterval(() => {
      setPracticeSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const currentScale = useMemo(
    () => SCALES.find((s) => s.id === scaleId) ?? SCALES[0],
    [scaleId]
  );

  const preferFlats = shouldUseFlats(rootPc, currentScale.isMinorFeel);
  const notePalette = preferFlats ? NOTES_FLAT : NOTES_SHARP;

  const activeBar = bars[activeBarIndex % Math.max(1, bars.length)];
  const nextBar = bars[(activeBarIndex + 1) % Math.max(1, bars.length)];
  const activeChordSymbol = songLiveState.chord ?? activeBar?.chord ?? null;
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
    () => getCagedWindows(rootPc, stringsMidi, 22, currentScale.isMinorFeel),
    [rootPc, stringsMidi, currentScale.isMinorFeel]
  );

  // Keep drone updated when root changes if drone is active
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
    setSelectedTuningId('custom');
    setStringsMidi(nextMidi);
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
    setMainTab('jam');
  };

  // Global keyboard shortcuts (ignore when typing in inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        audioEngine.ensureContext();
        setIsPlaying((p) => !p);
      } else if (e.key === '[') {
        setSelectedCagedIndex((prev) => (prev - 1 + Math.max(1, cagedWindows.length)) % Math.max(1, cagedWindows.length));
      } else if (e.key === ']') {
        setSelectedCagedIndex((prev) => (prev + 1) % Math.max(1, cagedWindows.length));
      } else if (e.key === 'ArrowLeft') {
        setActiveBarIndex((prev) => (prev - 1 + Math.max(1, bars.length)) % Math.max(1, bars.length));
      } else if (e.key === 'ArrowRight') {
        setActiveBarIndex((prev) => (prev + 1) % Math.max(1, bars.length));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cagedWindows.length, bars.length]);

  const formattedTime = `${String(Math.floor(practiceSeconds / 60)).padStart(2, '0')}:${String(
    practiceSeconds % 60
  ).padStart(2, '0')}`;

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col">
      {/* Minimalist Studio Header */}
      <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#09090b]/90 backdrop-blur-md">
        <div className="mx-auto max-w-[1440px] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-100 text-zinc-950">
                <Guitar className="h-4 w-4" />
              </div>
              <div className="font-display text-sm font-bold tracking-tight text-white">
                FretLab
              </div>
            </div>

            <nav className="flex items-center gap-1 rounded-lg bg-zinc-950 p-0.5 border border-white/[0.06]">
              {(
                [
                  { id: 'jam', label: 'Play & Jam', icon: Layers },
                  { id: 'song', label: 'Song Maker', icon: FileMusic },
                  { id: 'finder', label: 'Find Scale & Key', icon: Search },
                  { id: 'theory', label: 'Theory & Ear', icon: BookOpen },
                  { id: 'tuner', label: 'Tuner & Guide', icon: Radio },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setMainTab(tab.id)}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition cursor-pointer ${
                      mainTab === tab.id
                        ? 'bg-zinc-100 text-zinc-950 font-semibold'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right Studio Utility Strip */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Guitar Tone */}
            <select
              value={guitarTone}
              onChange={(e) => {
                const t = e.target.value as GuitarTone;
                setGuitarTone(t);
                audioEngine.setGuitarTone(t);
              }}
              title="Fretboard Amp Tone"
              className="rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1 text-xs text-zinc-300 focus:outline-none cursor-pointer"
            >
              <option value="clean">Tone: Clean</option>
              <option value="warm">Tone: Warm Jazz</option>
              <option value="crunch">Tone: Crunch</option>
              <option value="lead">Tone: Lead OD</option>
            </select>

            {/* Root Drone Toggle */}
            <button
              onClick={handleToggleDrone}
              title="Sustained Root + 5th drone for modal soloing"
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                droneActive
                  ? 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                  : 'border-white/[0.08] bg-zinc-950 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Drone {droneActive ? `(${noteName(rootPc, preferFlats)})` : ''}
            </button>

            {/* Tuning Selector */}
            <select
              value={selectedTuningId}
              onChange={(e) => {
                const found = TUNING_PRESETS.find((t) => t.id === e.target.value);
                if (found) handleSelectTuningPreset(found);
              }}
              className="rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1 text-xs text-zinc-300 focus:outline-none cursor-pointer max-w-[180px]"
            >
              {TUNING_PRESETS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
              {selectedTuningId === 'custom' && <option value="custom">Custom Tuning</option>}
            </select>

            {/* Master Volume */}
            <div className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1">
              <Volume2 className="h-3.5 w-3.5 text-zinc-400" />
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={masterVol}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setMasterVol(v);
                  audioEngine.setMasterVolume(v);
                }}
                className="w-14 accent-zinc-200"
              />
            </div>

            {/* Session Timer */}
            <div
              title="Practice session timer"
              className="hidden md:flex items-center gap-1 rounded-lg border border-white/[0.06] bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-500"
            >
              <Clock className="h-3 w-3" />
              {formattedTime}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-4 space-y-4">
        {/* Global Key & Scale Selector */}
        {(mainTab === 'jam' || mainTab === 'song' || mainTab === 'theory') && (
          <section className="rounded-2xl border border-white/[0.08] bg-[#111115] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            {/* 12 Root Pills */}
            <div className="flex flex-wrap items-center gap-1">
              {notePalette.map((label, pc) => (
                <button
                  key={pc}
                  onClick={() => setRootPc(pc)}
                  className={`h-7 min-w-[32px] rounded-md px-2 font-mono text-xs font-semibold transition cursor-pointer ${
                    mod12(rootPc) === pc
                      ? 'bg-amber-400 text-zinc-950 font-bold'
                      : 'bg-zinc-950 text-zinc-400 border border-white/[0.06] hover:text-zinc-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Scale Dropdown + Live Note Formula */}
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={scaleId}
                onChange={(e) => setScaleId(e.target.value)}
                className="rounded-lg border border-white/[0.08] bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-zinc-100 focus:border-amber-500/60 focus:outline-none cursor-pointer"
              >
                {(['Pentatonic & Blues', 'Major & Modes', 'Minor & Melodic', 'Exotic & Jazz'] as const).map(
                  (cat) => (
                    <optgroup key={cat} label={cat}>
                      {SCALES.filter((s) => s.category === cat).map((s) => (
                        <option key={s.id} value={s.id}>
                          {noteName(rootPc, preferFlats)} {s.name}
                        </option>
                      ))}
                    </optgroup>
                  )
                )}
              </select>

              <div className="flex items-center gap-1 rounded-lg border border-white/[0.06] bg-zinc-950 px-2.5 py-1 font-mono text-xs">
                {currentScale.intervals.map((iv) => (
                  <span
                    key={iv}
                    title={`Interval ${INTERVAL_NAMES[iv]}`}
                    className={`px-1 ${
                      iv === 0
                        ? 'text-amber-400 font-bold'
                        : currentScale.characteristicIntervals.includes(iv)
                          ? 'text-violet-400 font-semibold'
                          : 'text-zinc-400'
                    }`}
                  >
                    {noteName(rootPc + iv, preferFlats)}
                  </span>
                ))}
              </div>

              <span className="hidden xl:inline-flex items-center gap-1 text-[11px] text-zinc-500">
                <Sparkles className="h-3 w-3 text-amber-400" />
                {currentScale.vibe}
              </span>
            </div>
          </section>
        )}

        {/* Interactive Fretboard */}
        {(mainTab === 'jam' || mainTab === 'song' || mainTab === 'theory') && (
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
          />
        )}

        {/* Active Tab Workspace */}
        {mainTab === 'jam' && (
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
            onAdvanceCagedIfEnabled={handleAdvanceCagedIfEnabled}
          />
        )}

        {mainTab === 'song' && (
          <SongMaker
            bpm={bpm}
            onChangeBpm={setBpm}
            onSyncLiveChord={(chord, nextChordSym, barIdx) =>
              setSongLiveState({ chord, nextChord: nextChordSym, barIdx })
            }
            onSendSectionToJam={(sectionBars, r, sId) => {
              setBars(sectionBars);
              setActiveBarIndex(0);
              handleSelectScaleAndRoot(r, sId);
              setMainTab('jam');
            }}
            onApplyScale={handleSelectScaleAndRoot}
          />
        )}

        {mainTab === 'finder' && (
          <ScaleFinderMachine
            stringsMidi={stringsMidi}
            rootPc={rootPc}
            onApplyScale={(r, sId) => {
              handleSelectScaleAndRoot(r, sId);
              setMainTab('jam');
            }}
          />
        )}

        {mainTab === 'theory' && (
          <TheoryLab
            rootPc={rootPc}
            scale={currentScale}
            stringsMidi={stringsMidi}
            onSelectRootAndScale={handleSelectScaleAndRoot}
            onJumpToCagedShape={handleJumpToCagedShape}
            droneActive={droneActive}
            onToggleDrone={handleToggleDrone}
          />
        )}

        {mainTab === 'tuner' && (
          <div className="space-y-4">
            <TunerPanel
              selectedTuningId={selectedTuningId}
              stringsMidi={stringsMidi}
              onSelectTuningPreset={handleSelectTuningPreset}
              onChangeCustomStrings={handleChangeCustomStrings}
            />
            <GuidePanel />
          </div>
        )}
      </main>

      {/* Subtle Footer with Keyboard Shortcuts */}
      <footer className="border-t border-white/[0.05] py-2.5 px-4 text-center text-[11px] text-zinc-600">
        Shortcuts: <span className="font-mono text-zinc-500">Space</span> Play/Stop ·{' '}
        <span className="font-mono text-zinc-500">[ / ]</span> CAGED Prev/Next ·{' '}
        <span className="font-mono text-zinc-500">← / →</span> Chord Bar Prev/Next
      </footer>
    </div>
  );
}

export default App;

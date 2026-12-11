import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookmarkPlus,
  Download,
  Drum,
  Lightbulb,
  MessageSquare,
  Pause,
  Play,
  Plus,
  Trash2,
  TrendingUp,
  Volume2,
  Wand2,
} from 'lucide-react';
import type {
  ProgressionBar,
  ProgressionPreset,
  ReharmStyle,
  ScaleDefinition,
} from '../engine/theory';
import {
  PROGRESSION_PRESETS,
  analyzeProgressionForScales,
  generateLickInWindow,
  getRomanForChord,
  mod12,
  parseChordSymbol,
  reharmonizeProgression,
} from '../engine/theory';
import { DRUM_GROOVES, audioEngine } from '../engine/audioEngine';
import type { BassVoice, ChordVoice, DrumGroove } from '../engine/audioEngine';
import { renderSongToWavBlob } from '../engine/wavExport';
import { isRecordValue, readStoredArray, writeStoredArray } from '../engine/storage';
import { startLookaheadScheduler } from '../engine/lookaheadScheduler';

interface BackingStudioProps {
  bars: ProgressionBar[];
  onChangeBars: (bars: ProgressionBar[]) => void;
  activeBarIndex: number;
  onChangeActiveBarIndex: (idx: number) => void;
  isPlaying: boolean;
  onChangeIsPlaying: (playing: boolean) => void;
  bpm: number;
  onChangeBpm: (bpm: number) => void;
  onSelectScaleAndRoot: (rootPc: number, scaleId: string) => void;
  currentScale: ScaleDefinition;
  currentRootPc: number;
  stringsMidi: number[];
  capo: number;
  onAdvanceCagedIfEnabled: () => void;
}

export const BackingStudio: React.FC<BackingStudioProps> = ({
  bars,
  onChangeBars,
  activeBarIndex,
  onChangeActiveBarIndex,
  isPlaying,
  onChangeIsPlaying,
  bpm,
  onChangeBpm,
  onSelectScaleAndRoot,
  currentScale,
  currentRootPc,
  stringsMidi,
  capo,
  onAdvanceCagedIfEnabled,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>('black-pj');
  const [selectedGrooveId, setSelectedGrooveId] = useState<string>('rock-ballad');
  const [customGroove, setCustomGroove] = useState<DrumGroove>(() => ({
    ...DRUM_GROOVES[0],
    kick: [...DRUM_GROOVES[0].kick],
    snare: [...DRUM_GROOVES[0].snare],
    hat: [...DRUM_GROOVES[0].hat],
  }));

  const [drumVol, setDrumVol] = useState(0.75);
  const [bassVol, setBassVol] = useState(0.65);
  const [compVol, setCompVol] = useState(0.6);
  const [metroVol, setMetroVol] = useState(0.0);
  const [muteDrums, setMuteDrums] = useState(false);
  const [muteBass, setMuteBass] = useState(false);
  const [muteComp, setMuteComp] = useState(false);

  const [showRoman, setShowRoman] = useState(true);
  const [countInEnabled, setCountInEnabled] = useState(false);
  const [countInBeat, setCountInBeat] = useState<number | null>(null);
  const [speedTrainer, setSpeedTrainer] = useState(false);
  const [timeSigBeats, setTimeSigBeats] = useState<number>(4);
  const [swingPct, setSwingPct] = useState<number>(0);
  const [tradingMode, setTradingMode] = useState<boolean>(false);
  const [tradingTurn, setTradingTurn] = useState<'listen' | 'solo'>('listen');
  const [tradingBarsRemaining, setTradingBarsRemaining] = useState(4);
  const [renderingWav, setRenderingWav] = useState<boolean>(false);
  const [chordVoice, setChordVoice] = useState<ChordVoice>('clean-elec');
  const [bassVoice, setBassVoice] = useState<BassVoice>('finger');

  const [currentStep, setCurrentStep] = useState(0);
  const [currentBeat, setCurrentBeat] = useState(0);
  const [newChordInput, setNewChordInput] = useState('Am7');
  const [quickProgressText, setQuickProgressText] = useState('');
  const [savedJams, setSavedJams] = useState<ProgressionPreset[]>(() =>
    readStoredArray('fretlab_saved_jams', (value): value is ProgressionPreset =>
      isRecordValue(value) && typeof value.id === 'string' && typeof value.title === 'string' &&
      typeof value.bpm === 'number' && Array.isArray(value.bars) &&
      value.bars.every((bar) => isRecordValue(bar) && typeof bar.chord === 'string' && typeof bar.beats === 'number')
    )
  );
  const tapTimesRef = useRef<number[]>([]);

  const stateRef = useRef({
    bars,
    bpm,
    customGroove,
    drumVol,
    bassVol,
    compVol,
    metroVol,
    muteDrums,
    muteBass,
    muteComp,
    speedTrainer,
    timeSigBeats,
    swingPct,
    tradingMode,
    currentRootPc,
    currentScale,
    stringsMidi,
    capo,
  });
  const barIdxRef = useRef(activeBarIndex);
  const onAdvanceCagedRef = useRef(onAdvanceCagedIfEnabled);
  const onChangeBpmRef = useRef(onChangeBpm);

  useEffect(() => {
    stateRef.current = {
      bars,
      bpm,
      customGroove,
      drumVol,
      bassVol,
      compVol,
      metroVol,
      muteDrums,
      muteBass,
      muteComp,
      speedTrainer,
      timeSigBeats,
      swingPct,
      tradingMode,
      currentRootPc,
      currentScale,
      stringsMidi,
      capo,
    };
  }, [
    bars,
    bpm,
    customGroove,
    drumVol,
    bassVol,
    compVol,
    metroVol,
    muteDrums,
    muteBass,
    muteComp,
    speedTrainer,
    timeSigBeats,
    swingPct,
    tradingMode,
    currentRootPc,
    currentScale,
    stringsMidi,
    capo,
  ]);

  useEffect(() => {
    barIdxRef.current = activeBarIndex;
  }, [activeBarIndex]);

  useEffect(() => {
    onAdvanceCagedRef.current = onAdvanceCagedIfEnabled;
  }, [onAdvanceCagedIfEnabled]);

  useEffect(() => {
    onChangeBpmRef.current = onChangeBpm;
  }, [onChangeBpm]);

  const handleSelectGroove = (id: string) => {
    setSelectedGrooveId(id);
    const found = DRUM_GROOVES.find((g) => g.id === id);
    if (found) {
      setCustomGroove({
        ...found,
        kick: [...found.kick],
        snare: [...found.snare],
        hat: [...found.hat],
      });
    }
  };

  const handleLoadPreset = (preset: ProgressionPreset) => {
    setSelectedPresetId(preset.id);
    onChangeBars(
      preset.bars.map((b, idx) => ({
        id: `${preset.id}-${idx}-${Date.now()}`,
        chord: b.chord,
        beats: b.beats,
      }))
    );
    onChangeBpm(preset.bpm);
    handleSelectGroove(preset.grooveId);
    onSelectScaleAndRoot(preset.suggestedRoot, preset.suggestedScaleId);
    onChangeActiveBarIndex(0);
    setCurrentStep(0);
  };

  const handleTogglePlay = () => {
    audioEngine.ensureContext();
    if (isPlaying) {
      setCountInBeat(null);
      onChangeIsPlaying(false);
      return;
    }
    if (countInEnabled) {
      const beatMs = (60 / bpm) * 1000;
      setCountInBeat(1);
      const startAt = audioEngine.ensureContext().currentTime + 0.03;
      audioEngine.playMetronomeClick(true, 0.75, startAt);
      for (let b = 2; b <= 4; b++) {
        window.setTimeout(() => {
          setCountInBeat(b);
        }, (b - 1) * beatMs);
        audioEngine.playMetronomeClick(false, 0.55, startAt + (b - 1) * beatMs / 1000);
      }
      window.setTimeout(() => {
        setCountInBeat(null);
        onChangeIsPlaying(true);
      }, 4 * beatMs);
    } else {
      onChangeIsPlaying(true);
    }
  };

  // Web Audio lookahead scheduler
  useEffect(() => {
    if (!isPlaying) return;

    const ctx = audioEngine.ensureContext();
    let stepIndex = 0;
    let localBarIndex = barIdxRef.current % Math.max(1, stateRef.current.bars.length);
    let tradeBarIndex = 0;
    let nextNoteTime = ctx.currentTime + 0.05;

    const pendingVisuals: {
      at: number;
      bar: number;
      step: number;
      beat: number;
      ai: boolean;
      newBar: boolean;
      completedLoop: boolean;
      tradingBarsRemaining: number;
    }[] = [];
    const stopScheduler = startLookaheadScheduler(ctx, (horizon) => {
      const {
        bars: curBars,
        bpm: curBpm,
        customGroove: groove,
        drumVol: dVol,
        bassVol: bVol,
        compVol: cVol,
        metroVol: mVol,
        muteDrums: mD,
        muteBass: mB,
        muteComp: mC,
        speedTrainer: sTrainer,
        timeSigBeats: sigBeats,
        swingPct: swPct,
        tradingMode: tMode,
        currentRootPc: cRoot,
        currentScale: cScale,
        stringsMidi: curStr,
        capo: curCapo,
      } = stateRef.current;

      if (curBars.length === 0) return;

      const stepsPerBeat = groove.stepsPerBar / 4;
      const stepDurationSec = 60 / curBpm / stepsPerBeat;

      while (nextNoteTime < horizon) {
        const activeBar = curBars[localBarIndex % curBars.length];
        const effectiveBeats = sigBeats === 4 ? activeBar.beats : sigBeats;
        const totalStepsInBar = Math.max(1, Math.round(effectiveBeats * stepsPerBeat));
        const gIdx = stepIndex % groove.stepsPerBar;
        const swingDelay = stepIndex % 2 === 1 ? stepDurationSec * (swPct / 100) * 0.6 : 0;
        const hitTime = nextNoteTime + swingDelay;

        if (!mD && dVol > 0) {
          if (groove.kick[gIdx] > 0) audioEngine.playDrumHit('kick', groove.kick[gIdx], dVol, hitTime);
          if (groove.snare[gIdx] > 0) audioEngine.playDrumHit('snare', groove.snare[gIdx], dVol, hitTime);
          if (groove.hat[gIdx] > 0) audioEngine.playDrumHit('hat', groove.hat[gIdx], dVol, hitTime);
          if (groove.openHat && groove.openHat[gIdx] > 0) {
            audioEngine.playDrumHit('openhat', groove.openHat[gIdx], dVol, hitTime);
          }
        }

        const isBeatStart = stepIndex % stepsPerBeat === 0;
        if (isBeatStart && mVol > 0) {
          const beatNum = Math.floor(stepIndex / stepsPerBeat);
          audioEngine.playMetronomeClick(beatNum === 0, mVol, nextNoteTime);
        }

        if (!mC && cVol > 0) {
          if (stepIndex === 0) {
            const durSec = effectiveBeats * (60 / curBpm);
            audioEngine.playChordComp(activeBar.chord, durSec, cVol, groove.compStyle, nextNoteTime);
          } else if (
            (groove.compStyle === 'chop' || groove.compStyle === 'strum') &&
            stepIndex === Math.floor(totalStepsInBar / 2) &&
            effectiveBeats >= 4
          ) {
            const durSec = (effectiveBeats / 2) * (60 / curBpm);
            audioEngine.playChordComp(activeBar.chord, durSec, cVol * 0.78, groove.compStyle, nextNoteTime);
          }
        }

        // Alternate four-bar user and band turns independently of progression length.
        const isAiTurn = Math.floor(tradeBarIndex / 4) % 2 === 1;
        if (tMode && stepIndex === 0 && isAiTurn) {
          const parsedCh = parseChordSymbol(activeBar.chord);
          const phrase = generateLickInWindow(
            cRoot,
            cScale,
            curStr.map((midi) => midi + curCapo),
            4,
            9,
            'pentatonic-run',
            parsedCh,
            localBarIndex
          );
          const eighthDur = 60 / curBpm / 2;
          phrase.slice(0, Math.min(6, effectiveBeats * 2)).forEach((st, pIdx) => {
            const hit = st.hits[0];
            if (hit) {
              audioEngine.playGuitarNote(hit.midi, eighthDur * 1.4, 0.32, nextNoteTime + pIdx * eighthDur);
            }
          });
        }

        if (!mB && bVol > 0) {
          const bToken = groove.bassPattern[gIdx % groove.bassPattern.length];
          if (bToken !== '-') {
            const parsed = parseChordSymbol(activeBar.chord);
            if (parsed) {
              const bassRoot = 36 + mod12(parsed.bassPc);
              let offset = 0;
              if (bToken === '5') offset = 7;
              else if (bToken === '8') offset = 12;
              else if (bToken === '3') offset = parsed.intervals.includes(3) ? 3 : 4;
              audioEngine.playBassNote(bassRoot + offset, stepDurationSec * 1.4, bVol, hitTime);
            }
          }
        }

        const uiBar = localBarIndex % curBars.length;
        const uiStep = gIdx;
        const uiBeat = Math.floor(stepIndex / stepsPerBeat);
        const isNewBar = stepIndex === 0;
        const completedLoop = isNewBar && localBarIndex === 0 && sTrainer;
        const tradingBarsRemaining = 4 - (tradeBarIndex % 4);
        pendingVisuals.push({
          at: nextNoteTime,
          bar: uiBar,
          step: uiStep,
          beat: uiBeat,
          ai: isAiTurn,
          newBar: isNewBar,
          completedLoop,
          tradingBarsRemaining,
        });

        nextNoteTime += stepDurationSec;
        stepIndex++;
        if (stepIndex >= totalStepsInBar) {
          stepIndex = 0;
          tradeBarIndex++;
          localBarIndex = (localBarIndex + 1) % curBars.length;
        }
      }
    }, (audioTime) => {
      while (pendingVisuals.length && pendingVisuals[0].at <= audioTime + 0.015) {
        const visual = pendingVisuals.shift()!;
        onChangeActiveBarIndex(visual.bar);
        setCurrentStep(visual.step);
        setCurrentBeat(visual.beat);
        if (stateRef.current.tradingMode && visual.newBar) {
          setTradingTurn(visual.ai ? 'listen' : 'solo');
          setTradingBarsRemaining(visual.tradingBarsRemaining);
        }
        if (visual.newBar) onAdvanceCagedRef.current();
        if (visual.completedLoop) onChangeBpmRef.current(Math.min(200, stateRef.current.bpm + 2));
      }
    });

    return stopScheduler;
  }, [isPlaying, onChangeActiveBarIndex]);

  const handleTapTempo = () => {
    const now = performance.now();
    const taps = tapTimesRef.current.filter((t) => now - t < 2500);
    taps.push(now);
    tapTimesRef.current = taps;
    if (taps.length >= 2) {
      const diffs = taps.slice(1).map((t, i) => t - taps[i]);
      const avg = diffs.reduce((a, b) => a + b, 0) / diffs.length;
      onChangeBpm(Math.max(40, Math.min(220, Math.round(60000 / avg))));
    }
  };

  const scaleMatches = useMemo(() => analyzeProgressionForScales(bars.map((b) => b.chord)), [bars]);
  const allPresets = useMemo(() => [...savedJams, ...PROGRESSION_PRESETS], [savedJams]);
  const activePreset = allPresets.find((p) => p.id === selectedPresetId);

  const handleSaveCurrentJam = () => {
    if (bars.length === 0) return;
    const label = bars.map((b) => b.chord).slice(0, 4).join(' - ');
    const nextPreset: ProgressionPreset = {
      id: `custom-${Date.now()}`,
      title: `Saved: ${label}`,
      subtitle: `${bpm} BPM`,
      genre: 'Custom',
      bpm,
      grooveId: selectedGrooveId,
      suggestedRoot: currentRootPc,
      suggestedScaleId: currentScale.id,
      bars: bars.map((b) => ({ chord: b.chord, beats: b.beats })),
      theoryNotes: `Custom saved jam in ${bpm} BPM.`,
    };
    const nextList = [nextPreset, ...savedJams].slice(0, 12);
    setSavedJams(nextList);
    setSelectedPresetId(nextPreset.id);
    try {
      writeStoredArray('fretlab_saved_jams', nextList);
    } catch {
      // ignore quota errors
    }
  };

  const handleAddBar = () => {
    const clean = newChordInput.trim();
    if (!clean || !parseChordSymbol(clean)) return;
    onChangeBars([...bars, { id: `bar-${Date.now()}`, chord: clean, beats: 4 }]);
  };

  const handleParseQuickProgression = () => {
    const tokens = quickProgressText
      .split(/[\s,|→-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && parseChordSymbol(t) !== null);
    if (tokens.length === 0) return;
    onChangeBars(tokens.map((chord, idx) => ({ id: `qp-${idx}-${Date.now()}`, chord, beats: 4 })));
    onChangeActiveBarIndex(0);
    setQuickProgressText('');
  };

  const toggleDrumCell = (track: 'kick' | 'snare' | 'hat', idx: number) => {
    setCustomGroove((prev) => {
      const arr = [...prev[track]];
      arr[idx] = arr[idx] > 0 ? 0 : 0.85;
      return { ...prev, [track]: arr };
    });
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {tradingMode && isPlaying && (
        <div
          role="status"
          aria-live="polite"
          className={`xl:col-span-12 rounded-xl border px-4 py-3 text-center font-display text-sm font-bold tracking-wide ${
            tradingTurn === 'solo'
              ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
              : 'border-sky-400/50 bg-sky-500/15 text-sky-200'
          }`}
        >
          {tradingTurn === 'solo'
            ? `YOUR TURN — ${tradingBarsRemaining} ${tradingBarsRemaining === 1 ? 'BAR' : 'BARS'}`
            : `BAND COMPING — ${tradingBarsRemaining} ${tradingBarsRemaining === 1 ? 'BAR' : 'BARS'}`}
        </div>
      )}
      {/* Left: Progression Timeline & Scale Analyzer (7 cols) */}
      <div className="xl:col-span-7 rounded-2xl border border-white/[0.08] bg-[#111115] p-4 flex flex-col gap-4">
        {/* Clean Transport Header */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/[0.07] pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleTogglePlay}
              className={`flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-semibold transition cursor-pointer ${
                isPlaying
                  ? 'bg-rose-500 text-white hover:bg-rose-600'
                  : 'bg-zinc-100 text-zinc-950 hover:bg-white'
              }`}
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
              {countInBeat !== null ? `Count ${countInBeat}` : isPlaying ? 'Stop' : 'Play'}
            </button>

            <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-950 px-2.5 py-1">
              <span className="text-[10px] font-mono uppercase text-zinc-500">BPM</span>
              <input
                type="range"
                min={45}
                max={200}
                value={bpm}
                onChange={(e) => onChangeBpm(Number(e.target.value))}
                className="w-20 accent-zinc-200"
              />
              <span className="font-mono text-xs font-bold text-amber-400 w-7 text-right">{bpm}</span>
              <button
                onClick={handleTapTempo}
                className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-700 cursor-pointer"
              >
                Tap
              </button>
            </div>

            <select
              value={timeSigBeats}
              onChange={(e) => setTimeSigBeats(Number(e.target.value))}
              title="Time Signature"
              className="rounded-lg border border-white/[0.08] bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-300 focus:outline-none"
            >
              <option value={4}>4/4</option>
              <option value={3}>3/4</option>
              <option value={5}>5/4</option>
              <option value={6}>6/8</option>
              <option value={7}>7/8</option>
              <option value={12}>12/8</option>
            </select>

            <button
              onClick={() => setTradingMode((v) => !v)}
              title="Trading 4s Call & Response solo partner"
              className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] transition cursor-pointer ${
                tradingMode
                  ? 'border-sky-400/50 bg-sky-500/15 text-sky-300'
                  : 'border-white/[0.06] text-zinc-500 hover:text-zinc-300'
              }`}
            >
              <MessageSquare className="h-3 w-3" />
              {tradingMode
                ? isPlaying
                  ? tradingTurn === 'listen'
                    ? 'Band Comping'
                    : 'Your Turn'
                  : 'Trade 4s'
                : 'Trade 4s'}
            </button>

            <button
              onClick={() => setCountInEnabled((v) => !v)}
              title="4-Beat Count-In before playback"
              className={`rounded-lg border px-2 py-1 text-[11px] transition cursor-pointer ${
                countInEnabled
                  ? 'border-amber-400/50 bg-amber-500/10 text-amber-300'
                  : 'border-white/[0.06] text-zinc-500 hover:text-zinc-300'
              }`}
            >
              Count-In
            </button>

            <button
              onClick={() => setSpeedTrainer((v) => !v)}
              title="Auto-increment +2 BPM after each progression loop"
              className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] transition cursor-pointer ${
                speedTrainer
                  ? 'border-emerald-400/50 bg-emerald-500/10 text-emerald-300'
                  : 'border-white/[0.06] text-zinc-500 hover:text-zinc-300'
              }`}
            >
              <TrendingUp className="h-3 w-3" />
              Ramp
            </button>

            {/* Minimal Beat Dots */}
            <div className="hidden sm:flex items-center gap-1 pl-1">
              {Array.from({ length: Math.min(4, timeSigBeats) }, (_, b) => (
                <div
                  key={b}
                  className={`h-2 w-2 rounded-full transition-all ${
                    isPlaying && currentBeat % 4 === b
                      ? b === 0
                        ? 'bg-amber-400 scale-125'
                        : 'bg-emerald-400'
                      : 'bg-zinc-800'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              value={selectedPresetId}
              onChange={(e) => {
                const p = allPresets.find((x) => x.id === e.target.value);
                if (p) handleLoadPreset(p);
              }}
              className="rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-amber-500/60 max-w-[200px]"
            >
              {allPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
            <button
              onClick={handleSaveCurrentJam}
              title="Save current chord progression locally"
              className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-2 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-amber-400" />
            </button>
            <button
              disabled={renderingWav}
              onClick={async () => {
                setRenderingWav(true);
                try {
                  const blob = await renderSongToWavBlob(
                    {
                      id: 'jam-wav',
                      title: 'FretLab Jam',
                      keyRootPc: currentRootPc,
                      isMinorKey: currentScale.isMinorFeel,
                      bpm,
                      grooveId: selectedGrooveId,
                      sections: [
                        {
                          id: 'j1',
                          type: 'Verse',
                          label: 'Jam',
                          chords: bars.map((b) => b.chord),
                          beatsPerChord: timeSigBeats === 6 || timeSigBeats === 12 ? 4 : timeSigBeats,
                          repeats: 2,
                          energy: 'medium',
                          strumPatternId: 'pop-rock',
                          lyrics: '',
                        },
                      ],
                    },
                    stringsMidi
                  );
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `fretlab-jam-${bpm}bpm.wav`;
                  a.click();
                  URL.revokeObjectURL(url);
                } finally {
                  setRenderingWav(false);
                }
              }}
              title="Render Backing Track to .WAV audio file"
              className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-2 py-1.5 text-xs text-emerald-300 hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              {renderingWav ? '...' : 'WAV'}
            </button>
          </div>
        </div>

        {/* Chord Timeline */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Progression Bars
              </span>
              <button
                onClick={() => setShowRoman((v) => !v)}
                className="text-[11px] text-zinc-400 hover:text-zinc-200 underline underline-offset-2 cursor-pointer"
              >
                {showRoman ? 'Hide Roman' : 'Show Roman'}
              </button>
              <select
                value=""
                onChange={(e) => {
                  const style = e.target.value as ReharmStyle;
                  if (!style) return;
                  const nextChords = reharmonizeProgression(
                    bars.map((b) => b.chord),
                    style,
                    currentRootPc,
                    currentScale.isMinorFeel
                  );
                  onChangeBars(
                    nextChords.map((chord, idx) => ({
                      id: `reh-${idx}-${Date.now()}`,
                      chord,
                      beats: bars[idx % bars.length]?.beats ?? 4,
                    }))
                  );
                }}
                className="rounded-md border border-white/[0.08] bg-zinc-950 px-2 py-0.5 text-[11px] text-amber-300 cursor-pointer"
              >
                <option value="" disabled>
                  Reharm ▾
                </option>
                <option value="jazz">Jazz Reharm (7ths/9ths/Sub)</option>
                <option value="neosoul">Neo-Soul Reharm (m9/dim7)</option>
                <option value="rock">Rock / Grunge Reharm (bVII/Slash)</option>
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                placeholder="Quick load: Am F C G"
                value={quickProgressText}
                onChange={(e) => setQuickProgressText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleParseQuickProgression()}
                className="w-36 rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
              />
              <button
                onClick={handleParseQuickProgression}
                className="rounded-lg border border-white/[0.08] bg-zinc-900 px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
              >
                Load
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {bars.map((bar, idx) => {
              const isActive = idx === activeBarIndex;
              const parsed = parseChordSymbol(bar.chord);
              const roman = getRomanForChord(bar.chord, currentRootPc, currentScale.isMinorFeel);
              return (
                <div
                  key={bar.id}
                  onClick={() => {
                    onChangeActiveBarIndex(idx);
                    audioEngine.playChordComp(bar.chord, 1.2, 0.55, 'strum');
                  }}
                  className={`group relative rounded-xl border p-2.5 cursor-pointer transition ${
                    isActive
                      ? 'border-emerald-400/70 bg-emerald-500/10'
                      : 'border-white/[0.06] bg-zinc-950/70 hover:border-white/[0.15]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] text-zinc-600">
                      {showRoman ? roman : `BAR ${idx + 1}`}
                    </span>
                    {bars.length > 1 && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          const next = bars.filter((_, i) => i !== idx);
                          onChangeBars(next);
                          if (activeBarIndex >= next.length) onChangeActiveBarIndex(0);
                        }}
                        className="opacity-0 group-hover:opacity-100 text-zinc-600 hover:text-rose-400 transition"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-baseline justify-between">
                    <span className={`font-display text-base font-bold ${isActive ? 'text-emerald-300' : 'text-zinc-100'}`}>
                      {bar.chord}
                    </span>
                    <span className="font-mono text-[10px] text-zinc-500">{bar.beats}b</span>
                  </div>
                  <div className="text-[10px] text-zinc-600 truncate">
                    {parsed ? parsed.qualityLabel : 'Custom'}
                  </div>
                </div>
              );
            })}

            <div className="rounded-xl border border-dashed border-white/[0.1] bg-zinc-950/30 p-2 flex flex-col justify-between gap-1.5">
              <input
                type="text"
                value={newChordInput}
                onChange={(e) => setNewChordInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddBar()}
                placeholder="e.g. D7"
                className="w-full rounded bg-zinc-950 px-2 py-1 text-xs font-mono text-zinc-200 border border-white/[0.07] focus:border-amber-500/60 focus:outline-none"
              />
              <button
                onClick={handleAddBar}
                className="flex items-center justify-center gap-1 rounded-lg bg-zinc-900 border border-white/[0.06] py-1 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 cursor-pointer"
              >
                <Plus className="h-3 w-3" /> Add Bar
              </button>
            </div>
          </div>
        </div>

        {/* Scale Matcher */}
        <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-zinc-300 flex items-center gap-1.5">
              <Wand2 className="h-3.5 w-3.5 text-amber-400" />
              Best Fitting Solo Scales
            </span>
            <span className="text-[10px] text-zinc-600">Click to apply to neck</span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {scaleMatches.map((m) => {
              const isSelected = m.rootPc === currentRootPc && m.scale.id === currentScale.id;
              return (
                <button
                  key={`${m.rootPc}-${m.scale.id}`}
                  onClick={() => onSelectScaleAndRoot(m.rootPc, m.scale.id)}
                  className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] transition cursor-pointer ${
                    isSelected
                      ? 'border-amber-400/60 bg-amber-500/15 text-amber-200 font-semibold'
                      : 'border-white/[0.06] bg-zinc-900/70 text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <span>
                    {m.rootName} {m.scale.name}
                  </span>
                  <span className="font-mono text-[10px] text-emerald-400">{m.score}%</span>
                </button>
              );
            })}
          </div>

          {activePreset && (
            <div className="flex items-start gap-2 pt-1 text-[11px] text-zinc-400 leading-relaxed">
              <Lightbulb className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span>{activePreset.theoryNotes}</span>
            </div>
          )}
        </div>
      </div>

      {/* Right: Drum Machine & Mixer (5 cols) */}
      <div className="xl:col-span-5 rounded-2xl border border-white/[0.08] bg-[#111115] p-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
            <Drum className="h-4 w-4 text-zinc-400" />
            Rhythm & Backing Mixer
          </span>
          <select
            value={selectedGrooveId}
            onChange={(e) => handleSelectGroove(e.target.value)}
            className="rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200 focus:outline-none"
          >
            {DRUM_GROOVES.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>

        {/* Drum Sequencer */}
        <div className="space-y-1.5 rounded-xl border border-white/[0.06] bg-zinc-950/70 p-3 overflow-x-auto">
          {(
            [
              { key: 'hat', label: 'HAT', activeColor: 'bg-zinc-300' },
              { key: 'snare', label: 'SNR', activeColor: 'bg-amber-400' },
              { key: 'kick', label: 'KCK', activeColor: 'bg-emerald-400' },
            ] as const
          ).map((row) => (
            <div key={row.key} className="flex items-center gap-2">
              <span className="w-8 shrink-0 text-[10px] font-mono text-zinc-500">{row.label}</span>
              <div className="flex flex-1 gap-1">
                {customGroove[row.key].map((vel, idx) => {
                  const isPlayhead = isPlaying && currentStep === idx;
                  const isBeat = idx % (customGroove.stepsPerBar / 4) === 0;
                  return (
                    <button
                      key={idx}
                      onClick={() => toggleDrumCell(row.key, idx)}
                      className={`h-5 flex-1 min-w-[12px] rounded-sm transition cursor-pointer ${
                        vel > 0
                          ? `${row.activeColor} ${isPlayhead ? 'ring-1 ring-white scale-y-110' : 'opacity-80 hover:opacity-100'}`
                          : `${isBeat ? 'bg-zinc-800/90' : 'bg-zinc-900'} ${
                              isPlayhead ? 'bg-zinc-700' : 'hover:bg-zinc-800'
                            }`
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Clean Studio Faders */}
        <div className="space-y-2.5 rounded-xl border border-white/[0.06] bg-zinc-950/70 p-3">
          <div className="flex items-center justify-between text-[11px] text-zinc-500">
            <span className="flex items-center gap-1.5 font-medium text-zinc-300">
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              Channel Levels
            </span>
            <span className="font-mono text-[10px]">{customGroove.compStyle.toUpperCase()}</span>
          </div>

          {[
            {
              label: 'Drums',
              vol: drumVol,
              setVol: setDrumVol,
              muted: muteDrums,
              toggleMute: () => setMuteDrums((m) => !m),
            },
            {
              label: 'Bass',
              vol: bassVol,
              setVol: setBassVol,
              muted: muteBass,
              toggleMute: () => setMuteBass((m) => !m),
            },
            {
              label: 'Chords',
              vol: compVol,
              setVol: setCompVol,
              muted: muteComp,
              toggleMute: () => setMuteComp((m) => !m),
            },
          ].map((ch) => (
            <div key={ch.label} className="flex items-center gap-3">
              <button
                onClick={ch.toggleMute}
                className={`w-14 shrink-0 rounded-md px-2 py-1 text-[11px] font-medium border transition cursor-pointer ${
                  ch.muted
                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-300 line-through'
                    : 'border-white/[0.08] bg-zinc-900 text-zinc-300 hover:text-white'
                }`}
              >
                {ch.label}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={ch.vol}
                onChange={(e) => ch.setVol(Number(e.target.value))}
                className="flex-1 accent-zinc-200"
              />
              <span className="w-8 text-right font-mono text-[10px] text-zinc-500">
                {Math.round(ch.vol * 100)}
              </span>
            </div>
          ))}

          <div className="flex items-center gap-3 pt-1.5 border-t border-white/[0.05]">
            <span className="w-14 shrink-0 flex items-center gap-1 text-[11px] text-zinc-500">
              <Volume2 className="h-3 w-3" /> Click
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={metroVol}
              onChange={(e) => setMetroVol(Number(e.target.value))}
              className="flex-1 accent-amber-400"
            />
            <span className="w-8 text-right font-mono text-[10px] text-zinc-500">
              {metroVol === 0 ? 'OFF' : `${Math.round(metroVol * 100)}`}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="w-14 shrink-0 text-[11px] text-zinc-500">Swing</span>
            <input
              type="range"
              min={0}
              max={60}
              step={5}
              value={swingPct}
              onChange={(e) => setSwingPct(Number(e.target.value))}
              className="flex-1 accent-sky-400"
            />
            <span className="w-8 text-right font-mono text-[10px] text-zinc-500">
              {swingPct}%
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/[0.05]">
            <select
              value={chordVoice}
              onChange={(e) => {
                const v = e.target.value as ChordVoice;
                setChordVoice(v);
                audioEngine.setChordVoice(v);
              }}
              className="rounded-md border border-white/[0.08] bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300"
            >
              <option value="clean-elec">Chords: Clean Guitar</option>
              <option value="acoustic-steel">Chords: Acoustic Steel</option>
              <option value="rhodes-ep">Chords: Rhodes EP</option>
              <option value="rock-power">Chords: Power 5ths</option>
            </select>
            <select
              value={bassVoice}
              onChange={(e) => {
                const v = e.target.value as BassVoice;
                setBassVoice(v);
                audioEngine.setBassVoice(v);
              }}
              className="rounded-md border border-white/[0.08] bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300"
            >
              <option value="finger">Bass: Fingered</option>
              <option value="picked">Bass: Picked</option>
              <option value="synth-sub">Bass: Synth Sub</option>
            </select>
          </div>
        </div>
      </div>
    </div>
  );
};

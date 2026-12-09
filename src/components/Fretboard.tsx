import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  FlipVertical2,
  Play,
  SlidersHorizontal,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type {
  CagedWindow,
  LickNote,
  LickStyle,
  ParsedChord,
  ScaleDefinition,
} from '../engine/theory';
import {
  CAGED_ORDER,
  INTERVAL_NAMES,
  generateLickInWindow,
  getCagedWindows,
  getThreeNpsNotes,
  midiToNoteName,
  mod12,
  noteName,
  shouldUseFlats,
} from '../engine/theory';
import { audioEngine } from '../engine/audioEngine';

export type FretboardViewMode = 'full' | 'caged' | 'bridge' | '3nps' | 'custom';
export type NoteLabelMode = 'notes' | 'intervals' | 'both';
export type NoteFocusMode = 'scale' | 'arpeggio' | 'triad-top' | 'triad-mid' | 'triad-low';

interface FretboardProps {
  rootPc: number;
  scale: ScaleDefinition;
  stringsMidi: number[];
  activeChord: ParsedChord | null;
  selectedCagedIndex: number;
  onSelectCagedIndex: (idx: number) => void;
  viewMode: FretboardViewMode;
  onChangeViewMode: (mode: FretboardViewMode) => void;
  autoSwitchCaged: boolean;
  onToggleAutoSwitchCaged: () => void;
  showChordSkeleton: boolean;
  onToggleChordSkeleton: () => void;
  capo: number;
  onChangeCapo: (capo: number) => void;
}

const SINGLE_DOT_FRETS = new Set([3, 5, 7, 9, 15, 17, 19, 21]);
const DOUBLE_DOT_FRETS = new Set([12, 24]);

export const Fretboard: React.FC<FretboardProps> = ({
  rootPc,
  scale,
  stringsMidi,
  activeChord,
  selectedCagedIndex,
  onSelectCagedIndex,
  viewMode,
  onChangeViewMode,
  autoSwitchCaged,
  onToggleAutoSwitchCaged,
  showChordSkeleton,
  onToggleChordSkeleton,
  capo,
  onChangeCapo,
}) => {
  const [maxFrets, setMaxFrets] = useState<15 | 22>(22);
  const [labelMode, setLabelMode] = useState<NoteLabelMode>('notes');
  const [focusMode, setFocusMode] = useState<NoteFocusMode>('scale');
  const [relativeCaged, setRelativeCaged] = useState<boolean>(false);
  const [flipStrings, setFlipStrings] = useState(false);
  const [customRange, setCustomRange] = useState<[number, number]>([4, 9]);
  const [threeNpsStart, setThreeNpsStart] = useState<number>(5);
  const [recentNoteKey, setRecentNoteKey] = useState<string | null>(null);
  const [isPlayingSeq, setIsPlayingSeq] = useState(false);
  const [showLickBar, setShowLickBar] = useState(false);
  const [lickStyle, setLickStyle] = useState<LickStyle>('pentatonic-run');
  const [lickSeed, setLickSeed] = useState(0);

  const preferFlats = shouldUseFlats(rootPc, scale.isMinorFeel);
  const scalePcSet = useMemo(
    () => new Set(scale.intervals.map((i) => mod12(rootPc + i))),
    [rootPc, scale]
  );
  const characteristicSet = useMemo(
    () => new Set(scale.characteristicIntervals.map((i) => mod12(rootPc + i))),
    [rootPc, scale]
  );

  const chordPcSet = useMemo(() => {
    if (!activeChord) return new Set<number>();
    return new Set(activeChord.intervals.map((i) => mod12(activeChord.rootPc + i)));
  }, [activeChord]);

  // Triad PCs for Arpeggio / Triad Focus mode (either active chord or scale's tonic triad)
  const focusTriadPcs = useMemo(() => {
    if (activeChord) {
      return new Set(activeChord.intervals.slice(0, focusMode === 'arpeggio' ? 4 : 3).map((i) => mod12(activeChord.rootPc + i)));
    }
    const third = scale.isMinorFeel ? 3 : 4;
    return new Set([mod12(rootPc), mod12(rootPc + third), mod12(rootPc + 7)]);
  }, [activeChord, focusMode, rootPc, scale.isMinorFeel]);

  const cagedRootPc = relativeCaged && scale.isMinorFeel ? mod12(rootPc + 3) : rootPc;
  const cagedMinorFlag = relativeCaged ? false : scale.isMinorFeel;

  const cagedWindows = useMemo(
    () => getCagedWindows(cagedRootPc, stringsMidi, maxFrets, cagedMinorFlag),
    [cagedRootPc, stringsMidi, maxFrets, cagedMinorFlag]
  );

  const safeCagedIdx = Math.min(selectedCagedIndex, Math.max(0, cagedWindows.length - 1));
  const currentWindow: CagedWindow | undefined = cagedWindows[safeCagedIdx];
  const nextWindow: CagedWindow | undefined =
    cagedWindows.length > 1 ? cagedWindows[(safeCagedIdx + 1) % cagedWindows.length] : undefined;

  const threeNpsSet = useMemo(
    () => getThreeNpsNotes(rootPc, scale.intervals, stringsMidi, threeNpsStart, maxFrets),
    [rootPc, scale.intervals, stringsMidi, threeNpsStart, maxFrets]
  );

  const skeletonMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!showChordSkeleton || !currentWindow) return map;
    for (const dot of currentWindow.chordSkeleton) {
      map.set(`${dot.stringIndex}-${dot.fret}`, dot.interval);
    }
    return map;
  }, [showChordSkeleton, currentWindow]);

  const orderedStringIndices = useMemo(() => {
    const indices = stringsMidi.map((_, i) => i);
    return flipStrings ? indices : [...indices].reverse();
  }, [stringsMidi, flipStrings]);

  const fretNumbers = useMemo(
    () => Array.from({ length: maxFrets + 1 }, (_, i) => i),
    [maxFrets]
  );

  // Active fret bounds for lick generation
  const activeBounds = useMemo(() => {
    if (viewMode === 'caged' && currentWindow) return [Math.max(capo, currentWindow.minFret), currentWindow.maxFret] as const;
    if (viewMode === 'bridge' && currentWindow && nextWindow) {
      return [
        Math.max(capo, Math.min(currentWindow.minFret, nextWindow.minFret)),
        Math.max(currentWindow.maxFret, nextWindow.maxFret),
      ] as const;
    }
    if (viewMode === 'custom') return [Math.max(capo, customRange[0]), customRange[1]] as const;
    return [Math.max(capo, currentWindow?.minFret ?? 0), Math.min(maxFrets, (currentWindow?.minFret ?? 0) + 5)] as const;
  }, [viewMode, currentWindow, nextWindow, customRange, capo, maxFrets]);

  const generatedLick: LickNote[] = useMemo(() => {
    void lickSeed;
    return generateLickInWindow(
      rootPc,
      scale,
      stringsMidi,
      activeBounds[0],
      activeBounds[1],
      lickStyle,
      activeChord
    );
  }, [rootPc, scale, stringsMidi, activeBounds, lickStyle, activeChord, lickSeed]);

  const handleNoteClick = (stringIdx: number, fret: number, midi: number) => {
    audioEngine.playGuitarNote(midi, 1.1, 0.42);
    const key = `${stringIdx}-${fret}`;
    setRecentNoteKey(key);
    window.setTimeout(() => {
      setRecentNoteKey((prev) => (prev === key ? null : prev));
    }, 300);
  };

  const handlePlayNotes = (sequence: { midi: number; key: string }[], stepMs = 165) => {
    if (isPlayingSeq || sequence.length === 0) return;
    setIsPlayingSeq(true);
    sequence.forEach((item, idx) => {
      window.setTimeout(() => {
        audioEngine.playGuitarNote(item.midi, 0.65, 0.36);
        setRecentNoteKey(item.key);
        if (idx === sequence.length - 1) {
          window.setTimeout(() => {
            setRecentNoteKey(null);
            setIsPlayingSeq(false);
          }, 320);
        }
      }, idx * stepMs);
    });
  };

  const handlePlayBox = () => {
    const seenMidis = new Set<number>();
    const notes: { midi: number; key: string }[] = [];
    for (let s = 0; s < stringsMidi.length; s++) {
      for (let f = activeBounds[0]; f <= activeBounds[1]; f++) {
        const midi = stringsMidi[s] + f;
        const pc = mod12(midi);
        if (scalePcSet.has(pc) && !seenMidis.has(midi)) {
          if (viewMode === '3nps' && !threeNpsSet.has(`${s}-${f}`)) continue;
          seenMidis.add(midi);
          notes.push({ midi, key: `${s}-${f}` });
        }
      }
    }
    notes.sort((a, b) => a.midi - b.midi);
    handlePlayNotes([...notes, ...[...notes].reverse().slice(1)], 150);
  };

  const handlePlayLick = () => {
    handlePlayNotes(
      generatedLick.map((n) => ({ midi: n.midi, key: `${n.stringIndex}-${n.fret}` })),
      190
    );
  };

  const isInActiveShape = (stringIdx: number, fret: number): boolean => {
    if (fret < capo) return false;
    if (viewMode === 'full') return true;
    if (viewMode === 'custom') return fret >= customRange[0] && fret <= customRange[1];
    if (viewMode === '3nps') return threeNpsSet.has(`${stringIdx}-${fret}`);
    if (viewMode === 'caged' && currentWindow) {
      return fret >= currentWindow.minFret && fret <= currentWindow.maxFret;
    }
    if (viewMode === 'bridge' && currentWindow) {
      const inA = fret >= currentWindow.minFret && fret <= currentWindow.maxFret;
      const inB = nextWindow ? fret >= nextWindow.minFret && fret <= nextWindow.maxFret : false;
      return inA || inB;
    }
    return true;
  };

  const matchesFocusFilter = (stringIdx: number, pc: number): boolean => {
    if (focusMode === 'scale') return scalePcSet.has(pc) || chordPcSet.has(pc);
    if (!focusTriadPcs.has(pc)) return false;
    const n = stringsMidi.length;
    if (focusMode === 'triad-top') return stringIdx >= n - 3;
    if (focusMode === 'triad-mid') return stringIdx >= n - 4 && stringIdx <= n - 2;
    if (focusMode === 'triad-low') return stringIdx >= n - 5 && stringIdx <= n - 3;
    return true;
  };

  const bridgeOverlap = useMemo(() => {
    if (viewMode !== 'bridge' || !currentWindow || !nextWindow) return null;
    const start = Math.max(currentWindow.minFret, nextWindow.minFret);
    const end = Math.min(currentWindow.maxFret, nextWindow.maxFret);
    return start <= end ? [start, end] : null;
  }, [viewMode, currentWindow, nextWindow]);

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#111115] overflow-hidden">
      {/* Row 1: Minimalist Studio Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/[0.07] px-4 py-2.5">
        {/* View Mode Segmented Control */}
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-950/90 p-0.5 border border-white/[0.06]">
          {(
            [
              { id: 'full', label: 'Full Neck' },
              { id: 'caged', label: 'CAGED' },
              { id: 'bridge', label: 'Bridge' },
              { id: '3nps', label: '3NPS' },
              { id: 'custom', label: 'Range' },
            ] as { id: FretboardViewMode; label: string }[]
          ).map((mode) => (
            <button
              key={mode.id}
              onClick={() => onChangeViewMode(mode.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                viewMode === mode.id
                  ? 'bg-zinc-100 text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        {/* Focus & Tools */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Focus Mode */}
          <select
            value={focusMode}
            onChange={(e) => setFocusMode(e.target.value as NoteFocusMode)}
            title="Filter fretboard by Scale, Arpeggio, or Triad String Set"
            className="rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200 focus:outline-none focus:border-amber-500/60"
          >
            <option value="scale">All Scale Tones</option>
            <option value="arpeggio">Chord Arpeggio (1-3-5-7)</option>
            <option value="triad-top">Triads · Strings 1-2-3</option>
            <option value="triad-mid">Triads · Strings 2-3-4</option>
            <option value="triad-low">Triads · Strings 3-4-5</option>
          </select>

          {/* Capo */}
          <div className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-zinc-950 px-2 py-1 text-xs text-zinc-300">
            <span className="text-zinc-500">Capo</span>
            <select
              value={capo}
              onChange={(e) => onChangeCapo(Number(e.target.value))}
              className="bg-transparent font-mono text-xs text-amber-400 font-semibold focus:outline-none cursor-pointer"
            >
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={i} className="bg-zinc-900">
                  {i === 0 ? 'None' : `Fret ${i}`}
                </option>
              ))}
            </select>
          </div>

          {/* Labels */}
          <div className="flex rounded-lg bg-zinc-950 p-0.5 border border-white/[0.06]">
            {(
              [
                { id: 'notes', label: 'Note' },
                { id: 'intervals', label: 'Int' },
                { id: 'both', label: 'Both' },
              ] as { id: NoteLabelMode; label: string }[]
            ).map((m) => (
              <button
                key={m.id}
                onClick={() => setLabelMode(m.id)}
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                  labelMode === m.id ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            onClick={onToggleChordSkeleton}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium border transition cursor-pointer ${
              showChordSkeleton
                ? 'border-white/25 bg-white/[0.08] text-white'
                : 'border-white/[0.06] text-zinc-500 hover:text-zinc-300'
            }`}
          >
            Skeleton
          </button>

          <button
            onClick={() => setShowLickBar((v) => !v)}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium border transition cursor-pointer ${
              showLickBar
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                : 'border-white/[0.06] text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Lick TAB
          </button>

          <button
            onClick={() => setFlipStrings((v) => !v)}
            title="Flip string orientation"
            className="rounded-lg border border-white/[0.06] px-2 py-1 text-xs text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
          >
            <FlipVertical2 className="h-3.5 w-3.5" />
          </button>

          <button
            onClick={() => setMaxFrets((f) => (f === 22 ? 15 : 22))}
            className="rounded-lg border border-white/[0.06] px-2 py-1 font-mono text-[11px] text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
          >
            {maxFrets}f
          </button>

          <button
            onClick={handlePlayBox}
            disabled={isPlayingSeq}
            className="flex items-center gap-1 rounded-lg bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-950 hover:bg-white transition disabled:opacity-50 cursor-pointer"
          >
            <Play className="h-3 w-3 fill-current" />
            {isPlayingSeq ? 'Playing' : 'Hear'}
          </button>
        </div>
      </div>

      {/* Row 2: CAGED Position Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.05] bg-[#0d0d11] px-4 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-zinc-500 mr-1">
            CAGED ({noteName(cagedRootPc, preferFlats)}{cagedMinorFlag ? 'm' : ''}):
          </span>
          {cagedWindows.map((win, idx) => {
            const isSelected = idx === safeCagedIdx && (viewMode === 'caged' || viewMode === 'bridge');
            const isTargetNext =
              viewMode === 'bridge' && nextWindow && idx === (safeCagedIdx + 1) % cagedWindows.length;
            return (
              <button
                key={`${win.shape}-${win.minFret}`}
                onClick={() => {
                  onSelectCagedIndex(idx);
                  if (viewMode === 'full') onChangeViewMode('caged');
                }}
                className={`flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs transition cursor-pointer ${
                  isSelected
                    ? 'border-amber-400/60 bg-amber-500/15 text-amber-200 font-semibold'
                    : isTargetNext
                      ? 'border-sky-400/50 bg-sky-500/15 text-sky-200 font-semibold'
                      : 'border-white/[0.06] bg-zinc-900/60 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: win.color }} />
                <span>{win.shape}</span>
                <span className="font-mono text-[10px] opacity-70">
                  {win.minFret}-{win.maxFret}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {scale.isMinorFeel && (
            <button
              onClick={() => setRelativeCaged((v) => !v)}
              title="Switch between Tonic Minor CAGED and Relative Major CAGED shapes"
              className={`rounded-md border px-2 py-0.5 text-[11px] transition cursor-pointer ${
                relativeCaged
                  ? 'border-amber-400/40 bg-amber-500/10 text-amber-300'
                  : 'border-white/[0.06] text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {relativeCaged ? 'Rel. Major CAGED' : 'Tonic Minor CAGED'}
            </button>
          )}

          {viewMode === 'custom' && (
            <div className="flex items-center gap-1.5 text-xs text-zinc-300">
              <SlidersHorizontal className="h-3 w-3 text-zinc-500" />
              <input
                type="number"
                min={0}
                max={customRange[1]}
                value={customRange[0]}
                onChange={(e) => setCustomRange([Math.max(0, Number(e.target.value)), customRange[1]])}
                className="w-10 rounded bg-zinc-900 border border-white/[0.08] px-1 py-0.5 text-center font-mono text-[11px]"
              />
              <span className="text-zinc-600">–</span>
              <input
                type="number"
                min={customRange[0]}
                max={maxFrets}
                value={customRange[1]}
                onChange={(e) => setCustomRange([customRange[0], Math.min(maxFrets, Number(e.target.value))])}
                className="w-10 rounded bg-zinc-900 border border-white/[0.08] px-1 py-0.5 text-center font-mono text-[11px]"
              />
            </div>
          )}

          {viewMode === '3nps' && (
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <span>Start</span>
              <input
                type="range"
                min={0}
                max={14}
                value={threeNpsStart}
                onChange={(e) => setThreeNpsStart(Number(e.target.value))}
                className="w-20 accent-zinc-300"
              />
              <span className="font-mono text-zinc-200">f{threeNpsStart}</span>
            </div>
          )}

          <button
            onClick={onToggleAutoSwitchCaged}
            className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition cursor-pointer ${
              autoSwitchCaged
                ? 'border-sky-400/50 bg-sky-500/15 text-sky-300'
                : 'border-white/[0.06] text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            Auto-Shift {autoSwitchCaged ? 'On' : 'Off'}
          </button>
        </div>
      </div>

      {/* Subtle Guidance Line for CAGED / Bridge */}
      {(viewMode === 'caged' || viewMode === 'bridge') && currentWindow && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.05] bg-white/[0.015] px-4 py-1.5 text-xs">
          <div className="flex items-center gap-2 text-zinc-300">
            <span className="font-mono font-semibold text-amber-400">
              {currentWindow.shape}-Shape (Box {currentWindow.pentatonicBox})
            </span>
            {viewMode === 'bridge' && nextWindow ? (
              <>
                <ArrowRight className="h-3.5 w-3.5 text-zinc-500" />
                <span className="font-mono font-semibold text-sky-400">
                  {nextWindow.shape}-Shape (Box {nextWindow.pentatonicBox})
                </span>
                <span className="text-zinc-400 ml-1">
                  {bridgeOverlap
                    ? `Shared overlap frets ${bridgeOverlap[0]}–${bridgeOverlap[1]} — slide across middle strings to shift cleanly.`
                    : `Shift from fret ${currentWindow.maxFret} to ${nextWindow.minFret} (${CAGED_ORDER.join(' → ')}).`}
                </span>
              </>
            ) : (
              <span className="text-zinc-400">{currentWindow.tip}</span>
            )}
          </div>
          <span className="font-mono text-[11px] text-zinc-500">
            Root Anchor: f{currentWindow.anchorFret}
          </span>
        </div>
      )}

      {/* Main Fretboard Neck */}
      <div className="overflow-x-auto px-4 py-4 bg-[#0a0a0d]">
        <div className="min-w-[940px] select-none">
          {/* Fret Numbers */}
          <div className="flex items-center mb-1.5">
            <div className="w-12 shrink-0 text-[10px] font-mono text-zinc-600 text-center">OPEN</div>
            <div className="flex flex-1">
              {fretNumbers.map((fret) => {
                const isActiveWin =
                  (viewMode === 'caged' &&
                    currentWindow &&
                    fret >= currentWindow.minFret &&
                    fret <= currentWindow.maxFret) ||
                  (viewMode === 'bridge' &&
                    currentWindow &&
                    ((fret >= currentWindow.minFret && fret <= currentWindow.maxFret) ||
                      (nextWindow && fret >= nextWindow.minFret && fret <= nextWindow.maxFret)));

                return (
                  <div
                    key={fret}
                    className={`flex-1 text-center font-mono text-[10px] ${
                      fret === 0 ? 'max-w-[50px]' : ''
                    } ${
                      capo > 0 && fret === capo
                        ? 'text-amber-400 font-bold'
                        : isActiveWin
                          ? 'text-zinc-200 font-semibold'
                          : 'text-zinc-600'
                    }`}
                  >
                    {fret === 0 ? '0' : fret}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Ebony Fretboard */}
          <div className="relative rounded-xl border border-white/[0.08] fretboard-ebony py-3">
            {/* Inlays */}
            <div className="pointer-events-none absolute inset-0 flex pl-12">
              {fretNumbers.map((fret) => (
                <div
                  key={fret}
                  className={`flex-1 flex flex-col items-center justify-center relative ${
                    fret === 0 ? 'max-w-[50px]' : ''
                  }`}
                >
                  {SINGLE_DOT_FRETS.has(fret) && (
                    <div className="h-2.5 w-2.5 rounded-full bg-white/[0.08]" />
                  )}
                  {DOUBLE_DOT_FRETS.has(fret) && (
                    <div className="flex flex-col gap-12">
                      <div className="h-2.5 w-2.5 rounded-full bg-white/[0.11]" />
                      <div className="h-2.5 w-2.5 rounded-full bg-white/[0.11]" />
                    </div>
                  )}
                  {/* Metallic Capo Bar */}
                  {capo > 0 && fret === capo && (
                    <div className="absolute inset-y-0 right-0.5 w-2 rounded-full bg-gradient-to-b from-amber-300 via-amber-500 to-amber-700 opacity-85 shadow-lg z-20" />
                  )}
                </div>
              ))}
            </div>

            {/* Strings */}
            <div className="relative z-10 flex flex-col gap-3">
              {orderedStringIndices.map((stringIdx) => {
                const openMidi = stringsMidi[stringIdx];
                const openNote = midiToNoteName(openMidi, preferFlats);
                const thicknessPx = Math.max(
                  1,
                  2.8 - (stringIdx / Math.max(1, stringsMidi.length - 1)) * 1.8
                );

                return (
                  <div key={stringIdx} className="relative flex items-center h-7">
                    <button
                      onClick={() => handleNoteClick(stringIdx, 0, openMidi)}
                      className="w-12 shrink-0 text-center font-mono text-[11px] font-semibold text-zinc-400 hover:text-amber-300 transition cursor-pointer"
                    >
                      {openNote}
                    </button>

                    <div
                      className="pointer-events-none absolute left-12 right-0 top-1/2 -translate-y-1/2"
                      style={{
                        height: `${thicknessPx}px`,
                        background:
                          stringIdx < 3
                            ? 'linear-gradient(180deg, #a89478 0%, #6d5f4c 100%)'
                            : 'linear-gradient(180deg, #d4d4d8 0%, #71717a 100%)',
                        opacity: 0.65,
                      }}
                    />

                    <div className="flex flex-1 h-full items-center">
                      {fretNumbers.map((fret) => {
                        const midi = openMidi + fret;
                        const pc = mod12(midi);
                        const interval = mod12(pc - rootPc);
                        const inScale = scalePcSet.has(pc);
                        const isRoot = pc === mod12(rootPc);
                        const isChordTone = chordPcSet.has(pc);
                        const isCharNote = characteristicSet.has(pc) && !isRoot;
                        const inActiveShape = isInActiveShape(stringIdx, fret);
                        const skeletonInterval = skeletonMap.get(`${stringIdx}-${fret}`);
                        const isRecentlyPlayed = recentNoteKey === `${stringIdx}-${fret}`;

                        const showDot = matchesFocusFilter(stringIdx, pc) && fret >= capo;
                        const dimmed = showDot && !inActiveShape;
                        const noteLabel = noteName(pc, preferFlats);
                        const intervalLabel = INTERVAL_NAMES[interval];

                        let dotClass = 'bg-zinc-200 text-zinc-950 border-zinc-300 font-semibold';
                        if (isRoot) {
                          dotClass = 'bg-amber-400 text-zinc-950 border-amber-200 font-bold';
                        } else if (isChordTone && inScale) {
                          dotClass = 'bg-emerald-400 text-zinc-950 border-emerald-200 font-bold';
                        } else if (isChordTone && !inScale) {
                          dotClass = 'bg-cyan-400 text-zinc-950 border-cyan-200 font-bold';
                        } else if (isCharNote) {
                          dotClass = 'bg-violet-400 text-zinc-950 border-violet-200 font-semibold';
                        } else if (inScale) {
                          dotClass = 'bg-zinc-700/95 text-zinc-100 border-zinc-500/60 font-medium';
                        }

                        return (
                          <div
                            key={fret}
                            className={`relative flex-1 h-full flex items-center justify-center ${
                              fret === 0
                                ? 'max-w-[50px] border-r-[4px] border-zinc-300/75 bg-black/30'
                                : 'border-r border-white/[0.08]'
                            }`}
                          >
                            {showDot ? (
                              <button
                                onClick={() => handleNoteClick(stringIdx, fret, midi)}
                                title={`${noteLabel} (${intervalLabel}) · Fret ${fret}`}
                                className={`relative z-10 flex items-center justify-center rounded-full border transition-all duration-150 cursor-pointer ${
                                  labelMode === 'both'
                                    ? 'h-6 min-w-[28px] px-1 text-[9px]'
                                    : 'h-6 w-6 text-[10px]'
                                } ${dotClass} ${
                                  dimmed
                                    ? 'opacity-15 scale-75 hover:opacity-80 hover:scale-100'
                                    : 'hover:scale-110 shadow-sm'
                                } ${
                                  skeletonInterval !== undefined
                                    ? 'ring-2 ring-white/80 ring-offset-1 ring-offset-[#111115]'
                                    : ''
                                } ${
                                  isRecentlyPlayed ? 'scale-125 ring-2 ring-amber-300' : ''
                                }`}
                              >
                                {labelMode === 'notes' && noteLabel}
                                {labelMode === 'intervals' && intervalLabel}
                                {labelMode === 'both' && `${noteLabel}·${intervalLabel}`}
                              </button>
                            ) : (
                              <button
                                onClick={() => handleNoteClick(stringIdx, fret, midi)}
                                title={`${noteLabel} — click to play`}
                                className="h-4 w-4 rounded-full opacity-0 hover:opacity-50 hover:bg-zinc-600 text-[9px] text-white flex items-center justify-center transition cursor-pointer"
                              >
                                {noteLabel}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Minimalist Legend */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 text-[11px] text-zinc-500 px-1">
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                Root
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                Active Chord Tone
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" />
                Borrowed Tone
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-violet-400" />
                Mode Color Note
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-600" />
                Scale Tone
              </span>
            </div>
            <span className="flex items-center gap-1">
              <Volume2 className="h-3 w-3" /> Click any fret to play
            </span>
          </div>
        </div>
      </div>

      {/* Collapsible Lick & TAB Generator Strip */}
      {showLickBar && (
        <div className="border-t border-white/[0.07] bg-[#0c0c10] px-4 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-zinc-300 mr-1">
                Phrasing & TAB Generator (f{activeBounds[0]}–{activeBounds[1]}):
              </span>
              {(
                [
                  { id: 'pentatonic-run', label: 'Scale Run' },
                  { id: 'caged-slide', label: 'CAGED Slide' },
                  { id: 'arpeggio-sweep', label: 'Chord Arpeggio' },
                  { id: 'blues-phrase', label: 'Blues Resolve' },
                ] as { id: LickStyle; label: string }[]
              ).map((st) => (
                <button
                  key={st.id}
                  onClick={() => setLickStyle(st.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                    lickStyle === st.id
                      ? 'bg-zinc-200 text-zinc-950 font-semibold'
                      : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-white/[0.06]'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setLickSeed((s) => s + 1)}
                className="rounded-md border border-white/[0.08] px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
              >
                Refresh
              </button>
              <button
                onClick={handlePlayLick}
                disabled={isPlayingSeq}
                className="flex items-center gap-1 rounded-md bg-amber-400 px-3 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
              >
                <Play className="h-3 w-3 fill-current" /> Play TAB
              </button>
            </div>
          </div>

          {/* Clean Monospace 6-String TAB */}
          <div className="rounded-lg border border-white/[0.06] bg-zinc-950 px-3 py-2 font-mono text-[11px] overflow-x-auto">
            {[...stringsMidi].reverse().map((openM, revIdx) => {
              const sIdx = stringsMidi.length - 1 - revIdx;
              const sLabel = midiToNoteName(openM, preferFlats).replace(/\d/, '').padEnd(2, ' ');
              return (
                <div key={sIdx} className="flex items-center leading-4 text-zinc-500">
                  <span className="text-zinc-400 mr-2">{sLabel}|</span>
                  {generatedLick.map((note, idx) => {
                    const isHit = note.stringIndex === sIdx;
                    const cell = isHit ? String(note.fret).padEnd(3, '-') : '---';
                    const isRecent = recentNoteKey === `${note.stringIndex}-${note.fret}`;
                    return (
                      <span
                        key={idx}
                        className={
                          isHit
                            ? isRecent
                              ? 'text-amber-300 font-bold'
                              : note.technique === 'target'
                                ? 'text-emerald-400 font-bold'
                                : 'text-zinc-100 font-semibold'
                            : 'text-zinc-700'
                        }
                      >
                        -{cell}
                      </span>
                    );
                  })}
                  <span>-|</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

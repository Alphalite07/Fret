import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  Check,
  Copy,
  Download,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Sparkles,
  Undo2,
  Redo2,
} from 'lucide-react';
import type { ScaleDefinition } from '../engine/theory';
import { generateLickInWindow, midiToNoteName, noteName, shouldUseFlats } from '../engine/theory';
import { audioEngine } from '../engine/audioEngine';
import { startLookaheadScheduler } from '../engine/lookaheadScheduler';
import { useUndoableState } from '../hooks/useUndoableState';
import { SpeedTrainer } from './SpeedTrainer';
import { ScrollingTabRibbon } from './ScrollingTabRibbon';
import type { StudyNote } from '../engine/studyTypes';

type Articulation = '' | 'h' | 'p' | '/' | 'b' | '~' | 'x';

const VALID_ARTICULATIONS: Articulation[] = ['', 'h', 'p', '/', 'b', '~', 'x'];

function toArticulation(value: unknown): Articulation {
  return typeof value === 'string' && (VALID_ARTICULATIONS as string[]).includes(value)
    ? (value as Articulation)
    : '';
}

interface TabCell {
  fret: number;
  art: Articulation;
}

interface TabStudioProps {
  stringsMidi: number[];
  capo: number;
  stringOrientationFlip: boolean;
  rootPc: number;
  scale: ScaleDefinition;
  bpm: number;
  onChangeBpm: (bpm: number) => void;
  initialRiff?: { id: number; cells: { stringIndex: number; fret: number; art?: string }[] } | null;
}

const ARTICULATIONS: { id: Articulation; label: string }[] = [
  { id: '', label: 'Normal' },
  { id: 'h', label: 'Hammer (h)' },
  { id: 'p', label: 'Pull (p)' },
  { id: '/', label: 'Slide (/)' },
  { id: 'b', label: 'Bend (b)' },
  { id: '~', label: 'Vibrato (~)' },
  { id: 'x', label: 'Mute (x)' },
];

export const TabStudio: React.FC<TabStudioProps> = ({
  stringsMidi,
  capo,
  stringOrientationFlip,
  rootPc,
  scale,
  bpm,
  onChangeBpm,
  initialRiff,
}) => {
  const [stepsCount, setStepsCount] = useState<16 | 32 | 64>(() =>
    initialRiff && initialRiff.cells.length > 32 ? 64 : initialRiff && initialRiff.cells.length > 16 ? 32 : 16
  );
  const [grid, setGrid, undoGrid, redoGrid] = useUndoableState<Map<string, TabCell>>(() => {
    const m = new Map<string, TabCell>();
    if (initialRiff && initialRiff.cells.length > 0) {
      initialRiff.cells.slice(0, 64).forEach((cell, stepIdx) => {
        if (
          Number.isInteger(cell.stringIndex) &&
          cell.stringIndex >= 0 &&
          cell.stringIndex < stringsMidi.length &&
          Number.isInteger(cell.fret) &&
          cell.fret >= 0 &&
          cell.fret <= 24
        ) m.set(`${cell.stringIndex}-${stepIdx}`, { fret: cell.fret, art: toArticulation(cell.art) });
      });
      return m;
    }
    // Starter classic rock pentatonic riff
    [
      [0, 0, '', 0],
      [2, 2, 'h', 2],
      [2, 3, '', 4],
      [3, 4, '', 2],
      [3, 6, 'b', 4],
      [4, 8, '', 3],
      [4, 10, '~', 5],
      [5, 12, '', 3],
      [5, 14, '', 0],
    ].forEach(([stringIndex, step, art, fret]) => {
      if (Number(stringIndex) < stringsMidi.length) {
        m.set(`${stringIndex}-${step}`, { fret: Number(fret), art: art as Articulation });
      }
    });
    return m;
  });

  const [brushFret, setBrushFret] = useState<number>(5);
  const [brushArt, setBrushArt] = useState<Articulation>('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [loopTab, setLoopTab] = useState(true);
  const [playheadStep, setPlayheadStep] = useState<number>(-1);
  const [copied, setCopied] = useState(false);
  const [showRibbon, setShowRibbon] = useState(true);
  const [loopStartBar, setLoopStartBar] = useState(0);
  const [loopEndBar, setLoopEndBar] = useState(3);
  const [selectedBar, setSelectedBar] = useState(0);
  const [hasCopiedBar, setHasCopiedBar] = useState(false);
  const [selectedCell, setSelectedCell] = useState<{ stringIndex: number; step: number } | null>(null);
  const [pendingFret, setPendingFret] = useState('');
  const copiedBarRef = useRef<(TabCell | null)[]>([]);
  const fretBufferRef = useRef('');
  const fretTimerRef = useRef<number | null>(null);
  const barCount = stepsCount / 4;
  const safeStartBar = Math.min(loopStartBar, barCount - 1);
  const safeEndBar = Math.min(barCount - 1, Math.max(safeStartBar, loopEndBar));
  const safeSelectedBar = Math.min(selectedBar, barCount - 1);
  const displayStringIndices = useMemo(() => {
    const indices = stringsMidi.map((_, index) => index);
    return stringOrientationFlip ? indices : indices.reverse();
  }, [stringsMidi, stringOrientationFlip]);

  const preferFlats = shouldUseFlats(rootPc, scale.isMinorFeel);
  const bpmRef = useRef(bpm);

  // Grid <-> Scrolling TAB Ribbon mapping (8th-note steps, capo-relative frets).
  const ribbonStepSec = (60 / Math.max(30, bpm)) / 2;
  const ribbonNotes = useMemo<StudyNote[]>(() => {
    const out: StudyNote[] = [];
    const ordered = Array.from(grid.entries())
      .map(([key, cell]) => {
        const [sStr, cStr] = key.split('-');
        return { stringIndex: Number(sStr), step: Number(cStr), cell };
      })
      .filter((e) => Number.isInteger(e.stringIndex) && Number.isInteger(e.step))
      .sort((a, b) => a.step - b.step || a.stringIndex - b.stringIndex);
    for (const entry of ordered) {
      const { stringIndex, step, cell } = entry;
      if (stringIndex < 0 || stringIndex >= stringsMidi.length || step >= stepsCount) continue;
      const startSec = step * ribbonStepSec;
      const baseMidi = (stringsMidi[stringIndex] ?? 40) + capo + cell.fret;
      const note: StudyNote = {
        id: `grid-${stringIndex}-${step}`,
        startSec,
        endSec: startSec + ribbonStepSec * 0.86,
        midi: baseMidi,
        baseMidi,
        stringIndex,
        fret: cell.fret,
        bend: cell.art === 'b' ? 1 : 0,
      };
      if (cell.art === 'x') note.muted = true;
      if (cell.art === '~') note.vibrato = true;
      if (cell.art === 'h' || cell.art === 'p') note.legato = cell.art;
      if (cell.art === '/') note.slide = '/';
      out.push(note);
    }
    return out;
  }, [grid, stepsCount, stringsMidi, capo, ribbonStepSec]);

  const ribbonTime = isPlaying && playheadStep >= 0
    ? playheadStep * ribbonStepSec + ribbonStepSec * 0.25
    : 0;
  const ribbonDuration = Math.max(1, stepsCount * ribbonStepSec);

  const handleRibbonEditNote = (noteId: string, patch: Partial<StudyNote>) => {
    const match = /^grid-(\d+)-(\d+)$/.exec(noteId);
    if (!match) return;
    const oldStr = Number(match[1]);
    const step = Number(match[2]);
    setGrid((prev) => {
      const oldKey = `${oldStr}-${step}`;
      const existing = prev.get(oldKey);
      if (!existing) return prev;
      const newStrRaw = patch.stringIndex ?? oldStr;
      const newStr = Math.max(0, Math.min(stringsMidi.length - 1, newStrRaw));
      const newFret = Math.max(0, Math.min(24, Math.round(patch.fret ?? existing.fret)));
      let art: Articulation = existing.art;
      if (patch.muted !== undefined) art = patch.muted ? 'x' : art === 'x' ? '' : art;
      if (patch.bend !== undefined) art = patch.bend > 0 ? 'b' : art === 'b' ? (patch.vibrato ? '~' : '') : art;
      if (patch.vibrato !== undefined && (patch.bend === undefined || patch.bend === 0)) {
        art = patch.vibrato ? '~' : art === '~' ? '' : art;
      }
      if (patch.legato !== undefined) art = patch.legato ?? '';
      if (patch.slide !== undefined) art = patch.slide === '/' ? '/' : art === '/' ? '' : art;
      if (patch.muted === true) art = 'x';
      const next = new Map(prev);
      next.delete(oldKey);
      next.set(`${newStr}-${step}`, { fret: newFret, art });
      return next;
    });
  };
  useEffect(() => {
    bpmRef.current = bpm;
  }, [bpm]);

  useEffect(() => {
    if (!isPlaying) return;
    let step = loopTab ? safeStartBar * 4 : 0;
    const lastStep = loopTab ? (safeEndBar + 1) * 4 - 1 : stepsCount - 1;
    const ctx = audioEngine.ensureContext();
    let nextTime = ctx.currentTime + 0.03;
    let finishAt = Number.POSITIVE_INFINITY;
    const visuals: { at: number; step: number }[] = [];
    const stopScheduler = startLookaheadScheduler(ctx, (horizon) => {
      while (nextTime < horizon && finishAt === Number.POSITIVE_INFINITY) {
        const stepSec = (60 / bpmRef.current) / 2;
        const scheduledStep = step;
        visuals.push({ at: nextTime, step: scheduledStep });
        for (let str = 0; str < stringsMidi.length; str++) {
          const cell = grid.get(`${str}-${scheduledStep}`);
          if (cell) {
            audioEngine.playGuitarNote(
              stringsMidi[str] + capo + cell.fret,
              cell.art === 'x' ? 0.14 : 0.6,
              cell.art === 'x' ? 0.2 : 0.38,
              nextTime,
              cell.art
            );
          }
        }
        nextTime += stepSec;
        step += 1;
        if (step > lastStep) {
          if (loopTab) step = safeStartBar * 4;
          else finishAt = nextTime;
        }
      }
    }, (audioTime) => {
      while (visuals.length && visuals[0].at <= audioTime + 0.015) {
        setPlayheadStep(visuals.shift()!.step);
      }
      if (audioTime >= finishAt) {
        setIsPlaying(false);
        setPlayheadStep(-1);
      }
    });

    return stopScheduler;
  }, [isPlaying, stepsCount, loopTab, grid, stringsMidi, capo, safeStartBar, safeEndBar]);

  const handleCellClick = (strIdx: number, stepIdx: number) => {
    setSelectedCell({ stringIndex: strIdx, step: stepIdx });
    const key = `${strIdx}-${stepIdx}`;
    const existing = grid.get(key);
    if (existing && existing.fret === brushFret && existing.art === brushArt) {
      setGrid((prev) => {
        const next = new Map(prev);
        next.delete(key);
        return next;
      });
    } else {
      setGrid((prev) => {
        const next = new Map(prev);
        next.set(key, { fret: brushFret, art: brushArt });
        return next;
      });
      audioEngine.playGuitarNote((stringsMidi[strIdx] ?? 40) + capo + brushFret, 0.7, 0.36);
    }
  };

  const handleGenerateScaleRiff = () => {
    const capoStringsMidi = stringsMidi.map((midi) => midi + capo);
    const lick = generateLickInWindow(rootPc, scale, capoStringsMidi, 0, 9, 'caged-slide', null, Math.floor(Math.random() * 10));
    const next = new Map<string, TabCell>();
    lick.forEach((step, idx) => {
      const col = idx * 2;
      if (col < stepsCount) {
        step.hits.forEach((h) => {
          const art: Articulation =
            step.technique === 'slide'
              ? '/'
              : step.technique === 'bend'
                ? 'b'
                : step.technique === 'hammer'
                  ? 'h'
                  : '';
          next.set(`${h.stringIndex}-${col}`, { fret: h.fret, art });
        });
      }
    });
    setGrid(next);
  };

  const commitKeyboardFret = (text: string) => {
    if (!selectedCell) return;
    const fret = Number(text);
    if (!Number.isInteger(fret) || fret < 0 || fret > 24) return;
    const key = `${selectedCell.stringIndex}-${selectedCell.step}`;
    setGrid((prev) => {
      const next = new Map(prev);
      next.set(key, { fret, art: next.get(key)?.art ?? brushArt });
      return next;
    });
    setPendingFret('');
    fretBufferRef.current = '';
  };

  const handleGridKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target;
    if (
      !selectedCell ||
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable)
    ) return;
    const activeCell = selectedCell;

    if (/^\d$/.test(event.key)) {
      const candidate = `${fretBufferRef.current}${event.key}`.slice(-2);
      event.preventDefault();
      event.stopPropagation();
      if (Number(candidate) > 24) return;
      fretBufferRef.current = candidate;
      setPendingFret(candidate);
      if (fretTimerRef.current !== null) window.clearTimeout(fretTimerRef.current);
      fretTimerRef.current = window.setTimeout(() => commitKeyboardFret(candidate), 500);
    } else if (event.key === 'Enter' && fretBufferRef.current) {
      event.preventDefault();
      event.stopPropagation();
      if (fretTimerRef.current !== null) window.clearTimeout(fretTimerRef.current);
      commitKeyboardFret(fretBufferRef.current);
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      if (fretTimerRef.current !== null) window.clearTimeout(fretTimerRef.current);
      fretBufferRef.current = '';
      setPendingFret('');
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      event.stopPropagation();
      setGrid((prev) => {
        const next = new Map(prev);
        next.delete(`${activeCell.stringIndex}-${activeCell.step}`);
        return next;
      });
    }
  };

  const copySelectedBar = () => {
    const start = safeSelectedBar * 4;
    copiedBarRef.current = [];
    stringsMidi.forEach((_, stringIndex) => {
      for (let offset = 0; offset < 4; offset++) {
        const cell = grid.get(`${stringIndex}-${start + offset}`);
        copiedBarRef.current.push(cell ? { ...cell } : null);
      }
    });
    setHasCopiedBar(true);
  };

  const pasteSelectedBar = () => {
    if (!hasCopiedBar) return;
    const start = safeSelectedBar * 4;
    setGrid((prev) => {
      const next = new Map(prev);
      stringsMidi.forEach((_, stringIndex) => {
        for (let offset = 0; offset < 4; offset++) {
          const value = copiedBarRef.current[stringIndex * 4 + offset];
          const key = `${stringIndex}-${start + offset}`;
          if (value) next.set(key, { ...value });
          else next.delete(key);
        }
      });
      return next;
    });
  };

  useEffect(() => () => {
    if (fretTimerRef.current !== null) window.clearTimeout(fretTimerRef.current);
  }, []);

  const buildAsciiTab = () => {
    const lines = stringsMidi.map((midi) => midi + capo).reverse().map((openM, revIdx) => {
      const sIdx = stringsMidi.length - 1 - revIdx;
      const label = midiToNoteName(openM, preferFlats).replace(/\d/, '').padEnd(2, ' ');
      let row = `${label}|`;
      for (let col = 0; col < stepsCount; col++) {
        const cell = grid.get(`${sIdx}-${col}`);
        const token = cell ? `${cell.fret}${cell.art}` : '';
        row += token ? `-${token}`.padEnd(4, '-') : '----';
        if (col % 4 === 3 && col < stepsCount - 1) row += '|';
      }
      return `${row}-|`;
    });
    return `FretLab TAB (${noteName(rootPc, preferFlats)} ${scale.name} @ ${bpm} BPM${capo > 0 ? ` · Capo ${capo}` : ''})\n\n${lines.join('\n')}`;
  };

  return (
    <div className="space-y-5">
      {/* Top TAB Toolbar */}
      <section className="rounded-2xl border border-white/[0.07] bg-[#101218] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              audioEngine.ensureContext();
              if (isPlaying) setPlayheadStep(-1);
              setIsPlaying((p) => !p);
            }}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer ${
              isPlaying ? 'bg-rose-500 text-white' : 'bg-zinc-100 text-zinc-950 hover:bg-white'
            }`}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
            {isPlaying ? 'Stop' : 'Play TAB'}
          </button>

          <button
            onClick={() => setLoopTab((v) => !v)}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer ${
              loopTab ? 'border-emerald-400/50 bg-emerald-500/10 text-emerald-300' : 'border-white/[0.07] text-zinc-400'
            }`}
          >
            <Repeat className="h-3.5 w-3.5" /> Loop
          </button>

          <div className="flex items-center gap-1 rounded-lg border border-white/[0.07] bg-zinc-950 px-2 py-1.5 text-[10px] text-zinc-400">
            A
            <select
              aria-label="Loop start bar"
              value={safeStartBar}
              onChange={(event) => {
                const next = Number(event.target.value);
                setLoopStartBar(next);
                if (next > safeEndBar) setLoopEndBar(next);
              }}
              className="bg-transparent font-mono text-xs text-amber-300 outline-none"
            >
              {Array.from({ length: barCount }, (_, bar) => <option key={bar} value={bar}>{bar + 1}</option>)}
            </select>
            B
            <select
              aria-label="Loop end bar"
              value={safeEndBar}
              onChange={(event) => {
                const next = Number(event.target.value);
                setLoopEndBar(next);
                if (next < safeStartBar) setLoopStartBar(next);
              }}
              className="bg-transparent font-mono text-xs text-amber-300 outline-none"
            >
              {Array.from({ length: barCount }, (_, bar) => <option key={bar} value={bar}>{bar + 1}</option>)}
            </select>
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-white/[0.07] bg-zinc-950 px-2 py-1.5 text-[10px] text-zinc-400">
            Bar
            <select
              aria-label="Selected bar for copy and paste"
              value={safeSelectedBar}
              onChange={(event) => setSelectedBar(Number(event.target.value))}
              className="bg-transparent font-mono text-xs text-zinc-200 outline-none"
            >
              {Array.from({ length: barCount }, (_, bar) => <option key={bar} value={bar}>{bar + 1}</option>)}
            </select>
            <button type="button" onClick={copySelectedBar} aria-label="Copy selected bar" className="text-zinc-300 hover:text-white" title="Copy bar">
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={pasteSelectedBar}
              aria-label="Paste into selected bar"
              disabled={!hasCopiedBar}
              className="text-zinc-300 hover:text-white disabled:opacity-30"
              title="Paste bar"
            >
              <Download className="h-3.5 w-3.5 rotate-180" />
            </button>
          </div>

          <button type="button" onClick={undoGrid} title="Undo (Ctrl/Cmd+Z)" className="rounded-lg border border-white/[0.07] p-1.5 text-zinc-400 hover:text-white">
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={redoGrid} title="Redo (Ctrl/Cmd+Shift+Z)" className="rounded-lg border border-white/[0.07] p-1.5 text-zinc-400 hover:text-white">
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <div className="flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-zinc-950 px-2.5 py-1.5">
            <span className="font-mono text-[10px] text-zinc-500">BPM</span>
            <input
              type="range"
              min={50}
              max={190}
              value={bpm}
              onChange={(e) => onChangeBpm(Number(e.target.value))}
              className="w-20 accent-zinc-200"
            />
            <span className="font-mono text-xs font-bold text-amber-400">{bpm}</span>
          </div>

          <SpeedTrainer bpm={bpm} onChangeBpm={onChangeBpm} />

          <button
            onClick={() => setStepsCount((c) => (c === 16 ? 32 : c === 32 ? 64 : 16))}
            className="flex items-center gap-1 rounded-lg border border-white/[0.07] bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
          >
            <Plus className="h-3 w-3" /> {stepsCount} Steps
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setShowRibbon((v) => !v)}
            aria-pressed={showRibbon}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer ${
              showRibbon
                ? 'border-amber-400/50 bg-amber-500/10 text-amber-300'
                : 'border-white/[0.07] bg-zinc-950 text-zinc-400 hover:text-white'
            }`}
            title="Toggle scrolling TAB ribbon"
          >
            <Captions className="h-3.5 w-3.5" /> TAB Ribbon
          </button>

          <button
            onClick={handleGenerateScaleRiff}
            className="flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" /> Generate {noteName(rootPc, preferFlats)} Riff
          </button>

          <button
            onClick={() => setGrid(new Map())}
            className="flex items-center gap-1 rounded-lg border border-white/[0.07] px-2.5 py-1.5 text-xs text-zinc-400 hover:text-white cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Clear
          </button>

          <button
            onClick={() => {
              void navigator.clipboard?.writeText(buildAsciiTab());
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1600);
            }}
            className="flex items-center gap-1 rounded-lg border border-white/[0.07] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy ASCII'}
          </button>

          <button
            onClick={() => {
              const blob = new Blob([buildAsciiTab()], { type: 'text/plain;charset=utf-8' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = 'fretlab-tab.txt';
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="flex items-center gap-1 rounded-lg border border-white/[0.07] bg-zinc-950 px-2.5 py-1.5 text-xs text-sky-300 hover:bg-zinc-800 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" /> .TXT
          </button>
        </div>
      </section>

      {/* Fret Brush & Articulation Picker */}
      <section className="rounded-2xl border border-white/[0.07] bg-[#101218] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-zinc-400 mr-1">Fret Brush:</span>
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 15, 17, 19, 22].map((f) => (
              <button
                key={f}
                onClick={() => setBrushFret(f)}
                className={`h-7 min-w-[28px] rounded-md px-1.5 font-mono text-xs font-bold cursor-pointer ${
                  brushFret === f
                    ? 'bg-amber-400 text-zinc-950'
                    : 'bg-zinc-950 text-zinc-400 border border-white/[0.06] hover:text-white'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <span className="text-xs text-zinc-500 mr-1">Technique:</span>
            {ARTICULATIONS.map((a) => (
              <button
                key={a.label}
                onClick={() => setBrushArt(a.id)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer ${
                  brushArt === a.id
                    ? 'bg-zinc-100 text-zinc-950 font-semibold'
                    : 'bg-zinc-950 text-zinc-400 border border-white/[0.06] hover:text-white'
                }`}
              >
                {a.label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrolling TAB Ribbon (synced to TAB Studio playhead) */}
        {showRibbon && ribbonNotes.length > 0 && (
          <ScrollingTabRibbon
            notes={ribbonNotes}
            stringsMidi={stringsMidi}
            capo={capo}
            currentTime={ribbonTime}
            durationSec={ribbonDuration}
            title={`TAB Studio · ${noteName(rootPc, preferFlats)} ${scale.name} · ${bpm} BPM`}
            showFingers
            editable
            onEditNote={handleRibbonEditNote}
          />
        )}

        {/* Scrolling Multitrack TAB Grid */}
        <div className="overflow-x-auto rounded-xl border border-white/[0.07] bg-[#08090c] p-4" onKeyDown={handleGridKeyDown}>
          <div className="min-w-[820px] select-none space-y-2">
            <div className="text-[10px] text-zinc-500">
              Click a cell, then type a fret from 0–24{pendingFret ? ` · Entering ${pendingFret}` : ''}.
            </div>
            {/* Step / Bar Header */}
            <div className="flex pl-12">
              {Array.from({ length: stepsCount }, (_, col) => (
                <div
                  key={col}
                  className={`flex-1 text-center font-mono text-[10px] ${
                    isPlaying && playheadStep === col
                      ? 'text-amber-400 font-bold'
                      : col % 4 === 0
                        ? 'text-zinc-300 font-semibold'
                        : 'text-zinc-700'
                  } ${col >= safeStartBar * 4 && col <= safeEndBar * 4 + 3 ? 'bg-emerald-400/[0.05]' : ''}`}
                >
                  {col % 4 === 0 ? `B${Math.floor(col / 4) + 1}` : '·'}
                </div>
              ))}
            </div>

            {/* String Rows */}
            {displayStringIndices.map((sIdx) => {
              const soundingOpenMidi = stringsMidi[sIdx] + capo;
              return (
                <div key={sIdx} className="relative flex items-center h-8">
                  <span className="w-12 shrink-0 text-center font-mono text-xs font-bold text-zinc-400">
                    {midiToNoteName(soundingOpenMidi, preferFlats)}
                  </span>

                  <div className="pointer-events-none absolute left-12 right-0 top-1/2 h-px bg-white/[0.12]" />

                  <div className="flex flex-1 h-full items-center">
                    {Array.from({ length: stepsCount }, (_, col) => {
                      const cell = grid.get(`${sIdx}-${col}`);
                      const isPlayhead = isPlaying && playheadStep === col;
                      const isBarStart = col % 4 === 0 && col > 0;
                      return (
                        <button
                          key={col}
                          onClick={() => handleCellClick(sIdx, col)}
                          className={`relative z-10 flex-1 h-full flex items-center justify-center cursor-pointer transition ${
                            isBarStart ? 'border-l border-white/[0.14]' : ''
                          } ${isPlayhead ? 'bg-amber-400/10' : 'hover:bg-white/[0.04]'} ${
                            selectedCell && selectedCell.stringIndex === sIdx && selectedCell.step === col
                              ? 'ring-1 ring-inset ring-amber-400/70'
                              : ''
                          }`}
                        >
                          {cell ? (
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-xs font-bold ${
                                isPlayhead
                                  ? 'bg-amber-400 text-zinc-950 scale-110'
                                  : 'bg-zinc-900 text-zinc-100 border border-white/[0.15]'
                              }`}
                            >
                              {cell.fret}
                              {cell.art}
                            </span>
                          ) : (
                            <span className="h-2 w-2 rounded-full opacity-0 hover:opacity-50 bg-zinc-500" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};

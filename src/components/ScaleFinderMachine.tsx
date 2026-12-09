import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Compass,
  Crosshair,
  Music2,
  RotateCcw,
  Search,
  Sparkles,
  Volume2,
} from 'lucide-react';
import {
  INTERVAL_NAMES,
  NOTES_SHARP,
  analyzeProgressionForScales,
  findChordsFromNotes,
  findScalesFromNotes,
  midiToNoteName,
  mod12,
  noteName,
} from '../engine/theory';
import { audioEngine } from '../engine/audioEngine';

interface ScaleFinderMachineProps {
  stringsMidi: number[];
  rootPc: number;
  onApplyScale: (rootPc: number, scaleId: string) => void;
}

type MachineTab = 'reverse' | 'note-machine' | 'arpeggio-machine';

export const ScaleFinderMachine: React.FC<ScaleFinderMachineProps> = ({
  stringsMidi,
  rootPc,
  onApplyScale,
}) => {
  const [tab, setTab] = useState<MachineTab>('reverse');

  // 1. Reverse Scale & Chord Finder State
  const [selectedFrets, setSelectedFrets] = useState<Map<string, number>>(() => {
    const m = new Map<string, number>();
    // Default E minor triad grip (0-2-2-0-0-0 equivalent notes E, B, G)
    m.set('0-0', mod12(stringsMidi[0] ?? 40));
    m.set('1-2', mod12((stringsMidi[1] ?? 45) + 2));
    m.set('2-2', mod12((stringsMidi[2] ?? 50) + 2));
    m.set('3-0', mod12(stringsMidi[3] ?? 55));
    return m;
  });
  const [chordQueryText, setChordQueryText] = useState('E - A - C - D - Em');

  // 2. Note Machine State
  const [targetNotePc, setTargetNotePc] = useState<number>(4); // E
  const [noteDrillHidden, setNoteDrillHidden] = useState(false);
  const [foundDrillKeys, setFoundDrillKeys] = useState<Set<string>>(new Set());

  // 3. Arpeggio Machine State
  const [arpRootPc, setArpRootPc] = useState<number>(rootPc);
  const [arpIntervals, setArpIntervals] = useState<number[]>([0, 4, 7, 11]); // Maj7 default

  const selectedPcs = useMemo(() => Array.from(selectedFrets.values()), [selectedFrets]);
  const lowestSelectedBass = useMemo(() => {
    let minKey: [number, number] | null = null;
    for (const [key] of selectedFrets.entries()) {
      const [s, f] = key.split('-').map(Number);
      if (!minKey || s < minKey[0]) minKey = [s, f];
    }
    if (!minKey) return undefined;
    return mod12((stringsMidi[minKey[0]] ?? 40) + minKey[1]);
  }, [selectedFrets, stringsMidi]);

  const reverseScales = useMemo(() => findScalesFromNotes(selectedPcs), [selectedPcs]);
  const reverseChords = useMemo(
    () => findChordsFromNotes(selectedPcs, lowestSelectedBass),
    [selectedPcs, lowestSelectedBass]
  );

  const progressionScaleMatches = useMemo(() => {
    const tokens = chordQueryText
      .split(/[\s,|→-]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    return analyzeProgressionForScales(tokens);
  }, [chordQueryText]);

  const toggleNeckCell = (sIdx: number, fret: number) => {
    const key = `${sIdx}-${fret}`;
    const midi = stringsMidi[sIdx] + fret;
    audioEngine.playGuitarNote(midi, 0.9, 0.36);

    setSelectedFrets((prev) => {
      const next = new Map(prev);
      if (next.has(key)) next.delete(key);
      else next.set(key, mod12(midi));
      return next;
    });
  };

  const toggleNotePill = (pc: number) => {
    // Check if pc already exists via pill key `pill-pc` or any fret
    const hasPc = Array.from(selectedFrets.values()).includes(pc);
    setSelectedFrets((prev) => {
      const next = new Map(prev);
      if (hasPc) {
        for (const [k, v] of next.entries()) {
          if (v === pc) next.delete(k);
        }
      } else {
        next.set(`pill-${pc}`, pc);
      }
      return next;
    });
    audioEngine.playGuitarNote(60 + pc, 0.7, 0.35);
  };

  const strumSelected = () => {
    const midis: number[] = [];
    selectedFrets.forEach((_, key) => {
      if (!key.startsWith('pill-')) {
        const [s, f] = key.split('-').map(Number);
        midis.push(stringsMidi[s] + f);
      }
    });
    if (midis.length > 0) {
      audioEngine.playGuitarChord(midis.sort((a, b) => a - b), 1.4, 0.3, 0.03);
    }
  };

  const totalTargetOccurrences = useMemo(() => {
    let count = 0;
    for (let s = 0; s < stringsMidi.length; s++) {
      for (let f = 0; f <= 12; f++) {
        if (mod12(stringsMidi[s] + f) === targetNotePc) count++;
      }
    }
    return count;
  }, [stringsMidi, targetNotePc]);

  const stepCircleOfFifths = (dir: 1 | -1) => {
    setArpRootPc((prev) => mod12(prev + dir * 7));
  };

  const playCustomArp = () => {
    const baseMidi = 48 + arpRootPc;
    arpIntervals
      .slice()
      .sort((a, b) => a - b)
      .forEach((iv, idx) => {
        window.setTimeout(() => {
          audioEngine.playGuitarNote(baseMidi + iv, 0.8, 0.36);
        }, idx * 180);
      });
  };

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#111115] overflow-hidden">
      {/* Clean Sub-Nav */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-950/90 p-0.5 border border-white/[0.06]">
          {(
            [
              { id: 'reverse', label: 'Scale & Chord Finder', icon: Search },
              { id: 'note-machine', label: 'Note Machine', icon: Crosshair },
              { id: 'arpeggio-machine', label: 'Arpeggio Machine', icon: Compass },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition cursor-pointer ${
                  tab === item.id
                    ? 'bg-zinc-100 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
        <span className="text-xs text-zinc-500">
          Inspired by Scale Machine, All-Guitar-Chords & Improvis.io
        </span>
      </div>

      <div className="p-5 space-y-5">
        {/* 1. REVERSE SCALE, KEY & CHORD FINDER */}
        {tab === 'reverse' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  What Scale, Chord, or Key Am I Playing?
                </h3>
                <p className="text-xs text-zinc-400">
                  Click any frets on the neck (or note pills) below to reverse-identify matching chords and scales.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={strumSelected}
                  className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5 text-emerald-400" /> Strum Selection
                </button>
                <button
                  onClick={() => setSelectedFrets(new Map())}
                  className="flex items-center gap-1 rounded-lg border border-white/[0.08] px-3 py-1.5 text-xs text-zinc-400 hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Clear
                </button>
              </div>
            </div>

            {/* Quick Note Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-zinc-500 mr-1">Notes:</span>
              {NOTES_SHARP.map((n, pc) => {
                const active = selectedPcs.includes(pc);
                return (
                  <button
                    key={n}
                    onClick={() => toggleNotePill(pc)}
                    className={`h-7 min-w-[32px] rounded-md px-2 font-mono text-xs font-semibold transition cursor-pointer ${
                      active
                        ? 'bg-amber-400 text-zinc-950 font-bold'
                        : 'bg-zinc-950 text-zinc-400 border border-white/[0.06] hover:text-white'
                    }`}
                  >
                    {n}
                  </button>
                );
              })}
            </div>

            {/* Clickable 14-Fret Mini Neck Picker */}
            <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#0a0a0d] p-3">
              <div className="min-w-[760px] select-none space-y-2">
                <div className="flex pl-10 text-[10px] font-mono text-zinc-600">
                  {Array.from({ length: 15 }, (_, f) => (
                    <div key={f} className="flex-1 text-center">
                      {f === 0 ? 'OPEN' : f}
                    </div>
                  ))}
                </div>
                {[...stringsMidi].reverse().map((openM, revIdx) => {
                  const sIdx = stringsMidi.length - 1 - revIdx;
                  return (
                    <div key={sIdx} className="flex items-center h-6">
                      <span className="w-10 shrink-0 font-mono text-[11px] text-zinc-500 text-center">
                        {midiToNoteName(openM)}
                      </span>
                      <div className="flex flex-1 h-full items-center bg-white/[0.02] rounded">
                        {Array.from({ length: 15 }, (_, f) => {
                          const key = `${sIdx}-${f}`;
                          const isPicked = selectedFrets.has(key);
                          const pc = mod12(openM + f);
                          return (
                            <button
                              key={f}
                              onClick={() => toggleNeckCell(sIdx, f)}
                              className={`flex-1 h-full border-r border-white/[0.06] flex items-center justify-center cursor-pointer transition ${
                                f === 0 ? 'border-r-2 border-zinc-400/70' : ''
                              }`}
                            >
                              <span
                                className={`h-5 w-5 rounded-full font-mono text-[10px] flex items-center justify-center transition ${
                                  isPicked
                                    ? 'bg-amber-400 text-zinc-950 font-bold scale-105'
                                    : 'text-zinc-600 hover:bg-zinc-800 hover:text-zinc-200'
                                }`}
                              >
                                {noteName(pc)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Results Grid: Detected Chords + Detected Scales + Progression Key Detector */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Detected Chords */}
              <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 space-y-2.5">
                <div className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                  <Music2 className="h-3.5 w-3.5" /> Identified Chords
                </div>
                {reverseChords.length > 0 ? (
                  <div className="space-y-1.5">
                    {reverseChords.map((c) => (
                      <div
                        key={c.symbol}
                        className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-zinc-900/70 px-3 py-1.5 text-xs"
                      >
                        <span className="font-display font-bold text-white">{c.symbol}</span>
                        <span className="text-[11px] text-zinc-400">{c.label}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500">Pick 2+ notes on the neck to identify a chord.</p>
                )}
              </div>

              {/* Detected Scales */}
              <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 space-y-2.5">
                <div className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" /> Matching Scales (Click to Load)
                </div>
                {reverseScales.length > 0 ? (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                    {reverseScales.map((m) => (
                      <button
                        key={`${m.rootPc}-${m.scale.id}`}
                        onClick={() => onApplyScale(m.rootPc, m.scale.id)}
                        className="w-full flex items-center justify-between rounded-lg border border-white/[0.06] bg-zinc-900/70 px-3 py-1.5 text-xs hover:border-amber-400/50 transition cursor-pointer"
                      >
                        <span className="font-medium text-zinc-100">
                          {m.rootName} {m.scale.name}
                        </span>
                        <span
                          className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                            m.exactFit
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {m.fitPct}%
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500">Select notes above to detect scales.</p>
                )}
              </div>

              {/* What Key / Scale Fits My Chords */}
              <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 space-y-2.5">
                <div className="text-xs font-semibold text-sky-400">What Key Fits My Chords?</div>
                <input
                  type="text"
                  value={chordQueryText}
                  onChange={(e) => setChordQueryText(e.target.value)}
                  placeholder="Type chords: Am F C G"
                  className="w-full rounded-lg border border-white/[0.08] bg-zinc-900 px-3 py-1.5 text-xs font-mono text-white focus:border-sky-400/60 focus:outline-none"
                />
                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                  {progressionScaleMatches.slice(0, 5).map((m) => (
                    <button
                      key={`${m.rootPc}-${m.scale.id}`}
                      onClick={() => onApplyScale(m.rootPc, m.scale.id)}
                      className="w-full flex items-center justify-between rounded-lg border border-white/[0.06] bg-zinc-900/70 px-3 py-1.5 text-xs hover:border-sky-400/50 transition cursor-pointer"
                    >
                      <span className="text-zinc-200">
                        {m.rootName} {m.scale.name}
                      </span>
                      <span className="flex items-center gap-1 font-mono text-[10px] text-sky-300">
                        {m.score}% <ArrowRight className="h-3 w-3" />
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 2. NOTE MACHINE (Quinn Fetrow style) */}
        {tab === 'note-machine' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Note Machine — Memorize Every Fret
                </h3>
                <p className="text-xs text-zinc-400">
                  Pick a note to see every location on the neck, or enable Drill Mode and click all{' '}
                  <strong className="text-amber-400">{totalTargetOccurrences}</strong> positions of{' '}
                  <strong className="text-amber-400">{noteName(targetNotePc)}</strong> from memory!
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setTargetNotePc(Math.floor(Math.random() * 12));
                    setFoundDrillKeys(new Set());
                  }}
                  className="rounded-lg border border-white/[0.08] bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                >
                  Random Note
                </button>
                <button
                  onClick={() => {
                    setNoteDrillHidden((v) => !v);
                    setFoundDrillKeys(new Set());
                  }}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    noteDrillHidden
                      ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300'
                      : 'border-white/[0.08] bg-zinc-950 text-zinc-300'
                  }`}
                >
                  {noteDrillHidden
                    ? `Drill ON (${foundDrillKeys.size}/${totalTargetOccurrences})`
                    : 'Start Memory Drill'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {NOTES_SHARP.map((n, pc) => (
                <button
                  key={n}
                  onClick={() => {
                    setTargetNotePc(pc);
                    setFoundDrillKeys(new Set());
                  }}
                  className={`h-8 min-w-[36px] rounded-lg px-2.5 font-mono text-xs font-bold cursor-pointer ${
                    targetNotePc === pc
                      ? 'bg-amber-400 text-zinc-950'
                      : 'bg-zinc-950 text-zinc-400 border border-white/[0.06] hover:text-white'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#0a0a0d] p-3">
              <div className="min-w-[740px] select-none space-y-2">
                <div className="flex pl-10 text-[10px] font-mono text-zinc-600">
                  {Array.from({ length: 13 }, (_, f) => (
                    <div key={f} className="flex-1 text-center">
                      {f === 0 ? 'OPEN' : f}
                    </div>
                  ))}
                </div>
                {[...stringsMidi].reverse().map((openM, revIdx) => {
                  const sIdx = stringsMidi.length - 1 - revIdx;
                  return (
                    <div key={sIdx} className="flex items-center h-7">
                      <span className="w-10 shrink-0 font-mono text-[11px] text-zinc-500 text-center">
                        {midiToNoteName(openM)}
                      </span>
                      <div className="flex flex-1 h-full items-center bg-white/[0.02] rounded">
                        {Array.from({ length: 13 }, (_, f) => {
                          const key = `${sIdx}-${f}`;
                          const midi = openM + f;
                          const isTarget = mod12(midi) === targetNotePc;
                          const isFound = foundDrillKeys.has(key);
                          const showDot = noteDrillHidden ? isFound : isTarget;

                          return (
                            <button
                              key={f}
                              onClick={() => {
                                audioEngine.playGuitarNote(midi, 0.8, 0.35);
                                if (noteDrillHidden && isTarget) {
                                  setFoundDrillKeys((prev) => new Set(prev).add(key));
                                }
                              }}
                              className={`flex-1 h-full border-r border-white/[0.06] flex items-center justify-center cursor-pointer ${
                                f === 0 ? 'border-r-2 border-zinc-400/70' : ''
                              }`}
                            >
                              {showDot && (
                                <span className="h-6 w-6 rounded-full bg-amber-400 text-zinc-950 font-mono text-[11px] font-bold flex items-center justify-center">
                                  {noteName(targetNotePc)}
                                </span>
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
          </div>
        )}

        {/* 3. ARPEGGIO MACHINE (Circle of Fifths + Custom Interval Builder) */}
        {tab === 'arpeggio-machine' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Arpeggio Machine — Custom Intervals & Circle of Fifths Flow
                </h3>
                <p className="text-xs text-zinc-400">
                  Toggle any intervals to build custom arpeggios and step through the Circle of Fifths.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => stepCircleOfFifths(-1)}
                  className="rounded-lg border border-white/[0.08] bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                >
                  ← Prev 5th
                </button>
                <span className="font-mono text-sm font-bold text-amber-400 px-2">
                  Root: {noteName(arpRootPc)}
                </span>
                <button
                  onClick={() => stepCircleOfFifths(1)}
                  className="rounded-lg border border-white/[0.08] bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                >
                  Next 5th →
                </button>
                <button
                  onClick={playCustomArp}
                  className="flex items-center gap-1 rounded-lg bg-zinc-100 text-zinc-950 px-3 py-1.5 text-xs font-semibold hover:bg-white cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5" /> Hear Arp
                </button>
              </div>
            </div>

            {/* Interval Toggles */}
            <div className="flex flex-wrap gap-1.5">
              {INTERVAL_NAMES.map((label, iv) => {
                const active = arpIntervals.includes(iv);
                return (
                  <button
                    key={label}
                    onClick={() => {
                      if (iv === 0) return;
                      setArpIntervals((prev) =>
                        prev.includes(iv) ? prev.filter((x) => x !== iv) : [...prev, iv]
                      );
                    }}
                    className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition cursor-pointer ${
                      iv === 0
                        ? 'border-amber-400 bg-amber-400 text-zinc-950 font-bold'
                        : active
                          ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-300'
                          : 'border-white/[0.07] bg-zinc-950 text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    {label} ({noteName(arpRootPc + iv)})
                  </button>
                );
              })}
            </div>

            {/* Live Fretboard Map of Custom Arpeggio */}
            <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#0a0a0d] p-3">
              <div className="min-w-[780px] select-none space-y-2">
                <div className="flex pl-10 text-[10px] font-mono text-zinc-600">
                  {Array.from({ length: 16 }, (_, f) => (
                    <div key={f} className="flex-1 text-center">
                      {f === 0 ? 'OPEN' : f}
                    </div>
                  ))}
                </div>
                {[...stringsMidi].reverse().map((openM, revIdx) => {
                  const sIdx = stringsMidi.length - 1 - revIdx;
                  return (
                    <div key={sIdx} className="flex items-center h-7">
                      <span className="w-10 shrink-0 font-mono text-[11px] text-zinc-500 text-center">
                        {midiToNoteName(openM)}
                      </span>
                      <div className="flex flex-1 h-full items-center bg-white/[0.02] rounded">
                        {Array.from({ length: 16 }, (_, f) => {
                          const midi = openM + f;
                          const iv = mod12(midi - arpRootPc);
                          const inArp = arpIntervals.includes(iv);
                          return (
                            <button
                              key={f}
                              onClick={() => audioEngine.playGuitarNote(midi, 0.9, 0.38)}
                              className={`flex-1 h-full border-r border-white/[0.06] flex items-center justify-center cursor-pointer ${
                                f === 0 ? 'border-r-2 border-zinc-400/70' : ''
                              }`}
                            >
                              {inArp && (
                                <span
                                  className={`h-6 w-6 rounded-full font-mono text-[10px] font-bold flex items-center justify-center ${
                                    iv === 0
                                      ? 'bg-amber-400 text-zinc-950'
                                      : 'bg-emerald-400 text-zinc-950'
                                  }`}
                                >
                                  {INTERVAL_NAMES[iv]}
                                </span>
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
          </div>
        )}
      </div>
    </div>
  );
};

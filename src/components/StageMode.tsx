import React, { useCallback, useEffect } from 'react';
import { X } from 'lucide-react';
import { SCALES, mod12, noteName, shouldUseFlats } from '../engine/theory';

interface StageModeProps {
  stringsMidi: number[];
  activeChord: { symbol: string; rootPc: number; bassPc: number; intervals: number[]; qualityLabel: string } | null;
  nextChord: { symbol: string; rootPc: number; bassPc: number; intervals: number[]; qualityLabel: string } | null;
  bpm: number;
  onClose: () => void;
}

const MAX_FRETS = 15;
const DOT_FRETS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24]);

export const StageMode: React.FC<StageModeProps> = ({
  stringsMidi,
  activeChord,
  nextChord,
  bpm,
  onClose,
}) => {
  const rootPc = mod12(stringsMidi[0] ?? 64);
  const scale = SCALES[0];
  const preferFlats = shouldUseFlats(rootPc, false);

  const scalePcSet = new Set(scale.intervals.map((i) => mod12(rootPc + i)));
  const chordPcSet = new Set(activeChord?.intervals.map((i) => mod12(activeChord.rootPc + i)) ?? []);
  const nextPcSet = new Set(nextChord?.intervals.map((i) => mod12(nextChord.rootPc + i)) ?? []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleBackdrop = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.target === e.currentTarget) onClose();
    },
    [onClose]
  );

  const openLabel = (midi: number) => noteName(midi, preferFlats).replace(/\d/, '');

  const frets = Array.from({ length: MAX_FRETS + 1 }, (_, f) => f);

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col bg-[#000] text-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
      onMouseDown={handleBackdrop}
    >
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.12] bg-black/80 backdrop-blur-md">
        <div className="flex flex-wrap items-baseline gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-mono text-zinc-500 tracking-wider uppercase">stage mode</span>
            <span className="text-5xl font-bold text-white">{activeChord?.symbol ?? '—'}</span>
            {activeChord && (
              <span className="text-[11px] text-zinc-400">{activeChord.qualityLabel} · root {noteName(activeChord.rootPc, preferFlats)}</span>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[10px] text-zinc-500">Next</span>
            <span className="text-2xl font-semibold text-cyan-300">{nextChord?.symbol ?? '—'}</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[10px] text-zinc-500">Tempo</span>
            <span className="text-2xl font-mono font-bold text-amber-400">{bpm} BPM</span>
          </div>
          <div className="flex flex-col gap-1 text-[11px] text-zinc-500">
            <span>Scale: {scale.name}</span>
            <span>Root: {noteName(rootPc, preferFlats)}</span>
          </div>
        </div>
        <button
          onClick={onClose}
          aria-label="Close stage mode"
          className="flex items-center justify-center w-9 h-9 rounded-full border border-white/[0.15] bg-white/[0.08] text-white hover:bg-white/[0.16] transition"
        >
          <X className="h-5 w-5" />
        </button>
      </header>

      <div className="flex-1 overflow-x-auto overflow-y-auto px-4 py-4">
        <div className="min-w-[720px] max-w-[2400px] select-none">
          <div className="flex items-start mb-2">
            <div className="w-10 shrink-0 text-center text-[10px] font-mono text-zinc-600">STR</div>
            <div className="flex-1 flex">
              {frets.map((fret) => (
                <div
                  key={fret}
                  className={`flex-1 text-center font-mono text-[10px] max-w-[44px] ${
                    fret === 0 ? 'text-zinc-700 font-semibold' : fret % 3 === 0 ? 'text-zinc-400 font-semibold' : 'text-zinc-500'
                  }`}
                >
                  {fret}
                </div>
              ))}
            </div>
          </div>

          <div className="relative rounded-xl border border-white/[0.12] bg-[#0a0a0a]/50">
            <div className="pointer-events-none absolute inset-0 flex pl-10">
              {frets.map((fret) => (
                <div key={fret} className={`flex-1 flex flex-col items-center justify-center relative max-w-[44px]`}>
                  {DOT_FRETS.has(fret) && fret !== 12 && fret !== 24 && (
                    <div className="h-2 w-2 rounded-full bg-white/[0.14]" />
                  )}
                  {(fret === 12 || fret === 24) && (
                    <div className="flex flex-col gap-10">
                      <div className="h-2 w-2 rounded-full bg-white/[0.22]" />
                      <div className="h-2 w-2 rounded-full bg-white/[0.22]" />
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="relative z-10 flex flex-col gap-1.5">
              {stringsMidi.map((openMidi, sIdx) => (
                <div key={sIdx} className="relative flex items-center h-7">
                  <div className="w-10 shrink-0 text-center font-mono text-[10px] font-semibold text-zinc-500">
                    {openLabel(openMidi)}
                  </div>
                  <div className="pointer-events-none absolute left-10 right-0 top-1/2 -translate-y-1/2 h-[1.5px] bg-white/[0.14]" />
                  <div className="flex flex-1 h-full items-center">
                    {frets.map((fret) => {
                      const midi = openMidi + fret;
                      const pc = mod12(midi);
                      const isRoot = pc === rootPc;
                      const isChord = chordPcSet.has(pc);
                      const isNext = nextPcSet.has(pc) && !isChord;
                      const inScale = scalePcSet.has(pc);

                      let dotClass = 'bg-zinc-800 text-zinc-400 border border-zinc-700';
                      if (isRoot) {
                        dotClass = 'bg-amber-500 text-black border border-amber-300 font-bold';
                      } else if (isChord) {
                        dotClass = 'bg-emerald-500 text-black border border-emerald-300 font-bold';
                      } else if (isNext) {
                        dotClass = 'bg-cyan-400 text-black border border-cyan-200 font-bold';
                      }

                      const showDot = isRoot || isChord || isNext || inScale;

                      return (
                        <div
                          key={fret}
                          className={`relative flex-1 h-full flex items-center justify-center border-r border-white/[0.07] ${
                            fret === 0
                              ? 'max-w-[44px] border-r-[3px] border-zinc-700/60 bg-black/30'
                              : ''
                          }`}
                        >
                          {showDot ? (
                            <span
                              title={`${noteName(pc, preferFlats)} · fret ${fret}`}
                              className={`relative z-10 flex items-center justify-center rounded-full border transition cursor-default ${
                                fret === 0 ? 'h-4.5 min-w-[22px] px-0.5' : 'h-5 w-5'
                              } text-[9px] font-mono ${dotClass}`}
                            >
                              {noteName(pc, preferFlats)[0]}
                            </span>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[10px] text-zinc-500">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-amber-500 border border-amber-300" /> Root
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-emerald-500 border border-emerald-300" /> Chord
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-cyan-400 border border-cyan-200" /> Next
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-zinc-800 border border-zinc-700" /> Scale
            </span>
            <span>Tap any fret — Esc or × to close</span>
          </div>
        </div>
      </div>
    </div>
  );
};

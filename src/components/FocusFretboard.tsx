import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { StudyNote, PhraseContour } from '../engine/studyTypes';
import { CONTOUR_META, describeBendTarget, stringLabel, techniqueLabel } from '../engine/coaching';
import { mod12, noteName, shouldUseFlats } from '../engine/theory';

export interface FocusFretboardProps {
  stringsMidi: number[];
  rootPc: number;
  scaleIntervals: number[];
  preferFlats?: boolean;
  notes?: StudyNote[];
  activeNote?: StudyNote | null;
  boxMin?: number;
  boxMax?: number;
  boxNumber?: number;
  boxLabel?: string;
  phraseLabel?: string;
  phraseContour?: PhraseContour;
  contourPoints?: number[];
  chordLabel?: string;
  showFingers?: boolean;
  leftHanded?: boolean;
  isPlaying?: boolean;
  onBoxChange?: (minFret: number, maxFret: number) => void;
}

const FRET_COUNT = 5;

export const FocusFretboard: React.FC<FocusFretboardProps> = ({
  stringsMidi,
  rootPc,
  scaleIntervals,
  preferFlats,
  notes = [],
  activeNote = null,
  boxMin,
  boxMax,
  boxNumber,
  boxLabel,
  phraseLabel,
  phraseContour,
  contourPoints = [],
  chordLabel,
  showFingers = true,
  leftHanded = false,
  isPlaying = false,
  onBoxChange,
}) => {
  const numStrings = Math.max(4, stringsMidi.length);
  const flats = preferFlats ?? shouldUseFlats(rootPc, false);
  const scalePcs = useMemo(
    () => new Set(scaleIntervals.map((iv) => mod12(rootPc + iv))),
    [rootPc, scaleIntervals],
  );

  const deriveStart = (): number => {
    const lo = boxMin ?? (activeNote ? Math.max(0, activeNote.fret - 1) : 0);
    if (activeNote) {
      const hi = boxMin !== undefined ? Math.min(24, boxMin + FRET_COUNT - 1) : lo + FRET_COUNT - 1;
      if (activeNote.fret >= lo && activeNote.fret <= hi) return Math.max(0, Math.min(24 - FRET_COUNT, lo));
      return Math.max(0, Math.min(24 - FRET_COUNT, activeNote.fret - 2));
    }
    return Math.max(0, Math.min(24 - FRET_COUNT, lo));
  };

  const [viewStart, setViewStart] = useState<number>(deriveStart);
  const desiredStart = deriveStart();
  const lastAutoRef = useRef(desiredStart);

  useEffect(() => {
    if (desiredStart !== lastAutoRef.current) {
      lastAutoRef.current = desiredStart;
      setViewStart(desiredStart);
    }
  }, [desiredStart]);

  const updateView = (next: number, notify = true) => {
    const clamped = Math.max(0, Math.min(24 - FRET_COUNT, Math.round(next)));
    setViewStart(clamped);
    lastAutoRef.current = clamped;
    if (notify) onBoxChange?.(clamped, clamped + FRET_COUNT - 1);
  };

  const miniRef = useRef<SVGSVGElement | null>(null);
  const handleMiniPointer = (event: React.PointerEvent<SVGSVGElement>) => {
    event.preventDefault();
    const svg = miniRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const moveTo = (clientX: number) => {
      const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const fret = Math.floor(frac * 25); // 0..24
      updateView(fret - 2);
    };
    moveTo(event.clientX);
    const move = (ev: PointerEvent) => moveTo(ev.clientX);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const displayFrets = useMemo(() => {
    const list: number[] = [];
    for (let i = 0; i < FRET_COUNT; i++) {
      const f = viewStart + i;
      if (f >= 0 && f <= 24) list.push(f);
    }
    return leftHanded ? [...list].reverse() : list;
  }, [viewStart, leftHanded]);

  const effectiveBoxLabel = boxLabel ?? `BOX ${boxNumber ?? 1} · ${viewStart}–${viewStart + FRET_COUNT - 1}`;
  const contourMeta = phraseContour ? CONTOUR_META[phraseContour] : null;

  // Phrase context notes (only notes from the active phrase get amber pills).
  const phraseNotes = useMemo(() => {
    if (notes.length === 0) return [];
    if (!activeNote) return notes.slice(0, boxMax !== undefined ? 16 : 12);
    if (typeof activeNote.phraseIndex !== 'number') return [activeNote];
    return notes.filter((n) => n.phraseIndex === activeNote.phraseIndex);
  }, [notes, activeNote, boxMax]);

  const contextMap = useMemo(() => {
    const map = new Map<string, StudyNote>();
    for (const n of phraseNotes) map.set(`${n.stringIndex}-${n.fret}`, n);
    return map;
  }, [phraseNotes]);

  /* ------------------------- Hero neck geometry ------------------------- */
  const W = 840;
  const top = 44;
  const rowGap = 32;
  const left = 68;
  const right = 14;
  const bottomPad = 36;
  const H = top + (numStrings - 1) * rowGap + bottomPad;
  const neckW = W - left - right;
  const colW = neckW / FRET_COUNT;

  const rowY = (stringIdx: number): number => top + (numStrings - 1 - stringIdx) * rowGap;
  const fretX = (fret: number): number => {
    const visualIndex = leftHanded ? FRET_COUNT - 1 - (fret - viewStart) : fret - viewStart;
    return left + (visualIndex + 0.5) * colW;
  };

  const activeOnString = activeNote && activeNote.fret >= viewStart && activeNote.fret <= viewStart + FRET_COUNT - 1
    ? activeNote
    : null;
  const ghostTargetFret = activeOnString && activeOnString.bend > 0 ? activeOnString.fret + activeOnString.bend : null;
  const ghostVisible = ghostTargetFret !== null && ghostTargetFret <= 24 && ghostTargetFret >= 0 &&
    ghostTargetFret >= viewStart && ghostTargetFret <= viewStart + FRET_COUNT - 1;

  const targetDesc = activeNote ? describeBendTarget(activeNote, flats) : null;

  const sparklinePath = useMemo(() => {
    if (phraseContour === 'pulsing-bend') {
      // Smooth upward bend into wavy pulsing vibrato sine
      return 'M 4 21 Q 28 21 44 10 T 62 7 Q 70 11 78 7 Q 86 3 94 7 Q 102 11 110 7 Q 116 4 120 7';
    }
    if (phraseContour === 'bend-half' || phraseContour === 'bend-whole') {
      // Smooth upward bend arc
      return 'M 4 21 C 36 21, 58 6, 118 5';
    }
    if (phraseContour === 'rolling-pulloffs') {
      // Cascading legato descending steps
      return 'M 4 6 Q 18 6 24 11 Q 36 10 46 15 Q 60 14 72 19 Q 92 18 118 22';
    }
    if (phraseContour === 'bluesy-descent') {
      // Smooth descending phrase curve
      return 'M 4 6 C 40 7, 74 20, 118 21';
    }
    if (contourPoints.length >= 2) {
      const w = 120;
      const h = 26;
      return contourPoints
        .map((v, i) => {
          const x = 4 + (i / (contourPoints.length - 1)) * (w - 8);
          const y = h - 4 - (Math.max(0, Math.min(100, v)) / 100) * (h - 8);
          return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
        })
        .join(' ');
    }
    return '';
  }, [phraseContour, contourPoints]);

  /* ---------------------- Telemetry (never empty) ------------------------- */
  const telemetryNote = activeNote ?? phraseNotes[0] ?? notes[0] ?? null;
  const telemetryTarget = activeNote
    ? targetDesc?.label ?? noteName(mod12(activeNote.midi), flats)
    : telemetryNote
      ? noteName(mod12(telemetryNote.midi), flats)
      : `${noteName(mod12(rootPc), flats)} (root)`;
  const telemetryStringFret = telemetryNote
    ? `${stringLabel(telemetryNote.stringIndex, stringsMidi)} · ${telemetryNote.fret}`
    : `${stringLabel(Math.max(0, numStrings - 1), stringsMidi)} · ${viewStart}`;
  const telemetryTechnique = telemetryNote ? techniqueLabel(telemetryNote) : 'Sustain';
  const telemetryChord =
    chordLabel ??
    activeNote?.chord ??
    phraseNotes.find((n) => n.chord)?.chord ??
    noteName(mod12(rootPc), flats);

  /* --------------------------- Mini-map geometry -------------------------- */
  const mmW = 1120;
  const mmH = 74;
  const mmNeckH = 54;
  const mmLeft = 14;
  const mmFretW = (mmW - mmLeft - 10) / 25;
  const mmX = (fret: number) => mmLeft + (fret + 0.5) * mmFretW;
  const mmRowGap = (mmNeckH - 14) / Math.max(1, numStrings - 1);
  const mmY = (stringIdx: number) => 8 + (numStrings - 1 - stringIdx) * mmRowGap;
  const MINI_LABEL_FRETS = [1, 3, 5, 7, 9, 12, 15, 17, 19, 22];

  return (
    <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] overflow-hidden shadow-[0_12px_32px_-18px_rgba(0,0,0,0.72)]">
      {/* Phrase contour header */}
      {(phraseLabel || sparklinePath || effectiveBoxLabel) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-2.5">
          <div className="flex items-center gap-3 min-w-0">
            {sparklinePath && (
              <svg width="124" height="26" viewBox="0 0 124 26" className="shrink-0" aria-hidden="true">
                <path
                  d={sparklinePath}
                  fill="none"
                  stroke="#f5b942"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
            <div className="min-w-0">
              <div className="font-display text-sm font-bold text-[#f4f4f6] truncate flex items-center gap-1.5">
                <span className="text-[#f5b942]">{contourMeta?.symbol ?? '♪'}</span>
                {phraseLabel ?? contourMeta?.label ?? 'Focus phrase'}
              </div>
              <div className="text-[10px] font-mono text-[#64748b]">
                {effectiveBoxLabel} · auto-zoomed study neck
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {chordLabel && (
              <span className="rounded-md border border-[#10b981]/35 bg-[#10b981]/10 px-2 py-0.5 font-mono text-[11px] font-bold text-[#10b981]">
                {chordLabel}
              </span>
            )}
            <span className="rounded-md border border-[#f5b942]/35 bg-[#f5b942]/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#f5b942]">
              {effectiveBoxLabel}
            </span>
          </div>
        </div>
      )}

      {/* Full-width 24-fret mini-map */}
      <div className="px-4 pt-3">
        <svg
          ref={miniRef}
          viewBox={`0 0 ${mmW} ${mmH}`}
          className="w-full h-auto cursor-ew-resize select-none touch-none rounded-lg border border-white/[0.07] bg-[#08090c]"
          onPointerDown={handleMiniPointer}
          role="img"
          aria-label="Full neck mini map with sliding focus viewport"
        >
          {/* fret wires */}
          {Array.from({ length: 26 }, (_, f) => (
            <line
              key={`mm-fret-${f}`}
              x1={mmLeft + f * mmFretW}
              x2={mmLeft + f * mmFretW}
              y1="4"
              y2={mmNeckH}
              stroke={f === 0 ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.08)'}
              strokeWidth={f === 0 ? 2 : 1}
            />
          ))}
          {/* strings + scale dots */}
          {stringsMidi.map((openMidi, sIdx) => {
            const y = mmY(sIdx);
            return (
              <g key={`mm-string-${sIdx}`}>
                <line x1={mmLeft} x2={mmW - 10} y1={y} y2={y} stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
                {Array.from({ length: 25 }, (_, fret) => {
                  const pc = mod12(openMidi + fret);
                  if (!scalePcs.has(pc)) return null;
                  const isRoot = pc === mod12(rootPc);
                  return (
                    <circle
                      key={`mm-dot-${sIdx}-${fret}`}
                      cx={mmX(fret)}
                      cy={y}
                      r={isRoot ? 3.2 : 2.1}
                      fill={isRoot ? '#10b981' : 'rgba(156,163,175,0.48)'}
                    />
                  );
                })}
              </g>
            );
          })}
          {/* active note marker */}
          {activeNote && activeNote.stringIndex < numStrings && (
            <circle
              cx={mmX(Math.max(0, Math.min(24, activeNote.fret)))}
              cy={mmY(activeNote.stringIndex)}
              r="5.2"
              fill="#f5b942"
            />
          )}
          {/* glowing emerald sliding viewport frame */}
          <rect
            x={mmLeft + viewStart * mmFretW}
            y="2"
            width={FRET_COUNT * mmFretW}
            height={mmNeckH - 2}
            rx="4"
            fill="rgba(16,185,129,0.12)"
            stroke="#10b981"
            strokeWidth="2"
            style={{ filter: 'drop-shadow(0 0 6px rgba(16,185,129,0.7))' }}
          />
          {/* Fret numbers underneath */}
          {MINI_LABEL_FRETS.map((f) => (
            <text
              key={`mm-lbl-${f}`}
              x={mmX(f)}
              y={mmH - 5}
              textAnchor="middle"
              fontSize="10"
              fontFamily="monospace"
              fill={f >= viewStart && f <= viewStart + FRET_COUNT - 1 ? '#10b981' : '#64748b'}
              fontWeight={f >= viewStart && f <= viewStart + FRET_COUNT - 1 ? 'bold' : 'normal'}
            >
              {f}
            </text>
          ))}
        </svg>
      </div>

      {/* Giant zoomed 5-fret hero neck */}
      <div className="px-4 py-3 overflow-x-auto">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full min-w-[680px] select-none"
          role="img"
          aria-label={`Zoomed fretboard frets ${viewStart} to ${viewStart + FRET_COUNT - 1}`}
        >
          <defs>
            <linearGradient id="focus-neck-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#1a1a20" />
              <stop offset="0.55" stopColor="#101014" />
              <stop offset="1" stopColor="#16161c" />
            </linearGradient>
            <filter id="focus-glow" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Fretboard body */}
          <rect x={left} y={top - 18} width={neckW} height={(numStrings - 1) * rowGap + 36} rx="12" fill="url(#focus-neck-grad)" stroke="rgba(255,255,255,0.09)" />
          {/* Fret numbers */}
          {displayFrets.map((fret) => (
            <text
              key={`fret-num-${fret}`}
              x={fretX(fret)}
              y={16}
              textAnchor="middle"
              fontSize="11"
              fontFamily="monospace"
              fill="#a1a1aa"
              fontWeight="bold"
            >
              {fret}
            </text>
          ))}
          {/* Fret wires */}
          {Array.from({ length: FRET_COUNT + 1 }, (_, i) => {
            const x = left + i * colW;
            return (
              <line
                key={`wire-${i}`}
                x1={x}
                x2={x}
                y1={top - 16}
                y2={top + (numStrings - 1) * rowGap + 16}
                stroke={i === 0 ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.14)'}
                strokeWidth={i === 0 ? 3 : 1.4}
              />
            );
          })}
          {/* Inlay dots */}
          {displayFrets.map((fret) => {
            if (![3, 5, 7, 9, 12, 15, 17, 19, 21, 24].includes(fret)) return null;
            const cx = fretX(fret);
            const cy = top + ((numStrings - 1) * rowGap) / 2;
            if (fret === 12 || fret === 24) {
              return (
                <g key={`inlay-${fret}`} opacity="0.22">
                  <circle cx={cx} cy={cy - rowGap * 0.7} r="4" fill="#e4e4e7" />
                  <circle cx={cx} cy={cy + rowGap * 0.7} r="4" fill="#e4e4e7" />
                </g>
              );
            }
            return <circle key={`inlay-${fret}`} cx={cx} cy={cy} r="4" fill="#e4e4e7" opacity="0.16" />;
          })}

          {/* Strings (with live physical bend deflection) */}
          {stringsMidi.map((openMidi, sIdx) => {
            const y = rowY(sIdx);
            const bendingHere = activeOnString && activeOnString.stringIndex === sIdx && activeOnString.bend > 0;
            const thickness = 1.2 + (sIdx === 0 ? 1.1 : sIdx < 3 ? 0.6 : 0);
            let d = `M ${left} ${y} L ${W - right} ${y}`;
            let deflect = 0;
            let xn = 0;
            if (bendingHere && activeOnString) {
              xn = fretX(activeOnString.fret);
              deflect = activeOnString.bend === 2 ? 18 : 11;
              const lift = deflect;
              d = `M ${left} ${y} L ${xn - colW * 0.42} ${y} Q ${xn - 10} ${y - lift} ${xn} ${y - lift} Q ${xn + 14} ${y - lift * 0.82} ${xn + colW * 0.4} ${y} L ${W - right} ${y}`;
            }
            return (
              <g key={`string-${sIdx}`}>
                <path
                  d={d}
                  fill="none"
                  stroke={bendingHere ? '#fbbf24' : sIdx < 3 ? '#a1a1aa' : '#d4d4d8'}
                  strokeWidth={bendingHere ? thickness + 1 : thickness}
                  opacity={bendingHere ? 0.98 : 0.55}
                  style={bendingHere ? { filter: 'drop-shadow(0 0 5px rgba(251,191,36,0.85))' } : undefined}
                />
                <text
                  x={left - 10}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fontFamily="monospace"
                  fill="#a1a1aa"
                >
                  {openMidi >= 0 ? stringLabel(sIdx, stringsMidi) : ''}
                </text>
              </g>
            );
          })}

          {/* Scale tones + decoded phrase notes */}
          {stringsMidi.map((openMidi, sIdx) =>
            displayFrets.map((fret) => {
              const midi = openMidi + fret;
              const pc = mod12(midi);
              const inScale = scalePcs.has(pc);
              const isRoot = pc === mod12(rootPc);
              const mapped = contextMap.get(`${sIdx}-${fret}`);
              const isActive =
                activeNote !== null &&
                activeNote.stringIndex === sIdx &&
                activeNote.fret === fret;
              if (!inScale && !mapped && !isActive) return null;
              const cx = fretX(fret);
              const cy = rowY(sIdx);
              const name = noteName(pc, flats);
              if (isActive && activeNote) {
                return (
                  <g key={`note-${sIdx}-${fret}`}>
                    <circle cx={cx} cy={cy} r="23" fill="none" stroke="#f5b942" strokeWidth="2" className="fretlab-halo-ring" />
                    <circle cx={cx} cy={cy} r="17" fill="#f5b942" stroke="#fde68a" strokeWidth="2" filter="url(#focus-glow)" />
                    <text x={cx} y={cy + 4} textAnchor="middle" fontSize="11" fontWeight="bold" fill="#08090c" fontFamily="monospace">
                      {name}
                    </text>
                    {showFingers && activeNote.finger && (
                      <g>
                        <circle cx={cx + 16} cy={cy - 15} r="9" fill="#08090c" stroke="#f5b942" strokeWidth="1.5" />
                        <text x={cx + 16} y={cy - 12} textAnchor="middle" fontSize="9" fontWeight="bold" fill="#f5b942" fontFamily="monospace">
                          {activeNote.finger}
                        </text>
                      </g>
                    )}
                  </g>
                );
              }
              if (mapped) {
                return (
                  <g key={`note-${sIdx}-${fret}`} opacity="0.88">
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isRoot ? 14 : 12}
                      fill={isRoot ? 'rgba(16,185,129,0.16)' : '#171a23'}
                      stroke={isRoot ? '#10b981' : 'rgba(255,255,255,0.16)'}
                      strokeWidth={isRoot ? 2 : 1.2}
                    />
                    <text
                      x={cx}
                      y={cy + 3.5}
                      textAnchor="middle"
                      fontSize={isRoot ? 10 : 9.5}
                      fontWeight={isRoot ? 'bold' : 'medium'}
                      fill={isRoot ? '#6ee7b7' : '#9ca3af'}
                      fontFamily="monospace"
                    >
                      {name}
                    </text>
                  </g>
                );
              }
              return (
                <g key={`scale-${sIdx}-${fret}`} opacity={isRoot ? 1 : 0.85}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isRoot ? 14 : 11}
                    fill={isRoot ? 'rgba(16,185,129,0.16)' : 'rgba(39,39,42,0.72)'}
                    stroke={isRoot ? '#34d399' : 'rgba(255,255,255,0.1)'}
                    strokeWidth={isRoot ? 2 : 1}
                  />
                  <text
                    x={cx}
                    y={cy + 3.5}
                    textAnchor="middle"
                    fontSize={isRoot ? 10 : 9}
                    fontWeight={isRoot ? 'bold' : 'normal'}
                    fill={isRoot ? '#6ee7b7' : '#a1a1aa'}
                    fontFamily="monospace"
                  >
                    {name}
                  </text>
                </g>
              );
            }),
          )}

          {/* Ghost target ring for bends */}
          {ghostVisible && ghostTargetFret !== null && activeOnString && (
            <g className="fretlab-target-pulse">
              <circle
                cx={fretX(ghostTargetFret)}
                cy={rowY(activeOnString.stringIndex)}
                r="18"
                fill="rgba(251,191,36,0.06)"
                stroke="#fbbf24"
                strokeWidth="2"
                strokeDasharray="5 4"
              />
              <text
                x={fretX(ghostTargetFret)}
                y={rowY(activeOnString.stringIndex) - 24}
                textAnchor="middle"
                fontSize="9"
                fill="#fde68a"
                fontFamily="monospace"
                fontWeight="bold"
              >
                → {ghostTargetFret}
              </text>
            </g>
          )}

          {/* Bend direction arrow + vibrato pulse */}
          {activeOnString && activeOnString.bend > 0 && (() => {
            const xn = fretX(activeOnString.fret);
            const y = rowY(activeOnString.stringIndex);
            const deflect = activeOnString.bend === 2 ? 18 : 11;
            const baseY = y - deflect - 26;
            return (
              <g className={activeOnString.vibrato ? 'fretlab-bend-vibe' : 'fretlab-bend-arrow'}>
                <line x1={xn} y1={baseY} x2={xn} y2={baseY - 22} stroke="#fbbf24" strokeWidth="3" strokeLinecap="round" />
                <polyline
                  points={`${xn - 8},${baseY - 14} ${xn},${baseY - 26} ${xn + 8},${baseY - 14}`}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <text x={xn + 12} y={baseY - 14} fontSize="10" fill="#fbbf24" fontFamily="monospace" fontWeight="bold">
                  {activeOnString.bend === 2 ? 'b1 ↑' : 'b½ ↑'}
                  {activeOnString.vibrato ? ' ~' : ''}
                </text>
                {activeOnString.bendRelease && (
                  <text x={xn + 12} y={baseY - 2} fontSize="8" fill="#fcd34d" fontFamily="monospace">
                    release
                  </text>
                )}
              </g>
            );
          })()}
        </svg>
      </div>

      {/* Bottom live telemetry bar */}
      <div className="grid grid-cols-2 md:grid-cols-4 border-t border-white/[0.07] bg-[#0c0e13]">
        <div className="px-4 py-2.5 border-r border-b md:border-b-0 border-white/[0.07]">
          <div className="text-[9px] font-semibold tracking-[0.16em] text-[#64748b]">STRING · FRET</div>
          <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[#f4f4f6] truncate">
            {telemetryStringFret}
          </div>
        </div>
        <div className="px-4 py-2.5 border-r border-b md:border-b-0 border-white/[0.07]">
          <div className="text-[9px] font-semibold tracking-[0.16em] text-[#64748b]">NOTE / TARGET</div>
          <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[#f5b942] truncate">
            {telemetryTarget}
          </div>
        </div>
        <div className="px-4 py-2.5 border-r border-white/[0.07]">
          <div className="text-[9px] font-semibold tracking-[0.16em] text-[#64748b]">TECHNIQUE</div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-[#f4f4f6] truncate">
            {telemetryTechnique}
          </div>
        </div>
        <div className="px-4 py-2.5">
          <div className="text-[9px] font-semibold tracking-[0.16em] text-[#64748b]">CHORD</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-[#10b981] truncate">
            {telemetryChord}
          </div>
        </div>
      </div>
      {isPlaying && activeNote && (
        <div className="px-4 pb-2 text-[10px] text-amber-300/80 font-mono">
          ▶ live playhead {activeNote.startSec.toFixed(2)}s
        </div>
      )}
    </div>
  );
};

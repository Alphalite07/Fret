import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import type { StudyNote } from '../engine/studyTypes';
import type { ChordSegment } from '../engine/trackAnalyzer';
import { stringLabel } from '../engine/coaching';

export type RibbonArticulation = 'pick' | 'b½' | 'b1' | 'b½~' | 'b1~' | '~' | 'h' | 'p' | '/' | 'x';

const ARTICULATION_OPTIONS: { id: RibbonArticulation; label: string }[] = [
  { id: 'pick', label: 'Normal pick' },
  { id: 'b½', label: 'Half-step bend (b½)' },
  { id: 'b1', label: 'Whole-step bend (b1)' },
  { id: 'b½~', label: 'Half-step bend + vibrato' },
  { id: 'b1~', label: 'Whole-step bend + vibrato' },
  { id: '~', label: 'Vibrato (~)' },
  { id: 'h', label: 'Hammer-on (h)' },
  { id: 'p', label: 'Pull-off (p)' },
  { id: '/', label: 'Slide (/)' },
  { id: 'x', label: 'Mute (x)' },
];

function articulationOf(note: StudyNote): RibbonArticulation {
  if (note.muted) return 'x';
  if (note.bend === 1) return note.vibrato ? 'b½~' : 'b½';
  if (note.bend === 2) return note.vibrato ? 'b1~' : 'b1';
  if (note.vibrato) return '~';
  if (note.legato === 'h') return 'h';
  if (note.legato === 'p') return 'p';
  if (note.slide === '/') return '/';
  return 'pick';
}

function tokenFor(note: StudyNote, next: StudyNote | null): string {
  if (note.muted) return 'x';
  if (next && next.legato === 'p') return `${note.fret}p${next.fret}`;
  if (next && next.legato === 'h') return `${note.fret}h${next.fret}`;
  if (note.bend > 0) return `${note.fret}b${note.fret + note.bend}${note.vibrato ? '~' : ''}`;
  if (note.slide === '/' && next) return `${note.fret}/${next.fret}`;
  return `${note.fret}${note.vibrato ? '~' : ''}`;
}

export interface ScrollingTabRibbonProps {
  notes: StudyNote[];
  chords?: ChordSegment[];
  stringsMidi: number[];
  capo?: number;
  currentTime: number;
  durationSec: number;
  tuningLabel?: string;
  boxLabel?: string;
  title?: string;
  showFingers?: boolean;
  compact?: boolean;
  editable?: boolean;
  onEditNote?: (noteId: string, patch: Partial<StudyNote>) => void;
  onSeek?: (timeSec: number) => void;
}

const PLAYHEAD_FRAC = 0.36;

export const ScrollingTabRibbon: React.FC<ScrollingTabRibbonProps> = ({
  notes,
  chords = [],
  stringsMidi,
  capo = 0,
  currentTime,
  durationSec,
  tuningLabel,
  boxLabel,
  title,
  showFingers = true,
  compact = false,
  editable = false,
  onEditNote,
  onSeek,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const timeRef = useRef(currentTime);
  const [width, setWidth] = useState(900);
  const [displayTime, setDisplayTime] = useState(currentTime);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editString, setEditString] = useState(0);
  const [editFret, setEditFret] = useState(0);
  const [editArt, setEditArt] = useState<RibbonArticulation>('pick');

  const pxPerSec = compact ? 92 : 132;
  const rowH = compact ? 22 : 28;
  const headerH = compact ? 22 : 30;
  const stringCount = Math.max(4, stringsMidi.length);
  const staffHeight = stringCount * rowH;
  const totalHeight = headerH + staffHeight + 18;

  useEffect(() => {
    timeRef.current = currentTime;
  }, [currentTime]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const update = () => setWidth(Math.max(320, wrap.clientWidth));
    update();
    const obs = new ResizeObserver(update);
    obs.observe(wrap);
    return () => obs.disconnect();
  }, []);

  // rAF-synced horizontal scroll: fixed playhead, track glides underneath.
  useEffect(() => {
    let raf = 0;
    let lastState = -999;
    const tick = () => {
      const t = timeRef.current;
      const scroll = Math.max(0, t * pxPerSec - width * PLAYHEAD_FRAC);
      if (trackRef.current) {
        trackRef.current.style.transform = `translate3d(${-scroll.toFixed(2)}px,0,0)`;
      }
      if (Math.abs(t - lastState) > 0.025) {
        lastState = t;
        setDisplayTime(t);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [pxPerSec, width]);

  const sorted = useMemo(
    () => [...notes].sort((a, b) => a.startSec - b.startSec || a.stringIndex - b.stringIndex),
    [notes],
  );

  const nextByNote = useMemo(() => {
    const map = new Map<string, StudyNote | null>();
    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i];
      let next: StudyNote | null = null;
      for (let j = i + 1; j < sorted.length; j++) {
        if (sorted[j].startSec >= cur.startSec - 0.001) {
          next = sorted[j];
          break;
        }
      }
      map.set(cur.id, next);
    }
    return map;
  }, [sorted]);

  const trackWidth = Math.max(durationSec * pxPerSec + width * 0.9, width * 1.4);
  const playheadX = width * PLAYHEAD_FRAC;
  const activeIds = useMemo(() => {
    const set = new Set<string>();
    for (const n of sorted) {
      if (displayTime >= n.startSec - 0.02 && displayTime <= n.endSec + 0.02) set.add(n.id);
    }
    // If no note is sounding, still highlight the note closest to the playhead.
    if (set.size === 0) {
      let best: StudyNote | null = null;
      let bestDist = 0.45;
      for (const n of sorted) {
        const dist = Math.abs(n.startSec - displayTime);
        if (dist < bestDist) {
          bestDist = dist;
          best = n;
        }
      }
      if (best) set.add(best.id);
    }
    return set;
  }, [sorted, displayTime]);

  const editingNote = editingId ? sorted.find((n) => n.id === editingId) ?? null : null;

  const openEditor = (note: StudyNote) => {
    if (!editable || !onEditNote) return;
    setEditingId(note.id);
    setEditString(note.stringIndex);
    setEditFret(note.fret);
    setEditArt(articulationOf(note));
  };

  const applyEdit = () => {
    if (!editingNote || !onEditNote) return;
    const stringIndex = Math.max(0, Math.min(stringsMidi.length - 1, editString));
    const fret = Math.max(0, Math.min(24, editFret));
    const baseMidi = stringsMidi[stringIndex] + capo + fret;
    const patch: Partial<StudyNote> = {
      stringIndex,
      fret,
      baseMidi,
      bend: 0,
      vibrato: undefined,
      legato: undefined,
      slide: undefined,
      muted: undefined,
      midi: baseMidi,
    };
    switch (editArt) {
      case 'b½':
        patch.bend = 1;
        patch.midi = baseMidi + 1;
        break;
      case 'b1':
        patch.bend = 2;
        patch.midi = baseMidi + 2;
        break;
      case 'b½~':
        patch.bend = 1;
        patch.vibrato = true;
        patch.midi = baseMidi + 1;
        break;
      case 'b1~':
        patch.bend = 2;
        patch.vibrato = true;
        patch.midi = baseMidi + 2;
        break;
      case '~':
        patch.vibrato = true;
        break;
      case 'h':
        patch.legato = 'h';
        break;
      case 'p':
        patch.legato = 'p';
        break;
      case '/':
        patch.slide = '/';
        break;
      case 'x':
        patch.muted = true;
        break;
      default:
        break;
    }
    onEditNote(editingNote.id, patch);
    setEditingId(null);
  };

  const handleBackgroundClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onSeek || editingId) return;
    const wrap = wrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const scroll = Math.max(0, displayTime * pxPerSec - width * PLAYHEAD_FRAC);
    const xInTrack = e.clientX - rect.left + scroll;
    const t = Math.max(0, Math.min(durationSec, xInTrack / pxPerSec));
    onSeek(t);
  };

  return (
    <div className="relative rounded-xl border border-white/[0.07] bg-[#08090c] overflow-hidden">
      {/* Header strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-1.5 text-[10px]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-display font-bold tracking-wide text-amber-300">LIVE TAB RIBBON</span>
          {title && <span className="truncate text-zinc-400">{title}</span>}
          {boxLabel && (
            <span className="rounded border border-emerald-400/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-emerald-300">
              {boxLabel}
            </span>
          )}
          {tuningLabel && <span className="font-mono text-zinc-500">{tuningLabel}</span>}
        </div>
        <div className="flex items-center gap-3 font-mono text-zinc-500">
          <span>{displayTime.toFixed(2)}s</span>
          {editable && onEditNote && (
            <span className="flex items-center gap-1 text-amber-300/90">
              <Pencil className="h-3 w-3" /> click any pill to edit
            </span>
          )}
        </div>
      </div>

      <div
        ref={wrapRef}
        className={`relative w-full overflow-hidden ${onSeek ? 'cursor-crosshair' : ''}`}
        style={{ height: totalHeight }}
        onClick={handleBackgroundClick}
      >
        <div
          ref={trackRef}
          className="absolute left-0 top-0 will-change-transform"
          style={{ width: trackWidth, height: totalHeight }}
        >
          {/* Staff string lines */}
          {stringsMidi.map((_openMidi, stringIdx) => {
            const rowFromTop = stringCount - 1 - stringIdx;
            const y = headerH + rowFromTop * rowH + rowH / 2;
            const thickness = 1 + (stringIdx === 0 ? 1 : stringIdx < 3 ? 0.5 : 0);
            return (
              <div key={`line-${stringIdx}`}>
                <div
                  className="absolute left-0 bg-white/[0.13]"
                  style={{ top: y, height: thickness, width: trackWidth }}
                />
                <div
                  className="absolute font-mono text-[9px] text-zinc-600"
                  style={{ top: y - 5, left: 6 }}
                >
                  {stringLabel(stringIdx, stringsMidi, capo)}
                </div>
              </div>
            );
          })}

          {/* Chord markers */}
          {chords.map((seg, idx) => {
            const x = seg.startSec * pxPerSec;
            return (
              <div
                key={`chord-${idx}-${seg.startSec}`}
                className="absolute flex items-center gap-1"
                style={{ left: Math.max(0, x), top: 3 }}
              >
                <span className="h-3 w-px bg-amber-400/50" />
                <span className="font-mono text-[11px] font-bold text-amber-300">{seg.chord}</span>
              </div>
            );
          })}

          {/* Bar lines every 2s */}
          {Array.from({ length: Math.ceil(durationSec / 2) + 1 }, (_, i) => (
            <div
              key={`bar-${i}`}
              className="absolute top-0 bottom-0 w-px bg-white/[0.05]"
              style={{ left: i * 2 * pxPerSec }}
            />
          ))}

          {/* Legato / slide slurs */}
          {sorted.map((note) => {
            const next = nextByNote.get(note.id);
            if (!next) return null;
            const isLegato = next.legato === 'h' || next.legato === 'p';
            const isSlide = note.slide === '/' && !note.bend && !note.muted;
            if (!isLegato && !isSlide) return null;
            const yRow = (s: number) => headerH + (stringCount - 1 - s) * rowH + rowH / 2;
            const x1 = note.startSec * pxPerSec;
            const x2 = next.startSec * pxPerSec;
            const y1 = yRow(note.stringIndex);
            const y2 = yRow(next.stringIndex);
            if (x2 <= x1 || x2 - x1 > pxPerSec * 0.9) return null;
            const midX = (x1 + x2) / 2;
            const lift = Math.min(18, 7 + (x2 - x1) * 0.12);
            const stroke = isLegato ? '#34d399' : '#38bdf8';
            return (
              <svg
                key={`slur-${note.id}`}
                className="pointer-events-none absolute"
                style={{ left: x1, top: Math.min(y1, y2) - lift - 8, overflow: 'visible' }}
                width={Math.max(10, x2 - x1)}
                height={Math.abs(y2 - y1) + lift + 18}
              >
                <path
                  d={`M 0 ${y1 - (Math.min(y1, y2) - lift - 8)} Q ${midX - x1} ${Math.min(y1, y2) - lift - 8 - 6 - (Math.min(y1, y2) - lift - 8) + 0} ${x2 - x1} ${y2 - (Math.min(y1, y2) - lift - 8)}`}
                  fill="none"
                  stroke={stroke}
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  opacity="0.85"
                />
              </svg>
            );
          })}

          {/* Notes */}
          {sorted.map((note) => {
            const next = nextByNote.get(note.id) ?? null;
            const token = tokenFor(note, next);
            const active = activeIds.has(note.id);
            const rowFromTop = stringCount - 1 - note.stringIndex;
            const y = headerH + rowFromTop * rowH + rowH / 2;
            const x = note.startSec * pxPerSec;
            const hasBend = note.bend > 0;
            const pillCls = note.muted
              ? 'border-dashed border-zinc-500/70 bg-zinc-900/70 text-zinc-400'
              : active
                ? 'bg-amber-400 text-zinc-950 border-amber-200 shadow-[0_0_16px_rgba(251,191,36,0.85)]'
                : hasBend
                  ? 'bg-amber-500/15 text-amber-200 border-amber-400/50'
                  : 'bg-zinc-900 text-zinc-100 border-white/[0.18]';
            return (
              <div key={note.id}>
                {/* Bend curve */}
                {hasBend && (
                  <svg
                    className="pointer-events-none absolute"
                    style={{ left: x + 8, top: y - rowH * 0.95, overflow: 'visible' }}
                    width="40"
                    height="24"
                  >
                    <path
                      d="M 2 20 C 6 6, 22 4, 34 8"
                      fill="none"
                      stroke={active ? '#fbbf24' : '#f59e0b'}
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                    <polyline
                      points="28,3 35,8 27,12"
                      fill="none"
                      stroke={active ? '#fbbf24' : '#f59e0b'}
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <text x="14" y="9" fontSize="8" fill="#fbbf24" fontFamily="monospace">
                      {note.bend === 2 ? 'b1' : 'b½'}
                    </text>
                  </svg>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openEditor(note);
                  }}
                  title={`${stringLabel(note.stringIndex, stringsMidi, capo)} · fret ${note.fret}${hasBend ? ` · bend ${note.bend === 2 ? 'whole step' : 'half step'}` : ''}${note.vibrato ? ' · vibrato' : ''}${note.finger ? ` · finger ${note.finger}` : ''}`}
                  className={`absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-bold whitespace-nowrap transition ${pillCls} ${
                    editable ? 'cursor-pointer hover:scale-110' : 'cursor-default'
                  } ${active ? 'scale-110' : ''}`}
                  style={{ left: x, top: y }}
                >
                  {token}
                </button>
                {showFingers && note.finger && (
                  <span
                    className={`pointer-events-none absolute z-10 -translate-x-1/2 font-mono text-[8px] font-semibold ${
                      active ? 'text-amber-200' : 'text-zinc-500'
                    }`}
                    style={{ left: x, top: y + rowH * 0.36 }}
                  >
                    {note.finger}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Fixed glowing amber playhead */}
        <div
          className="pointer-events-none absolute top-0 bottom-0 z-20 w-[2px] bg-gradient-to-b from-amber-200 via-amber-400 to-amber-500 shadow-[0_0_12px_rgba(251,191,36,0.95)]"
          style={{ left: playheadX }}
        >
          <div className="absolute -top-0.5 left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,1)]" />
        </div>

        {/* Inline note editor popover */}
        {editingNote && editable && onEditNote && (
          <div
            className="absolute z-30 w-64 rounded-xl border border-amber-400/40 bg-[#101218] p-3 shadow-2xl"
            style={{
              left: Math.max(8, Math.min(width - 272, editingNote.startSec * pxPerSec - Math.max(0, displayTime * pxPerSec - width * PLAYHEAD_FRAC))),
              top: 6,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="font-display text-[11px] font-bold text-amber-300">Edit TAB event</span>
              <button
                type="button"
                onClick={() => setEditingId(null)}
                className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer"
                aria-label="Close note editor"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <label className="space-y-1">
                <span className="block text-[10px] text-zinc-500">String</span>
                <select
                  value={editString}
                  onChange={(e) => setEditString(Number(e.target.value))}
                  className="w-full rounded-md border border-white/[0.07] bg-zinc-950 px-2 py-1 text-zinc-200 focus:outline-none"
                >
                  {stringsMidi.map((_, idx) => (
                    <option key={idx} value={idx}>
                      {stringLabel(idx, stringsMidi, capo)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="block text-[10px] text-zinc-500">Fret</span>
                <input
                  type="number"
                  min={0}
                  max={24}
                  value={editFret}
                  onChange={(e) => setEditFret(Math.max(0, Math.min(24, Number(e.target.value) || 0)))}
                  className="w-full rounded-md border border-white/[0.07] bg-zinc-950 px-2 py-1 font-mono text-zinc-200 focus:outline-none"
                />
              </label>
            </div>
            <label className="mt-2 block space-y-1 text-[11px]">
              <span className="block text-[10px] text-zinc-500">Articulation</span>
              <select
                value={editArt}
                onChange={(e) => setEditArt(e.target.value as RibbonArticulation)}
                className="w-full rounded-md border border-white/[0.07] bg-zinc-950 px-2 py-1 text-zinc-200 focus:outline-none"
              >
                {ARTICULATION_OPTIONS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="mt-2.5 flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setEditingId(null)}
                className="rounded-md border border-white/[0.07] px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={applyEdit}
                className="flex items-center gap-1 rounded-md bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-zinc-950 hover:bg-amber-300 cursor-pointer"
              >
                <Check className="h-3 w-3" /> Apply
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

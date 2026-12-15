import React, { useMemo, useState } from 'react';
import { Check, Edit3, Mail, X } from 'lucide-react';
import type { StudyDocument, StudyNote, StudyPhrase } from '../engine/studyTypes';
import {
  CONTOUR_META,
  describeBendTarget,
  resolveSoundsForShape,
  stringLabel,
  techniqueLabel,
} from '../engine/coaching';

export interface CoachingCardProps {
  doc: StudyDocument;
  currentTime?: number;
  activePhrase?: StudyPhrase | null;
  activeNote?: StudyNote | null;
  nextChord?: string | null;
  onEditCoaching?: (phraseIndex: number, text: string) => void;
  defaultWarm?: boolean;
}

function nextChordAfter(doc: StudyDocument, t: number, currentChord: string | null): string | null {
  if (doc.chords.length === 0) return null;
  const upcoming = doc.chords.find((seg) => seg.startSec > t + 0.05);
  if (upcoming && upcoming.chord !== currentChord) return upcoming.chord;
  const idx = doc.chords.findIndex((seg) => seg.chord === currentChord);
  if (idx >= 0 && idx + 1 < doc.chords.length) return doc.chords[idx + 1].chord;
  return upcoming?.chord ?? null;
}

export const CoachingCard: React.FC<CoachingCardProps> = ({
  doc,
  currentTime = 0,
  activePhrase = null,
  activeNote = null,
  nextChord,
  onEditCoaching,
  defaultWarm = false,
}) => {
  const [warm, setWarm] = useState(defaultWarm);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [overrides, setOverrides] = useState<Record<number, string>>({});

  const phrase = activePhrase;
  const editing = phrase !== null && editingIndex === phrase.index;
  const coachingText = phrase
    ? overrides[phrase.index] ?? phrase.coaching
    : 'Press play or load a decoded song / etude to see live phrase coaching.';

  const shapeLabel = phrase?.shape ?? activeNote?.shape ?? '—';
  const currentChord = phrase?.chord ?? activeNote?.chord ?? doc.chords[0]?.chord ?? null;
  const soundsLabel = useMemo(() => {
    if (currentChord) return currentChord;
    if (shapeLabel !== '—') {
      return resolveSoundsForShape(shapeLabel, null, doc.stringsMidi, doc.capo) || '—';
    }
    return '—';
  }, [currentChord, shapeLabel, doc.stringsMidi, doc.capo]);
  const upcoming = nextChord ?? nextChordAfter(doc, currentTime, currentChord);
  const contour = phrase ? CONTOUR_META[phrase.contour] : null;
  const noteTarget = activeNote ? describeBendTarget(activeNote) : null;

  const startEdit = () => {
    if (!phrase) return;
    setDraft(coachingText);
    setEditingIndex(phrase.index);
  };
  const saveEdit = () => {
    if (!phrase) return;
    const text = draft.trim() || phrase.coaching;
    setOverrides((prev) => ({ ...prev, [phrase.index]: text }));
    onEditCoaching?.(phrase.index, text);
    setEditingIndex(null);
  };

  const shell = warm
    ? 'border-[#d8c7a6] bg-[#f4ebd9] text-[#1c1917] shadow-[0_18px_45px_-25px_rgba(120,88,30,0.55)]'
    : 'border-white/[0.07] bg-[#101218] text-[#f4f4f6] shadow-[0_12px_32px_-18px_rgba(0,0,0,0.72)]';
  const muted = warm ? 'text-[#8a7255]' : 'text-[#64748b]';
  const divider = warm ? 'border-[#d9cab0]' : 'border-white/[0.07]';
  const valueColor = warm ? 'text-[#1c1917]' : 'text-[#f4f4f6]';
  const panel = warm ? 'bg-[#efe3cd] border-[#dccdb1]' : 'bg-[#171a23] border-white/[0.07]';

  return (
    <article className={`relative overflow-hidden rounded-2xl border ${shell}`}>
      {/* Warm editorial top accent */}
      <div className="h-1 w-full bg-gradient-to-r from-amber-600 via-amber-400 to-emerald-500" />

      <div className="p-5 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className={`text-[10px] font-bold tracking-[0.22em] ${muted}`}>
              SOLO CINEMA · EDITORIAL COACHING
            </div>
            <h2 className="mt-1 font-editorial text-2xl leading-tight truncate">{doc.title}</h2>
            <div className={`mt-0.5 text-[11px] font-mono truncate ${muted}`}>
              {doc.keyName} · {doc.bpm} BPM · {Math.round(doc.durationSec)}s
              {doc.capo > 0 ? ` · Capo ${doc.capo}` : ''}
              {doc.sourceKind === 'etude' ? ' · Masterclass Etude' : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setWarm((w) => !w)}
            className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold cursor-pointer shrink-0 ${
              warm
                ? 'border-[#c9b48d] bg-[#eadcc2] text-[#6b4f1d] hover:bg-[#e2d1b1]'
                : 'border-white/[0.1] bg-zinc-950 text-zinc-300 hover:bg-zinc-800'
            }`}
            title="Toggle editorial / studio card theme"
          >
            <Mail className="h-3 w-3" /> {warm ? 'Editorial' : 'Studio'}
          </button>
        </div>

        {/* 4-Column live telemetry strip */}
        <div className={`grid grid-cols-2 sm:grid-cols-4 rounded-xl border overflow-hidden ${divider} ${panel}`}>
          {[
            { label: 'SHAPE', value: shapeLabel, tone: warm ? 'text-emerald-700' : 'text-emerald-300' },
            { label: 'SOUNDS', value: soundsLabel, tone: warm ? 'text-amber-800' : 'text-amber-300' },
            { label: 'NEXT', value: upcoming ?? '—', tone: valueColor },
            { label: 'TUNING', value: doc.tuningLabel, tone: valueColor },
          ].map((cell, idx) => (
            <div
              key={cell.label}
              className={`px-3 py-2.5 ${idx < 3 ? `border-r ${divider}` : ''} ${idx < 2 ? `border-b sm:border-b-0 ${divider}` : ''}`}
            >
              <div className={`text-[9px] font-bold tracking-[0.18em] ${muted}`}>{cell.label}</div>
              <div className={`mt-0.5 font-display text-base font-bold truncate ${cell.tone}`}>{cell.value}</div>
            </div>
          ))}
        </div>

        {/* Live phrase headline + editable coaching */}
        <div className={`rounded-xl border p-3.5 ${panel}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display text-lg font-bold text-amber-500">{contour?.symbol ?? '♪'}</span>
              <div className="min-w-0">
                <div className={`text-[9px] font-bold tracking-[0.18em] ${muted}`}>
                  {phrase ? `PHRASE ${phrase.index + 1} · BAR ${phrase.bar}` : 'PHRASE'}
                </div>
                <div className="font-display text-sm font-bold truncate">
                  {phrase?.label ?? 'Ready to coach'}
                  {phrase && (
                    <span className={`ml-2 font-mono text-[10px] font-medium ${muted}`}>
                      {phrase.boxLabel}
                    </span>
                  )}
                </div>
              </div>
            </div>
            {!editing && phrase && (
              <button
                type="button"
                onClick={startEdit}
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                  warm
                    ? 'border-[#c9b48d] bg-[#eadcc2] text-[#6b4f1d] hover:bg-[#e2d1b1]'
                    : 'border-white/[0.1] bg-zinc-950 text-zinc-300 hover:bg-zinc-800'
                }`}
                title="Edit coaching instruction inline"
              >
                <Edit3 className="h-3 w-3" /> Edit note
              </button>
            )}
          </div>

          <div className="mt-2.5">
            {editing ? (
              <div className="space-y-2">
                <textarea
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={3}
                  className={`w-full rounded-lg border px-3 py-2 text-xs leading-relaxed focus:outline-none resize-y ${
                    warm
                      ? 'border-[#c9b48d] bg-[#fbf6ea] text-[#1c1917] focus:border-amber-600'
                      : 'border-amber-400/40 bg-zinc-950 text-zinc-100 focus:border-amber-400'
                  }`}
                  aria-label="Coaching instruction"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditingIndex(null)}
                    className={`flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] cursor-pointer ${
                      warm ? 'border-[#c9b48d] text-[#6b4f1d] hover:bg-[#eadcc2]' : 'border-white/[0.1] text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    <X className="h-3 w-3" /> Cancel
                  </button>
                  <button
                    type="button"
                    onClick={saveEdit}
                    className="flex items-center gap-1 rounded-md bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-zinc-950 hover:bg-amber-400 cursor-pointer"
                  >
                    <Check className="h-3 w-3" /> Save note
                  </button>
                </div>
              </div>
            ) : (
              <p
                className={`text-[13px] leading-relaxed ${warm ? 'text-[#2b2419]' : 'text-zinc-300'}`}
              >
                {coachingText}
              </p>
            )}
          </div>

          {activeNote && (
            <div className={`mt-3 flex flex-wrap items-center gap-3 border-t pt-2.5 font-mono text-[10px] ${divider} ${muted}`}>
              <span className="font-bold text-amber-600">
                {stringLabel(activeNote.stringIndex, doc.stringsMidi, 0)} · {activeNote.fret}
              </span>
              {noteTarget && <span className="font-bold">{noteTarget.label}</span>}
              <span>{techniqueLabel(activeNote)}</span>
              {activeNote.finger && <span>Finger {activeNote.finger}</span>}
            </div>
          )}
        </div>

        {/* Footer legend */}
        <div className={`flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[10px] font-mono tracking-wide ${divider} ${muted}`}>
          <span className="font-bold">FINGERS 1–4 · T THUMB · 0 OPEN · × MUTE</span>
          <span>{doc.notes.length} notes · {doc.phrases.length} phrases</span>
        </div>
      </div>
    </article>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Captions,
  Check,
  Circle,
  Copy,
  FlipVertical2,
  Play,
  Repeat,
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import type {
  CagedAutoMode,
  CagedShapeName,
  LickStep,
  LickStyle,
  ParsedChord,
  ScaleDefinition,
} from '../engine/theory';
import {
  CAGED_ORDER,
  INTERVAL_NAMES,
  LICK_STYLE_META,
  SCALES,
  generateLickInWindow,
  getCagedWindows,
  getThreeNpsNotes,
  midiToNoteName,
  mod12,
  noteName,
  resolveCagedForState,
  shouldUseFlats,
} from '../engine/theory';
import { audioEngine } from '../engine/audioEngine';
import { startLookaheadScheduler } from '../engine/lookaheadScheduler';
import { readStoredObject, writeStoredObject } from '../engine/storage';
import type { StudyNote } from '../engine/studyTypes';
import { FocusFretboard } from './FocusFretboard';
import { ScrollingTabRibbon } from './ScrollingTabRibbon';

export type FretboardViewMode = 'full' | 'caged' | 'bridge' | '3nps' | 'custom';
export type NoteLabelMode = 'notes' | 'intervals' | 'both';
export type NoteFocusMode = 'scale' | 'arpeggio' | 'triad-top' | 'triad-mid' | 'triad-low';

interface FretboardProps {
  rootPc: number;
  scale: ScaleDefinition;
  stringsMidi: number[];
  activeChord: ParsedChord | null;
  nextChord: ParsedChord | null;
  activeBarIndex: number;
  bpm: number;
  selectedCagedIndex: number;
  onSelectCagedIndex: (idx: number) => void;
  viewMode: FretboardViewMode;
  onChangeViewMode: (mode: FretboardViewMode) => void;
  cagedAutoMode: CagedAutoMode;
  onChangeCagedAutoMode: (mode: CagedAutoMode) => void;
  preferredCagedShape: CagedShapeName;
  onChangePreferredCagedShape: (shape: CagedShapeName) => void;
  showChordSkeleton: boolean;
  onToggleChordSkeleton: () => void;
  capo: number;
  onChangeCapo: (capo: number) => void;
  leftHanded: boolean;
  stringOrientationFlip: boolean;
  onChangeStringOrientationFlip: (flip: boolean) => void;
  fretboardFinish?: FretboardFinishId;
  onChangeFretboardFinish?: (finish: FretboardFinishId) => void;
  fretInlay?: FretboardInlayStyle;
  onChangeFretInlay?: (inlay: FretboardInlayStyle) => void;
  /** Transport playing state (enables voice-leading arcs during playback). */
  isPlaying?: boolean;
  /** Backing Band content rendered inside the bottom Studio Dock. */
  backingSlot?: React.ReactNode;
}

const SINGLE_DOT_FRETS = new Set([3, 5, 7, 9, 15, 17, 19, 21]);
const DOUBLE_DOT_FRETS = new Set([12, 24]);

export type FretboardFinishId = 'obsidian' | 'ebony' | 'rosewood' | 'maple';
export type FretboardInlayStyle = 'dots' | 'trapezoids' | 'sharkfins';

/** Pure-CSS luthier finishes (zero image assets — offline-safe). */
const FRETBOARD_FINISHES: Record<FretboardFinishId, { label: string; background: string }> = {
  obsidian: {
    label: 'Obsidian',
    background:
      'radial-gradient(ellipse at 50% 0%, rgba(255,255,255,0.03) 0%, transparent 72%), linear-gradient(180deg, #16161b 0%, #111115 52%, #15151a 100%)',
  },
  ebony: {
    label: 'Ebony',
    background:
      'repeating-linear-gradient(92deg, rgba(255,255,255,0.018) 0 2px, transparent 2px 7px, rgba(0,0,0,0.22) 7px 8px, transparent 8px 14px), linear-gradient(180deg, #17110d 0%, #0d0906 55%, #140e09 100%)',
  },
  rosewood: {
    label: 'Rosewood',
    background:
      'repeating-linear-gradient(93deg, rgba(255,170,110,0.05) 0 2px, transparent 2px 9px, rgba(0,0,0,0.25) 9px 10px, transparent 10px 17px), linear-gradient(180deg, #3a1c11 0%, #261108 55%, #31170d 100%)',
  },
  maple: {
    label: 'Roasted Maple',
    background:
      'repeating-linear-gradient(91deg, rgba(255,224,170,0.10) 0 2px, transparent 2px 8px, rgba(62,36,14,0.20) 8px 9px, transparent 9px 15px), linear-gradient(180deg, #a06c3e 0%, #845631 55%, #7a4e2b 100%)',
  },
};

function isFretboardFinishId(value: unknown): value is FretboardFinishId {
  return value === 'obsidian' || value === 'ebony' || value === 'rosewood' || value === 'maple';
}

function isFretboardInlayStyle(value: unknown): value is FretboardInlayStyle {
  return value === 'dots' || value === 'trapezoids' || value === 'sharkfins';
}

export const Fretboard: React.FC<FretboardProps> = ({
  rootPc,
  scale,
  stringsMidi,
  activeChord,
  nextChord,
  activeBarIndex,
  bpm,
  selectedCagedIndex,
  onSelectCagedIndex,
  viewMode,
  onChangeViewMode,
  cagedAutoMode,
  onChangeCagedAutoMode,
  preferredCagedShape,
  onChangePreferredCagedShape,
  showChordSkeleton,
  onToggleChordSkeleton,
  capo,
  onChangeCapo,
  leftHanded,
  stringOrientationFlip,
  onChangeStringOrientationFlip,
  fretboardFinish: controlledFinish,
  onChangeFretboardFinish,
  fretInlay: controlledInlay,
  onChangeFretInlay,
  isPlaying = false,
  backingSlot,
}) => {
  const [maxFrets, setMaxFrets] = useState<15 | 22 | 24>(22);
  const [labelMode, setLabelMode] = useState<NoteLabelMode>('notes');
  const [focusMode, setFocusMode] = useState<NoteFocusMode>('scale');
  const [compareScaleId, setCompareScaleId] = useState<string>('none');
  const [relativeCaged, setRelativeCaged] = useState<boolean>(false);
  const [customRange, setCustomRange] = useState<[number, number]>([4, 9]);
  const [threeNpsStart, setThreeNpsStart] = useState<number>(5);
  const [recentKeys, setRecentKeys] = useState<Set<string>>(new Set());
  const [isPlayingSeq, setIsPlayingSeq] = useState(false);

  // Lick Generator State
  const [showLickBar, setShowLickBar] = useState(true);
  const [showMoreTools, setShowMoreTools] = useState(false);
  const [lickStyle, setLickStyle] = useState<LickStyle>('pentatonic-run');
  const [lickSeed, setLickSeed] = useState(0);
  const [lickSpeed, setLickSpeed] = useState<0.5 | 0.75 | 1 | 1.25>(1);
  const [loopLick, setLoopLick] = useState(false);
  const [copiedTab, setCopiedTab] = useState(false);
  const [showPickAndFingers, setShowPickAndFingers] = useState(true);
  const [focusBoxMode, setFocusBoxMode] = useState(false);
  const [dockTab, setDockTab] = useState<'backing' | 'lick' | 'map'>(() => (backingSlot ? 'backing' : 'lick'));
  const [showRibbon, setShowRibbon] = useState(true);
  const [ribbonTime, setRibbonTime] = useState(0);
  const seqStartAtRef = useRef(0);

  // Custom Fretboard Phrase Recorder
  const [isRecording, setIsRecording] = useState(false);
  const [recordedNotes, setRecordedNotes] = useState<{ stringIndex: number; fret: number; midi: number }[]>([]);

  const [lastAnchorFret, setLastAnchorFret] = useState<number>(7);

  // Persisted luthier preferences: neck finish, inlay style, voice arcs.
  const [savedFinishPrefs] = useState(() => readStoredObject('fretlab_fretboard_finish', {}));
  const [internalFinish, setInternalFinish] = useState<FretboardFinishId>(() =>
    isFretboardFinishId(savedFinishPrefs.finish) ? savedFinishPrefs.finish : 'obsidian',
  );
  const [internalInlay, setInternalInlay] = useState<FretboardInlayStyle>(() =>
    isFretboardInlayStyle(savedFinishPrefs.inlay) ? savedFinishPrefs.inlay : 'dots',
  );
  const fretboardFinish = controlledFinish ?? internalFinish;
  const setFretboardFinish = (f: FretboardFinishId) => {
    setInternalFinish(f);
    onChangeFretboardFinish?.(f);
  };
  const fretInlay = controlledInlay ?? internalInlay;
  const setFretInlay = (inlay: FretboardInlayStyle) => {
    setInternalInlay(inlay);
    onChangeFretInlay?.(inlay);
  };
  const [showVoiceArcs, setShowVoiceArcs] = useState<boolean>(savedFinishPrefs.voiceArcs === true);
  const [pluckNonce, setPluckNonce] = useState<Record<number, number>>({});
  useEffect(() => {
    writeStoredObject('fretlab_fretboard_finish', {
      finish: fretboardFinish,
      inlay: fretInlay,
      voiceArcs: showVoiceArcs,
    });
  }, [fretboardFinish, fretInlay, showVoiceArcs]);

  const triggerPluck = (stringIdx: number) => {
    setPluckNonce((prev) => ({ ...prev, [stringIdx]: (prev[stringIdx] ?? 0) + 1 }));
  };

  // Playback highlights (recentKeys) vibrate their strings too.
  useEffect(() => {
    recentKeys.forEach((key) => {
      const s = Number(key.split('-')[0]);
      if (Number.isFinite(s)) triggerPluck(s);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentKeys]);
  const loopTimerRef = useRef<(() => void) | null>(null);
  const sequenceStopRef = useRef<(() => void) | null>(null);
  useEffect(() => () => {
    loopTimerRef.current?.();
    sequenceStopRef.current?.();
  }, []);

  const preferFlats = shouldUseFlats(rootPc, scale.isMinorFeel);
  const bpmRef = useRef(bpm);
  const lickSpeedRef = useRef(lickSpeed);
  useEffect(() => {
    bpmRef.current = bpm;
    lickSpeedRef.current = lickSpeed;
  }, [bpm, lickSpeed]);
  const scalePcSet = useMemo(
    () => new Set(scale.intervals.map((i) => mod12(rootPc + i))),
    [rootPc, scale]
  );
  const capoStringsMidi = useMemo(() => stringsMidi.map((midi) => midi + capo), [stringsMidi, capo]);
  const characteristicSet = useMemo(
    () => new Set(scale.characteristicIntervals.map((i) => mod12(rootPc + i))),
    [rootPc, scale]
  );

  const compareScale = useMemo(
    () => (compareScaleId !== 'none' ? SCALES.find((s) => s.id === compareScaleId) ?? null : null),
    [compareScaleId]
  );
  const compareOnlyPcs = useMemo(() => {
    if (!compareScale) return new Set<number>();
    const set = new Set<number>();
    compareScale.intervals.forEach((iv) => {
      const pc = mod12(rootPc + iv);
      if (!scalePcSet.has(pc)) set.add(pc);
    });
    return set;
  }, [compareScale, rootPc, scalePcSet]);

  const chordPcSet = useMemo(() => {
    if (!activeChord) return new Set<number>();
    return new Set(activeChord.intervals.map((i) => mod12(activeChord.rootPc + i)));
  }, [activeChord]);

  const focusTriadPcs = useMemo(() => {
    if (activeChord) {
      return new Set(
        activeChord.intervals.slice(0, focusMode === 'arpeggio' ? 4 : 3).map((i) => mod12(activeChord.rootPc + i))
      );
    }
    const third = scale.isMinorFeel ? 3 : 4;
    return new Set([mod12(rootPc), mod12(rootPc + third), mod12(rootPc + 7)]);
  }, [activeChord, focusMode, rootPc, scale.isMinorFeel]);

  const resolvedCaged = useMemo(
    () =>
      resolveCagedForState({
        mode: cagedAutoMode,
        scaleRootPc: rootPc,
        scaleIsMinor: scale.isMinorFeel,
        relativeCaged,
        stringsMidi: capoStringsMidi,
        maxFrets: Math.max(0, maxFrets - capo),
        manualIndex: selectedCagedIndex,
        preferredShape: preferredCagedShape,
        activeChord,
        nextChord,
        lastAnchorFret,
        barIndex: activeBarIndex,
      }),
    [
      cagedAutoMode,
      rootPc,
      scale.isMinorFeel,
      relativeCaged,
      capoStringsMidi,
      capo,
      maxFrets,
      selectedCagedIndex,
      preferredCagedShape,
      activeChord,
      nextChord,
      lastAnchorFret,
      activeBarIndex,
    ]
  );

  const activeWindowMid = resolvedCaged.activeWindow
    ? Math.round((resolvedCaged.activeWindow.minFret + resolvedCaged.activeWindow.maxFret) / 2)
    : 7;

  useEffect(() => {
    if (cagedAutoMode === 'off') {
      const id = window.setTimeout(() => setLastAnchorFret(activeWindowMid), 0);
      return () => window.clearTimeout(id);
    }
  }, [cagedAutoMode, activeWindowMid]);

  const cagedWindows = useMemo(
    () => getCagedWindows(
      resolvedCaged.cagedRootPc,
      capoStringsMidi,
      Math.max(0, maxFrets - capo),
      resolvedCaged.cagedIsMinor
    ).map((win) => ({
      ...win,
      minFret: win.minFret + capo,
      maxFret: win.maxFret + capo,
      chordSkeleton: win.chordSkeleton.map((dot) => ({ ...dot, fret: dot.fret + capo })),
    })),
    [resolvedCaged.cagedRootPc, capoStringsMidi, maxFrets, capo, resolvedCaged.cagedIsMinor]
  );

  const currentWindow = useMemo(
    () => resolvedCaged.activeWindow
      ? {
          ...resolvedCaged.activeWindow,
          minFret: resolvedCaged.activeWindow.minFret + capo,
          maxFret: resolvedCaged.activeWindow.maxFret + capo,
          chordSkeleton: resolvedCaged.activeWindow.chordSkeleton.map((dot) => ({
            ...dot,
            fret: dot.fret + capo,
          })),
        }
      : undefined,
    [resolvedCaged.activeWindow, capo]
  );
  const nextWindow = useMemo(
    () => resolvedCaged.nextWindow
      ? {
          ...resolvedCaged.nextWindow,
          minFret: resolvedCaged.nextWindow.minFret + capo,
          maxFret: resolvedCaged.nextWindow.maxFret + capo,
          chordSkeleton: resolvedCaged.nextWindow.chordSkeleton.map((dot) => ({
            ...dot,
            fret: dot.fret + capo,
          })),
        }
      : undefined,
    [resolvedCaged.nextWindow, capo]
  );

  const threeNpsSet = useMemo(
    () => getThreeNpsNotes(
      rootPc,
      scale.intervals,
      capoStringsMidi,
      Math.max(0, threeNpsStart - capo),
      Math.max(0, maxFrets - capo)
    ),
    [rootPc, scale.intervals, capoStringsMidi, threeNpsStart, maxFrets, capo]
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
    return stringOrientationFlip ? indices : [...indices].reverse();
  }, [stringsMidi, stringOrientationFlip]);

  const fretNumbers = useMemo(() => Array.from({ length: maxFrets + 1 }, (_, i) => i), [maxFrets]);
  const visualFretNumbers = useMemo(
    () => (leftHanded ? [...fretNumbers].reverse() : fretNumbers),
    [fretNumbers, leftHanded]
  );

  const effectiveBridgeView = viewMode === 'bridge' || cagedAutoMode === 'chord-bridge';

  const activeBounds = useMemo(() => {
    if ((viewMode === 'caged' || cagedAutoMode !== 'off') && currentWindow) {
      if (effectiveBridgeView && nextWindow) {
        return [
          Math.max(capo, Math.min(currentWindow.minFret, nextWindow.minFret)),
          Math.max(currentWindow.maxFret, nextWindow.maxFret),
        ] as const;
      }
      return [Math.max(capo, currentWindow.minFret), currentWindow.maxFret] as const;
    }
    if (viewMode === 'custom') return [Math.max(capo, customRange[0]), customRange[1]] as const;
    return [Math.max(capo, currentWindow?.minFret ?? 0), Math.min(maxFrets, (currentWindow?.minFret ?? 0) + 5)] as const;
  }, [viewMode, cagedAutoMode, currentWindow, nextWindow, effectiveBridgeView, customRange, capo, maxFrets]);

  const stringMidiMin = Math.min(...stringsMidi);
  const stringMidiMax = Math.max(...stringsMidi);

  const renderInlay = (doubleDot: boolean) => {
    if (fretInlay === 'trapezoids') {
      return <div className={`inlay-pearloid inlay-trapezoid ${doubleDot ? 'h-2.5 w-6' : 'h-3 w-7'}`} />;
    }
    if (fretInlay === 'sharkfins') {
      return <div className={`inlay-pearloid inlay-sharkfin ${doubleDot ? 'h-3 w-5' : 'h-3.5 w-6'}`} />;
    }
    return (
      <div
        className={`${doubleDot ? 'bg-white/[0.11]' : 'bg-white/[0.08]'} h-2.5 w-2.5 rounded-full`}
      />
    );
  };

  /**
   * Voice-leading arcs: guide tone (3rd/7th of the current chord) to its
   * nearest resolution target in the next chord, on the same string.
   * Coordinates are percentages of the neck box (open-button column ≈ 5%).
   */
  const voiceArcs = useMemo(() => {
    if (!showVoiceArcs || !isPlaying || !activeChord || !nextChord) return [];
    const guideIvs: number[] = [];
    if (activeChord.intervals.includes(4)) guideIvs.push(4);
    else if (activeChord.intervals.includes(3)) guideIvs.push(3);
    if (activeChord.intervals.includes(11)) guideIvs.push(11);
    else if (activeChord.intervals.includes(10)) guideIvs.push(10);
    if (guideIvs.length === 0) return [];

    const targetPcs = new Set(nextChord.intervals.map((iv) => mod12(nextChord.rootPc + iv)));
    const centerFret = (activeBounds[0] + activeBounds[1]) / 2;
    const toXY = (stringIdx: number, fret: number) => ({
      x: 5 + ((visualFretNumbers.indexOf(fret) + 0.5) / visualFretNumbers.length) * 95,
      y: ((orderedStringIndices.indexOf(stringIdx) + 0.5) / orderedStringIndices.length) * 100,
    });

    const arcs: { id: string; d: string; x1: number; y1: number; x2: number; y2: number }[] = [];
    for (const guideIv of guideIvs) {
      const guidePc = mod12(activeChord.rootPc + guideIv);
      let best: { s: number; f: number; midi: number; dist: number } | null = null;
      stringsMidi.forEach((openMidi, s) => {
        for (let f = capo; f <= maxFrets; f++) {
          if (mod12(openMidi + f) !== guidePc) continue;
          const dist = Math.abs(f - centerFret);
          if (!best || dist < best.dist) best = { s, f, midi: openMidi + f, dist };
        }
      });
      if (!best) continue;
      const guide = best as { s: number; f: number; midi: number };
      let target: { f: number; dist: number } | null = null;
      for (let f = capo; f <= maxFrets; f++) {
        const m = stringsMidi[guide.s] + f;
        if (!targetPcs.has(mod12(m))) continue;
        const dist = Math.abs(m - guide.midi);
        if (dist === 0) continue; // already resolved: no motion needed
        if (!target || dist < target.dist || (dist === target.dist && m < guide.midi)) {
          target = { f, dist };
        }
      }
      if (!target) continue;
      const p1 = toXY(guide.s, guide.f);
      const p2 = toXY(guide.s, target.f);
      arcs.push({
        id: `${guideIv}-${guide.s}`,
        d: `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} C ${p1.x.toFixed(2)} ${(p1.y - 16).toFixed(2)}, ${p2.x.toFixed(2)} ${(p2.y - 16).toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
      });
    }
    return arcs;
  }, [showVoiceArcs, isPlaying, activeChord, nextChord, stringsMidi, capo, maxFrets, orderedStringIndices, visualFretNumbers, activeBounds]);

  const generatedLick: LickStep[] = useMemo(
    () =>
      generateLickInWindow(
        rootPc,
        scale,
        capoStringsMidi,
        Math.max(0, activeBounds[0] - capo),
        Math.max(0, activeBounds[1] - capo),
        lickStyle,
        activeChord,
        lickSeed
      ).map((step) => ({
        ...step,
        hits: step.hits.map((hit) => ({ ...hit, fret: hit.fret + capo })),
      })),
    [rootPc, scale, capoStringsMidi, activeBounds, capo, lickStyle, activeChord, lickSeed]
  );

  // Scrolling ribbon + focus-box data for generated-lick playback.
  const ribbonStepSec = (60 / Math.max(30, bpm)) / 2 / lickSpeed;
  const lickNotes = useMemo<StudyNote[]>(() => {
    const out: StudyNote[] = [];
    generatedLick.forEach((step, idx) => {
      const start = idx * ribbonStepSec;
      step.hits.forEach((hit, hIdx) => {
        const note: StudyNote = {
          id: `lick-${idx}-${hIdx}`,
          startSec: start,
          endSec: start + ribbonStepSec * 0.86,
          midi: hit.midi,
          baseMidi: hit.midi,
          stringIndex: hit.stringIndex,
          fret: hit.fret,
          bend: step.technique === 'bend' ? 2 : 0,
        };
        if (step.technique === 'slide') note.slide = '/';
        if (step.technique === 'hammer' || step.technique === 'pull') note.legato = step.technique === 'hammer' ? 'h' : 'p';
        out.push(note);
      });
    });
    return out;
  }, [generatedLick, ribbonStepSec]);

  const focusActiveNote = useMemo<StudyNote | null>(() => {
    if ((isPlayingSeq || loopLick) && generatedLick.length > 0) {
      const idx = Math.floor(Math.max(0, ribbonTime) / Math.max(0.05, ribbonStepSec)) % generatedLick.length;
      const step = generatedLick[idx];
      const hit = step.hits[0];
      if (hit) {
        const note: StudyNote = {
          id: `lick-focus-${idx}`,
          startSec: 0,
          endSec: 0,
          midi: hit.midi,
          baseMidi: hit.midi,
          stringIndex: hit.stringIndex,
          fret: hit.fret,
          bend: step.technique === 'bend' ? 2 : 0,
        };
        if (step.technique === 'slide') note.slide = '/';
        if (step.technique === 'hammer' || step.technique === 'pull') note.legato = step.technique === 'hammer' ? 'h' : 'p';
        return note;
      }
    }
    const key = recentKeys.size > 0 ? Array.from(recentKeys)[0] : null;
    if (!key) return null;
    const [sStr, fStr] = key.split('-');
    const s = Number(sStr);
    const f = Number(fStr);
    if (!Number.isInteger(s) || !Number.isInteger(f) || s < 0 || s >= stringsMidi.length) return null;
    const midi = stringsMidi[s] + f;
    return { id: `focus-${s}-${f}`, startSec: 0, endSec: 0, midi, baseMidi: midi, stringIndex: s, fret: f, bend: 0 };
  }, [isPlayingSeq, loopLick, ribbonTime, ribbonStepSec, generatedLick, recentKeys, stringsMidi]);

  const handleNoteClick = (stringIdx: number, fret: number, midi: number) => {
    audioEngine.playGuitarNote(midi, 1.1, 0.42);
    triggerPluck(stringIdx);
    const key = `${stringIdx}-${fret}`;
    setRecentKeys(new Set([key]));
    window.setTimeout(() => {
      setRecentKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }, 280);
    if (isRecording) {
      setRecordedNotes((prev) => [...prev, { stringIndex: stringIdx, fret: Math.max(0, fret - capo), midi }].slice(-16));
    }
  };

  const playStepSequence = (steps: LickStep[], stepMs: number, onFinish?: () => void) => {
    if (steps.length === 0) return;
    sequenceStopRef.current?.();
    setIsPlayingSeq(true);
    const ctx = audioEngine.ensureContext();
    const stepSec = stepMs / 1000;
    let index = 0;
    const startAt = ctx.currentTime + 0.03;
    seqStartAtRef.current = startAt;
    setRibbonTime(0);
    let nextTime = startAt;
    let finishAt = Number.POSITIVE_INFINITY;
    const visuals: { at: number; keys: string[] }[] = [];
    sequenceStopRef.current = startLookaheadScheduler(ctx, (horizon) => {
      while (nextTime < horizon && index < steps.length) {
        const step = steps[index];
        visuals.push({ at: nextTime, keys: step.hits.map((hit) => `${hit.stringIndex}-${hit.fret}`) });
        step.hits.forEach((hit) => {
          const articulation = step.technique === 'slide' ? '/' : step.technique === 'bend' ? 'b' :
            step.technique === 'hammer' ? 'h' : step.technique === 'pull' ? 'p' : '';
          audioEngine.playGuitarNote(hit.midi, 0.6, 0.36, nextTime, articulation);
        });
        nextTime += stepSec;
        index += 1;
        if (index === steps.length) finishAt = nextTime;
      }
    }, (audioTime) => {
      while (visuals.length && visuals[0].at <= audioTime + 0.015) {
        setRecentKeys(new Set(visuals.shift()!.keys));
      }
      setRibbonTime(Math.max(0, audioTime - seqStartAtRef.current));
      if (audioTime >= finishAt) {
        sequenceStopRef.current?.();
        sequenceStopRef.current = null;
        setRecentKeys(new Set());
        setIsPlayingSeq(false);
        setRibbonTime(0);
        onFinish?.();
      }
    });
  };

  const stepIntervalMs = Math.round(((60 / bpm) * 1000) / 2 / lickSpeed); // 8th-note grid scaled by speed

  useEffect(() => {
    if (!loopLick) {
      loopTimerRef.current?.();
      loopTimerRef.current = null;
      return;
    }
    if (generatedLick.length === 0) return;
    const ctx = audioEngine.ensureContext();
    let index = 0;
    const loopStartAt = ctx.currentTime + 0.03;
    const cycleSec = generatedLick.length * ((60 / bpmRef.current) / 2 / lickSpeedRef.current);
    let nextTime = loopStartAt;
    const visuals: { at: number; keys: string[] }[] = [];
    loopTimerRef.current = startLookaheadScheduler(ctx, (horizon) => {
      while (nextTime < horizon) {
        const stepSec = (60 / bpmRef.current) / 2 / lickSpeedRef.current;
        const step = generatedLick[index];
        visuals.push({ at: nextTime, keys: step.hits.map((hit) => `${hit.stringIndex}-${hit.fret}`) });
        step.hits.forEach((hit) => {
          const articulation = step.technique === 'slide' ? '/' : step.technique === 'bend' ? 'b' :
            step.technique === 'hammer' ? 'h' : step.technique === 'pull' ? 'p' : '';
          audioEngine.playGuitarNote(hit.midi, 0.6, 0.36, nextTime, articulation);
        });
        nextTime += stepSec;
        index = (index + 1) % generatedLick.length;
      }
    }, (audioTime) => {
      while (visuals.length && visuals[0].at <= audioTime + 0.015) {
        setRecentKeys(new Set(visuals.shift()!.keys));
      }
      if (cycleSec > 0) setRibbonTime(Math.max(0, audioTime - loopStartAt) % cycleSec);
    });
    return () => {
      loopTimerRef.current?.();
      loopTimerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loopLick, generatedLick]);

  const handlePlayBox = () => {
    if (isPlayingSeq) return;
    const seenMidis = new Set<number>();
    const steps: LickStep[] = [];
    for (let s = 0; s < stringsMidi.length; s++) {
      for (let f = activeBounds[0]; f <= activeBounds[1]; f++) {
        const midi = stringsMidi[s] + f;
        const pc = mod12(midi);
        if (scalePcSet.has(pc) && !seenMidis.has(midi)) {
          if (viewMode === '3nps' && !threeNpsSet.has(`${s}-${f}`)) continue;
          seenMidis.add(midi);
          steps.push({
            hits: [
              {
                stringIndex: s,
                fret: f,
                midi,
                noteName: noteName(pc, preferFlats),
                interval: INTERVAL_NAMES[mod12(pc - rootPc)],
              },
            ],
          });
        }
      }
    }
    steps.sort((a, b) => a.hits[0].midi - b.hits[0].midi);
    playStepSequence([...steps, ...[...steps].reverse().slice(1)], 150);
  };

  const handlePlayLick = () => {
    if (isPlayingSeq) return;
    playStepSequence(generatedLick, stepIntervalMs);
  };

  const handlePlayRecorded = () => {
    if (isPlayingSeq || recordedNotes.length === 0) return;
    const steps: LickStep[] = recordedNotes.map((n) => ({
      hits: [
        {
          stringIndex: n.stringIndex,
          fret: n.fret,
          midi: n.midi,
          noteName: noteName(mod12(n.midi), preferFlats),
          interval: INTERVAL_NAMES[mod12(n.midi - rootPc)],
        },
      ],
    }));
    playStepSequence(steps, stepIntervalMs);
  };

  const handleCopyTab = () => {
    const lines = orderedStringIndices
      .map((sIdx) => {
        const openM = capoStringsMidi[sIdx];
        const sLabel = midiToNoteName(openM, preferFlats).replace(/\d/, '').padEnd(2, ' ');
        const body = generatedLick
          .map((step) => {
            const hit = step.hits.find((h) => h.stringIndex === sIdx);
            if (!hit) return '----';
            const suffix =
              step.technique === 'slide'
                ? '/'
                : step.technique === 'bend'
                  ? 'b'
                  : step.technique === 'hammer'
                    ? 'h'
                    : step.technique === 'pull'
                      ? 'p'
                      : step.technique === 'tap'
                        ? 'T'
                        : '';
            return `-${String(hit.fret - capo)}${suffix}`.padEnd(4, '-');
          })
          .join('');
        return `${sLabel}|${body}-|`;
      })
      .join('\n');
    void navigator.clipboard?.writeText(lines);
    setCopiedTab(true);
    window.setTimeout(() => setCopiedTab(false), 1600);
  };

  const isInActiveShape = (stringIdx: number, fret: number): boolean => {
    if (fret < capo) return false;
    if (cagedAutoMode !== 'off' && currentWindow) {
      const inA = fret >= currentWindow.minFret && fret <= currentWindow.maxFret;
      const inB =
        effectiveBridgeView && nextWindow
          ? fret >= nextWindow.minFret && fret <= nextWindow.maxFret
          : false;
      return inA || inB;
    }
    if (viewMode === 'full') return true;
    if (viewMode === 'custom') return fret >= customRange[0] && fret <= customRange[1];
    if (viewMode === '3nps') return threeNpsSet.has(`${stringIdx}-${fret - capo}`);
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
    if (focusMode === 'scale') return scalePcSet.has(pc) || chordPcSet.has(pc) || compareOnlyPcs.has(pc);
    if (!focusTriadPcs.has(pc)) return false;
    const n = stringsMidi.length;
    if (focusMode === 'triad-top') return stringIdx >= n - 3;
    if (focusMode === 'triad-mid') return stringIdx >= n - 4 && stringIdx <= n - 2;
    if (focusMode === 'triad-low') return stringIdx >= n - 5 && stringIdx <= n - 3;
    return true;
  };

  const bridgeOverlap = useMemo(() => {
    if (!effectiveBridgeView || !currentWindow || !nextWindow) return null;
    const start = Math.max(currentWindow.minFret, nextWindow.minFret);
    const end = Math.min(currentWindow.maxFret, nextWindow.maxFret);
    return start <= end ? [start, end] : null;
  }, [effectiveBridgeView, currentWindow, nextWindow]);

  const activeLickMeta = LICK_STYLE_META.find((m) => m.id === lickStyle) ?? LICK_STYLE_META[0];

  return (
    <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] overflow-hidden shadow-[0_12px_32px_-18px_rgba(0,0,0,0.72)]">
      {/* Row 1: Clean Studio Fretboard Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Primary Hero Toggle: Full Neck | Focus Box */}
          <div className="flex items-center rounded-lg bg-[#08090c] p-0.5 border border-white/[0.07]">
            <button
              type="button"
              onClick={() => setFocusBoxMode(false)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                !focusBoxMode ? 'bg-[#f5b942] text-[#08090c]' : 'text-[#9ca3af] hover:text-[#f4f4f6]'
              }`}
            >
              Full Neck
            </button>
            <button
              type="button"
              onClick={() => setFocusBoxMode(true)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                focusBoxMode ? 'bg-[#10b981] text-[#08090c]' : 'text-[#9ca3af] hover:text-[#f4f4f6]'
              }`}
            >
              Focus Box
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#08090c] p-0.5 border border-white/[0.07]">
            {(
              [
                { id: 'full', label: 'All Frets' },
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
                    ? 'bg-[#171a23] text-[#f4f4f6] font-semibold'
                    : 'text-[#9ca3af] hover:text-[#f4f4f6]'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Labels */}
          <div className="flex rounded-lg bg-[#08090c] p-0.5 border border-white/[0.07]">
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
                  labelMode === m.id ? 'bg-[#171a23] text-[#f4f4f6]' : 'text-[#64748b] hover:text-[#9ca3af]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            onClick={onToggleChordSkeleton}
            aria-pressed={showChordSkeleton}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium border transition cursor-pointer ${
              showChordSkeleton
                ? 'border-[#10b981]/45 bg-[#10b981]/10 text-[#10b981]'
                : 'border-white/[0.07] text-[#9ca3af] hover:text-[#f4f4f6]'
            }`}
          >
            Chord Shape
          </button>

          <button
            onClick={() => {
              setDockTab('lick');
              setShowLickBar((v) => !v);
            }}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium border transition cursor-pointer ${
              showLickBar
                ? 'border-[#f5b942]/45 bg-[#f5b942]/10 text-[#f5b942]'
                : 'border-white/[0.07] text-[#9ca3af] hover:text-[#f4f4f6]'
            }`}
          >
            Licks &amp; TAB
          </button>

          <button
            onClick={() => {
              setDockTab('lick');
              setShowRibbon((v) => !v);
            }}
            aria-pressed={showRibbon}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium border transition cursor-pointer ${
              showRibbon
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                : 'border-white/[0.06] text-zinc-400 hover:text-zinc-200'
            }`}
            title="Toggle scrolling TAB ribbon for lick playback"
          >
            <Captions className="h-3 w-3" /> TAB Ribbon
          </button>

          <button
            onClick={() => setShowMoreTools((v) => !v)}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium border transition cursor-pointer ${
              showMoreTools || capo > 0 || focusMode !== 'scale' || compareScaleId !== 'none' || isRecording || fretboardFinish !== 'obsidian' || fretInlay !== 'dots' || showVoiceArcs
                ? 'border-sky-400/40 bg-sky-500/10 text-sky-300'
                : 'border-white/[0.06] text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Neck Tools {showMoreTools ? '▴' : '▾'}
          </button>

          <button
            onClick={handlePlayBox}
            disabled={isPlayingSeq}
            className="flex items-center gap-1 rounded-lg bg-zinc-100 px-3 py-1 text-xs font-semibold text-zinc-950 hover:bg-white transition disabled:opacity-50 cursor-pointer"
          >
            <Play className="h-3 w-3 fill-current" /> Hear Scale
          </button>
        </div>
      </div>

      {/* Collapsible Neck Tools Drawer (Focus, Scale Compare, Capo, Recorder, Orientation) */}
      {showMoreTools && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0c0c10] px-4 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={focusMode}
              onChange={(e) => setFocusMode(e.target.value as NoteFocusMode)}
              className="rounded-lg border border-white/[0.07] bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200 focus:outline-none"
            >
              <option value="scale">Show: Full Scale</option>
              <option value="arpeggio">Show: Chord Arpeggio (1-3-5-7)</option>
              <option value="triad-top">Show: Triads Strings 1-2-3</option>
              <option value="triad-mid">Show: Triads Strings 2-3-4</option>
              <option value="triad-low">Show: Triads Strings 3-4-5</option>
            </select>

            <select
              value={compareScaleId}
              onChange={(e) => setCompareScaleId(e.target.value)}
              className="rounded-lg border border-white/[0.07] bg-zinc-950 px-2.5 py-1 text-xs text-zinc-300 focus:outline-none max-w-[170px]"
            >
              <option value="none">+ Overlay Compare Scale</option>
              {SCALES.filter((s) => s.id !== scale.id).map((s) => (
                <option key={s.id} value={s.id}>
                  Compare: {s.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Fretboard finish"
              value={fretboardFinish}
              onChange={(e) => setFretboardFinish(e.target.value as FretboardFinishId)}
              className="rounded-lg border border-white/[0.07] bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200 focus:outline-none cursor-pointer"
            >
              {(Object.keys(FRETBOARD_FINISHES) as FretboardFinishId[]).map((id) => (
                <option key={id} value={id}>
                  Finish: {FRETBOARD_FINISHES[id].label}
                </option>
              ))}
            </select>

            <select
              aria-label="Fret inlays"
              value={fretInlay}
              onChange={(e) => setFretInlay(e.target.value as FretboardInlayStyle)}
              className="rounded-lg border border-white/[0.07] bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200 focus:outline-none cursor-pointer"
            >
              <option value="dots">Inlays: Dots</option>
              <option value="trapezoids">Inlays: Trapezoids</option>
              <option value="sharkfins">Inlays: Sharkfins</option>
            </select>

            <button
              onClick={() => setShowVoiceArcs((v) => !v)}
              aria-pressed={showVoiceArcs}
              title="Show guide-tone voice-leading arcs during playback"
              className={`rounded-lg border px-2.5 py-1 text-xs transition cursor-pointer ${
                showVoiceArcs
                  ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-white/[0.06] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Voice Arcs
            </button>

            <select
              value={capo}
              onChange={(e) => onChangeCapo(Number(e.target.value))}
              className="rounded-lg border border-white/[0.07] bg-zinc-950 px-2.5 py-1 text-xs font-mono text-amber-400 focus:outline-none cursor-pointer"
            >
              {Array.from({ length: 13 }, (_, i) => (
                <option key={i} value={i} className="bg-zinc-900">
                  {i === 0 ? 'Capo: None' : `Capo: Fret ${i}`}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setIsRecording((r) => !r)}
              className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition cursor-pointer ${
                isRecording
                  ? 'border-rose-500/60 bg-rose-500/15 text-rose-300'
                  : 'border-white/[0.06] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {isRecording ? <Square className="h-3 w-3 fill-current" /> : <Circle className="h-3 w-3 fill-current text-rose-400" />}
              {isRecording ? 'Stop Rec' : `Record Riff${recordedNotes.length > 0 ? ` (${recordedNotes.length})` : ''}`}
            </button>
            {recordedNotes.length > 0 && (
              <>
                <button
                  onClick={handlePlayRecorded}
                  className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                >
                  Play Riff
                </button>
                <button
                  onClick={() => setRecordedNotes([])}
                  className="rounded-lg border border-white/[0.06] px-2 py-1 text-xs text-zinc-500 hover:text-zinc-200 cursor-pointer"
                >
                  Clear
                </button>
              </>
            )}

            <button
              onClick={() => onChangeStringOrientationFlip(!stringOrientationFlip)}
              className="flex items-center gap-1 rounded-lg border border-white/[0.06] px-2.5 py-1 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              <FlipVertical2 className="h-3.5 w-3.5" />
              {stringOrientationFlip ? 'Low Top' : 'High Top'}
            </button>

            <button
              onClick={() => setMaxFrets((f) => (f === 15 ? 22 : f === 22 ? 24 : 15))}
              className="rounded-lg border border-white/[0.06] px-2.5 py-1 font-mono text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              {maxFrets} Frets
            </button>
          </div>
        </div>
      )}

      {/* Row 2: CAGED Position & Chord-Aware Auto-Switch Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.05] bg-[#0d0d11] px-4 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-zinc-500 mr-1">
            CAGED ({noteName(resolvedCaged.cagedRootPc, preferFlats)}{resolvedCaged.cagedIsMinor ? 'm' : ''}):
          </span>
          {cagedWindows.map((win, idx) => {
            const isSelected =
              currentWindow?.shape === win.shape && currentWindow?.minFret === win.minFret;
            const isTargetNext =
              effectiveBridgeView &&
              nextWindow?.shape === win.shape &&
              nextWindow?.minFret === win.minFret;
            return (
              <button
                key={`${win.shape}-${win.minFret}`}
                onClick={() => {
                  onChangeCagedAutoMode('off');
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

        {/* Chord-Aware Auto-Switch Modes */}
        <div className="flex flex-wrap items-center gap-2">
          {scale.isMinorFeel && cagedAutoMode === 'off' && (
            <button
              onClick={() => setRelativeCaged((v) => !v)}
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
            <div className="flex items-center gap-1 text-xs text-zinc-300">
              <SlidersHorizontal className="h-3 w-3 text-zinc-500" />
              <input
                type="number"
                min={0}
                max={customRange[1]}
                value={customRange[0]}
                onChange={(e) => setCustomRange([Math.max(0, Number(e.target.value)), customRange[1]])}
                className="w-10 rounded bg-zinc-900 border border-white/[0.07] px-1 py-0.5 text-center font-mono text-[11px]"
              />
              <span className="text-zinc-600">–</span>
              <input
                type="number"
                min={customRange[0]}
                max={maxFrets}
                value={customRange[1]}
                onChange={(e) => setCustomRange([customRange[0], Math.min(maxFrets, Number(e.target.value))])}
                className="w-10 rounded bg-zinc-900 border border-white/[0.07] px-1 py-0.5 text-center font-mono text-[11px]"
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

          {/* Auto-Switch Strategy Dropdown */}
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3 w-3 text-sky-400" />
            <select
              value={cagedAutoMode}
              onChange={(e) => onChangeCagedAutoMode(e.target.value as CagedAutoMode)}
              title="Automatically switch CAGED shapes based on your chord progression"
              className={`rounded-md border px-2 py-0.5 text-[11px] font-medium focus:outline-none cursor-pointer ${
                cagedAutoMode !== 'off'
                  ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                  : 'border-white/[0.07] bg-zinc-950 text-zinc-400'
              }`}
            >
              <option value="off">Auto-Switch: Off (Manual)</option>
              <option value="chord-nearest">Auto: Chord Voice-Lead (Nearest)</option>
              <option value="chord-bridge">Auto: Chord Bridge (Curr → Next)</option>
              <option value="chord-shape-lock">Auto: Chord Follow (Lock Shape)</option>
              <option value="chord-climb">Auto: Chord Climb Neck</option>
              <option value="scale-cycle">Auto: Cycle Scale C-A-G-E-D / Bar</option>
            </select>

            {cagedAutoMode === 'chord-shape-lock' && (
              <select
                value={preferredCagedShape}
                onChange={(e) => onChangePreferredCagedShape(e.target.value as CagedShapeName)}
                className="rounded-md border border-sky-400/40 bg-zinc-950 px-1.5 py-0.5 font-mono text-[11px] text-sky-300"
              >
                {CAGED_ORDER.map((sh) => (
                  <option key={sh} value={sh}>
                    {sh}-Shape
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      {/* Guidance Line */}
      {(viewMode === 'caged' || viewMode === 'bridge' || cagedAutoMode !== 'off') && currentWindow && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.05] bg-white/[0.015] px-4 py-1.5 text-xs">
          <div className="flex items-center gap-2 text-zinc-300">
            <span className="font-mono font-semibold text-amber-400">
              {currentWindow.shape}-Shape (Box {currentWindow.pentatonicBox})
            </span>
            {effectiveBridgeView && nextWindow ? (
              <>
                <ArrowRight className="h-3.5 w-3.5 text-zinc-500" />
                <span className="font-mono font-semibold text-sky-400">
                  {nextChord ? `${nextChord.symbol} ` : ''}
                  {nextWindow.shape}-Shape
                </span>
                <span className="text-zinc-400 ml-1">
                  {bridgeOverlap
                    ? `Shared bridge frets ${bridgeOverlap[0]}–${bridgeOverlap[1]}!`
                    : `${resolvedCaged.reason}`}
                </span>
              </>
            ) : (
              <span className="text-zinc-400">
                {cagedAutoMode !== 'off' ? resolvedCaged.reason : currentWindow.tip}
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-zinc-500">Anchor f{currentWindow.anchorFret}</span>
        </div>
      )}

      {/* Main Fretboard Neck (Focus Box study view or Full Neck) */}
      {focusBoxMode ? (
        <div className="px-4 py-4 bg-[#0a0a0d]">
          <FocusFretboard
            stringsMidi={stringsMidi}
            rootPc={rootPc}
            scaleIntervals={scale.intervals}
            preferFlats={preferFlats}
            notes={lickNotes}
            activeNote={focusActiveNote}
            boxMin={activeBounds[0]}
            boxMax={activeBounds[1]}
            boxNumber={currentWindow?.pentatonicBox}
            boxLabel={`BOX ${currentWindow?.pentatonicBox ?? 1} · ${activeBounds[0]}–${activeBounds[1]}`}
            phraseLabel={activeLickMeta.label}
            chordLabel={activeChord?.symbol ?? undefined}
            showFingers={showPickAndFingers}
            leftHanded={leftHanded}
            isPlaying={isPlayingSeq || loopLick}
          />
        </div>
      ) : (
      <div className="overflow-x-auto px-4 py-4 bg-[#0a0a0d]">
        <div className="min-w-[940px] select-none">
          <div className="flex items-center mb-1.5">
            <div className={`w-12 shrink-0 text-center font-mono text-[10px] ${fretboardFinish === 'maple' ? 'text-[#4a2c12]' : 'text-zinc-600'}`}>OPEN</div>
            <div className="flex flex-1">
              {visualFretNumbers.map((fret) => {
                const isActiveWin =
                  (viewMode === 'caged' || viewMode === 'bridge' || cagedAutoMode !== 'off') &&
                  currentWindow &&
                  ((fret >= currentWindow.minFret && fret <= currentWindow.maxFret) ||
                    (effectiveBridgeView &&
                      nextWindow &&
                      fret >= nextWindow.minFret &&
                      fret <= nextWindow.maxFret));
                return (
                  <div
                    key={fret}
                    className={`flex-1 text-center font-mono text-[10px] ${
                      fret === 0 ? 'max-w-[50px]' : ''
                    } ${
                      capo > 0 && fret === capo
                        ? fretboardFinish === 'maple'
                          ? 'text-[#8a4d0f] font-bold'
                          : 'text-amber-400 font-bold'
                        : isActiveWin
                          ? fretboardFinish === 'maple'
                            ? 'text-[#2e1a08] font-bold'
                            : 'text-zinc-200 font-semibold'
                          : fretboardFinish === 'maple'
                            ? 'text-[#4a2c12]'
                            : 'text-zinc-600'
                    }`}
                  >
                    {fret === 0 ? '0' : fret}
                  </div>
                );
              })}
            </div>
          </div>

          <div
            className="relative rounded-xl border border-white/[0.07] py-3"
            style={{ background: FRETBOARD_FINISHES[fretboardFinish].background }}
          >
            <div className="pointer-events-none absolute inset-0 flex pl-12">
              {visualFretNumbers.map((fret) => (
                <div
                  key={fret}
                  className={`flex-1 flex flex-col items-center justify-center relative ${
                    fret === 0 ? 'max-w-[50px]' : ''
                  }`}
                >
                  {SINGLE_DOT_FRETS.has(fret) && renderInlay(false)}
                  {DOUBLE_DOT_FRETS.has(fret) && (
                    <div className="flex h-3/4 flex-col items-center justify-between py-1">
                      {renderInlay(true)}
                      {renderInlay(true)}
                    </div>
                  )}
                  {capo > 0 && fret === capo && (
                    <div className="absolute inset-y-0 right-0.5 w-2 rounded-full bg-gradient-to-b from-amber-300 via-amber-500 to-amber-700 opacity-85 z-20" />
                  )}
                </div>
              ))}
            </div>

            {voiceArcs.length > 0 && (
              <div className="pointer-events-none absolute inset-x-0 top-3 bottom-3 z-[5]">
                <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                  {voiceArcs.map((arc) => (
                    <path
                      key={arc.id}
                      d={arc.d}
                      fill="none"
                      stroke="#34d399"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                      style={{ filter: 'drop-shadow(0 0 5px rgba(52,211,153,0.85))' }}
                    />
                  ))}
                </svg>
                {voiceArcs.flatMap((arc) => [
                  <span
                    key={`${arc.id}-from`}
                    className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-300 shadow-[0_0_6px_rgba(52,211,153,0.9)]"
                    style={{ left: `${arc.x1}%`, top: `${arc.y1}%` }}
                  />,
                  <span
                    key={`${arc.id}-to`}
                    className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-300 shadow-[0_0_6px_rgba(52,211,153,0.9)]"
                    style={{ left: `${arc.x2}%`, top: `${arc.y2}%` }}
                  />,
                ])}
              </div>
            )}

            <div className="relative z-10 flex flex-col gap-3">
              {orderedStringIndices.map((stringIdx) => {
                const openMidi = stringsMidi[stringIdx];
                const soundingOpenMidi = capoStringsMidi[stringIdx];
                const openNote = midiToNoteName(soundingOpenMidi, preferFlats);
                // Proportional gauges: wound lows read thick, highs taper thin.
                const thicknessPx = 1 + ((stringMidiMax - openMidi) / Math.max(1, stringMidiMax - stringMidiMin)) * 2.4;
                const woundString = thicknessPx > 2.1;
                const stringPluckNonce = pluckNonce[stringIdx] ?? 0;

                return (
                  <div key={stringIdx} className="relative flex items-center h-7">
                    <button
                      onClick={() => handleNoteClick(stringIdx, 0, soundingOpenMidi)}
                      className={`w-12 shrink-0 text-center font-mono text-[11px] font-semibold transition cursor-pointer ${
                        fretboardFinish === 'maple'
                          ? 'text-[#3a2410] hover:text-[#1d1005]'
                          : 'text-zinc-400 hover:text-amber-300'
                      }`}
                    >
                      {openNote}
                    </button>

                    <div
                      key={`${stringIdx}-${stringPluckNonce}`}
                      className={`pointer-events-none absolute left-12 right-0 top-1/2 -translate-y-1/2 ${
                        stringPluckNonce > 0 ? 'fretlab-string-pluck' : ''
                      }`}
                      style={{
                        height: `${thicknessPx.toFixed(2)}px`,
                        background: woundString
                          ? 'linear-gradient(180deg, #b39b78 0%, #6d5f4c 55%, #544832 100%)'
                          : 'linear-gradient(180deg, #d4d4d8 0%, #71717a 100%)',
                        opacity: 0.7,
                      }}
                    />

                    <div className="flex flex-1 h-full items-center">
                      {visualFretNumbers.map((fret) => {
                        const midi = openMidi + fret;
                        const pc = mod12(midi);
                        const interval = mod12(pc - rootPc);
                        const inScale = scalePcSet.has(pc);
                        const inCompareOnly = compareOnlyPcs.has(pc);
                        const isRoot = pc === mod12(rootPc);
                        const isChordTone = chordPcSet.has(pc);
                        const isCharNote = characteristicSet.has(pc) && !isRoot;
                        const inActiveShape = isInActiveShape(stringIdx, fret);
                        const skeletonInterval = skeletonMap.get(`${stringIdx}-${fret}`);
                        const isRecentlyPlayed = recentKeys.has(`${stringIdx}-${fret}`);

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
                        } else if (inCompareOnly) {
                          dotClass = 'bg-pink-400 text-zinc-950 border-pink-200 font-semibold';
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
                                : 'border-r border-white/[0.07]'
                            }`}
                            style={
                              fret > 0
                                ? {
                                    background:
                                      'linear-gradient(90deg, transparent 96%, rgba(255,255,255,0.13) 98.5%, rgba(0,0,0,0.38) 100%)',
                                  }
                                : undefined
                            }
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
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Root
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Chord Tone
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" /> Borrowed Tone
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-violet-400" /> Mode Color
              </span>
              {compareScale && (
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-pink-400" /> {compareScale.name} Extra
                </span>
              )}
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-600" /> Scale Tone
              </span>
            </div>
            <span className="flex items-center gap-1">
              <Volume2 className="h-3 w-3" /> Click any fret to play
            </span>
          </div>
        </div>
      </div>
      )}

      {/* Tabbed bottom Studio Dock: Backing Band | Lick Generator & TAB Ribbon | CAGED & Scale Map */}
      <div className="border-t border-white/[0.07] bg-[#0c0c10]">
        <div className="flex flex-wrap items-center gap-1 px-4 pt-2.5 pb-1">
          {(
            [
              { id: 'backing', label: 'Backing Band' },
              { id: 'lick', label: 'Lick Generator & TAB Ribbon' },
              { id: 'map', label: 'CAGED & Scale Map' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setDockTab(t.id)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer transition ${
                dockTab === t.id
                  ? 'bg-[#171a23] text-[#f5b942] font-semibold'
                  : 'text-[#9ca3af] hover:text-[#f4f4f6]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {dockTab === 'backing' && (
          <div>
            {backingSlot ?? (
              <div className="px-4 py-6 text-xs text-[#9ca3af]">
                Open the Fretboard &amp; Jam room to use the Backing Band.
              </div>
            )}
          </div>
        )}

        {dockTab === 'map' && (
          <div className="px-4 py-3 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium text-[#9ca3af]">
                CAGED ({noteName(resolvedCaged.cagedRootPc, preferFlats)}{resolvedCaged.cagedIsMinor ? 'm' : ''}) · {scale.name} · Root {noteName(rootPc, preferFlats)}
              </span>
              {cagedWindows.map((win, idx) => (
                <button
                  key={`dock-${win.shape}-${win.minFret}`}
                  type="button"
                  onClick={() => {
                    onChangeCagedAutoMode('off');
                    onSelectCagedIndex(idx);
                    if (viewMode === 'full') onChangeViewMode('caged');
                  }}
                  className="flex items-center gap-1.5 rounded-md border border-white/[0.07] bg-[#101218] px-2 py-0.5 text-xs text-[#9ca3af] hover:text-[#f4f4f6] cursor-pointer"
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: win.color }} />
                  {win.shape} <span className="font-mono text-[10px] opacity-70">{win.minFret}-{win.maxFret}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#9ca3af]">
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#f5b942]" /> Root</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#10b981]" /> Chord Tone</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#64748b]" /> Scale Tone</span>
              <span className="text-[#64748b]">Switch neck views above: All Frets / CAGED / Bridge / 3NPS / Range.</span>
            </div>
          </div>
        )}

        {dockTab === 'lick' && (
          <>
      {showRibbon && lickNotes.length > 0 && (
        <div className="px-4 pb-4 bg-[#0a0a0d]">
          <ScrollingTabRibbon
            notes={lickNotes}
            stringsMidi={stringsMidi}
            capo={capo}
            currentTime={ribbonTime}
            durationSec={Math.max(1, generatedLick.length * ribbonStepSec)}
            boxLabel={`BOX ${currentWindow?.pentatonicBox ?? 1} · ${activeBounds[0]}–${activeBounds[1]}`}
            title={`${activeLickMeta.label} · Lick Playback`}
            showFingers={showPickAndFingers}
            editable={false}
          />
        </div>
      )}

      {/* Comprehensive 12-Style Lick & TAB Generator */}
      {showLickBar && (
        <div className="border-t border-white/[0.07] bg-[#0c0c10] px-4 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-zinc-200">
                Lick & Solo Generator
              </span>
              <select
                value={lickStyle}
                onChange={(e) => setLickStyle(e.target.value as LickStyle)}
                className="rounded-lg border border-white/[0.07] bg-zinc-950 px-2.5 py-1 text-xs font-medium text-amber-300 focus:outline-none cursor-pointer"
              >
                {LICK_STYLE_META.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({m.badge})
                  </option>
                ))}
              </select>
              <span className="hidden md:inline text-[11px] text-zinc-500">
                {activeLickMeta.tip} (f{activeBounds[0]}–{activeBounds[1]})
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Speed */}
              <div className="flex rounded-md bg-zinc-950 p-0.5 border border-white/[0.06]">
                {([0.5, 0.75, 1, 1.25] as const).map((spd) => (
                  <button
                    key={spd}
                    onClick={() => setLickSpeed(spd)}
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] cursor-pointer ${
                      lickSpeed === spd ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>

              <button
                onClick={() => setLickSeed((s) => s + 1)}
                className="rounded-md border border-white/[0.07] px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
              >
                New Variation
              </button>

              <button
                onClick={handleCopyTab}
                className="flex items-center gap-1 rounded-md border border-white/[0.07] px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
              >
                {copiedTab ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                {copiedTab ? 'Copied' : 'Copy TAB'}
              </button>

              <button
                onClick={() => setShowPickAndFingers((v) => !v)}
                className={`rounded-md border px-2.5 py-1 text-[11px] cursor-pointer ${
                  showPickAndFingers
                    ? 'border-sky-400/50 bg-sky-500/15 text-sky-300'
                    : 'border-white/[0.07] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Pick &amp; Fingers
              </button>

              <button
                onClick={() => {
                  if (loopLick) setRibbonTime(0);
                  setLoopLick((v) => !v);
                }}
                className={`flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] cursor-pointer ${
                  loopLick
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-white/[0.07] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Repeat className="h-3 w-3" /> Loop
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

          {/* 6/7-String Monospace TAB Display */}
          <div className="rounded-lg border border-white/[0.06] bg-zinc-950 px-3 py-2 font-mono text-[11px] overflow-x-auto">
            {[...stringsMidi].reverse().map((openM, revIdx) => {
              const sIdx = stringsMidi.length - 1 - revIdx;
              const sLabel = midiToNoteName(openM, preferFlats).replace(/\d/, '').padEnd(2, ' ');
              return (
                <div key={sIdx} className="flex items-center leading-4 text-zinc-500">
                  <span className="text-zinc-400 mr-2">{sLabel}|</span>
                  {generatedLick.map((step, idx) => {
                    const hit = step.hits.find((h) => h.stringIndex === sIdx);
                    const suffix =
                      hit && step.technique === 'slide'
                        ? '/'
                        : hit && step.technique === 'bend'
                          ? 'b'
                          : hit && step.technique === 'hammer'
                            ? 'h'
                            : hit && step.technique === 'pull'
                              ? 'p'
                              : hit && step.technique === 'tap'
                                ? 'T'
                                : '';
                    const cell = hit ? `${hit.fret}${suffix}`.padEnd(3, '-') : '---';
                    const isRecent = hit ? recentKeys.has(`${hit.stringIndex}-${hit.fret}`) : false;
                    return (
                      <span
                        key={idx}
                        className={
                          hit
                            ? isRecent
                              ? 'text-amber-300 font-bold'
                              : step.technique === 'target'
                                ? 'text-emerald-400 font-bold'
                                : 'text-zinc-100 font-semibold'
                            : 'text-zinc-800'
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

            {showPickAndFingers && generatedLick.length > 0 && (
              <>
                <div className="flex items-center leading-4 text-sky-400/90 mt-1 pt-1 border-t border-white/[0.05]">
                  <span className="text-zinc-500 mr-2">Pk|</span>
                  {generatedLick.map((step, idx) => {
                    const sym =
                      step.technique === 'hammer'
                        ? 'H'
                        : step.technique === 'pull'
                          ? 'P'
                          : step.technique === 'tap'
                            ? 'T'
                            : idx % 2 === 0
                              ? '↓'
                              : '↑';
                    return (
                      <span key={idx} className="inline-block w-[24.2px] text-center font-semibold">
                        {sym}
                      </span>
                    );
                  })}
                </div>
                <div className="flex items-center leading-4 text-amber-300/80">
                  <span className="text-zinc-500 mr-2">Fg|</span>
                  {generatedLick.map((step, idx) => {
                    const hit = step.hits[0];
                    const fret = hit?.fret ?? 0;
                    const finger =
                      fret === 0 ? '0' : String(Math.min(4, Math.max(1, fret - activeBounds[0] + 1)));
                    return (
                      <span key={idx} className="inline-block w-[24.2px] text-center">
                        {finger}
                      </span>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}
          </>
        )}
      </div>
    </div>
  );
};

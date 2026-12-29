import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  CircleDot,
  Download,
  Eye,
  EyeOff,
  FileAudio,
  FileUp,
  Film,
  Link2,
  MapPin,
  Pause,
  Play,
  Radio,
  Repeat,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { ScaleDefinition, SongProject, SongSectionType } from '../engine/theory';
import {
  SCALES,
  STRUM_PATTERNS,
  mod12,
  noteName,
  parseChordSymbol,
  shouldUseFlats,
} from '../engine/theory';
import { audioEngine } from '../engine/audioEngine';
import { soundfontEngine } from '../engine/soundfont';
import { startLookaheadScheduler } from '../engine/lookaheadScheduler';
import { detectPitchNsdf, analyzeChromagram } from '../engine/audioDetection';
import {
  MIC_DSP,
  computeCalibratedGate,
  computeSpectralFlatness,
  createGuitarMicAnalyser,
  isTonalGuitarFrame,
  median,
  ThreeFrameNoteLock,
} from '../engine/audioDsp';
import { MicGateMeter } from './MicGateMeter';
import type { ChordSegment } from '../engine/trackAnalyzer';
import {
  decodeAudioBufferToTab,
  optimizeFretPath,
} from '../engine/videoTabDecoder';
import {
  formatTabToken,
  organizeStudy,
  parseStudyPack,
  parseYouTubeVideoId,
  serializeStudyPack,
  shortTuningLabel,
} from '../engine/coaching';
import { parseAsciiTab, parseGuitarProFile, type GpParsedFile } from '../engine/tabImporter';
import { buildEtudePlaybackPlan, getStudyEtude } from '../engine/studyEtudes';
import type { StudyCallout, StudyDocument, StudyNote } from '../engine/studyTypes';
import { CoachingCard } from './CoachingCard';
import { FocusFretboard } from './FocusFretboard';
import { ScrollingTabRibbon } from './ScrollingTabRibbon';
import { GuitarCoach } from './GuitarCoach';
import { LessonOverlay } from './LessonOverlay';
import type { TechniqueAudit } from '../engine/techniqueAudit';

interface YtPlayer {
  destroy(): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  setPlaybackRate(rate: number): void;
  getPlayerState(): number;
}

interface YtNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (event: { data: number }) => void;
        onError?: () => void;
      };
    },
  ) => YtPlayer;
  loaded?: number;
}

const ACCEPT_LOCAL = '.mp4,.webm,.mov,.mp3,.wav,.ogg,.m4a,video/*,audio/*';

export interface SoloCinemaProps {
  stringsMidi: number[];
  capo: number;
  selectedTuningId: string;
  rootPc: number;
  scale: ScaleDefinition;
  onSendTabToStudio: (notes: StudyNote[], stringsMidi: number[], title: string) => void;
  onSendChordsToJam: (chords: string[], bpm: number, rootPc: number, isMinor: boolean) => void;
  onSendToSong?: (song: SongProject) => void;
  onOpenSlowdowner?: () => void;
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function parseBoxRange(label?: string): { min?: number; max?: number } {
  if (!label) return {};
  const match = /·\s*(\d+)–(\d+)/.exec(label);
  if (!match) return {};
  return { min: Number(match[1]), max: Number(match[2]) };
}

export const SoloCinema: React.FC<SoloCinemaProps> = ({
  stringsMidi,
  capo,
  selectedTuningId,
  rootPc,
  scale,
  onSendTabToStudio,
  onSendChordsToJam,
  onSendToSong,
  onOpenSlowdowner,
}) => {
  /* --------------------------- Core study state --------------------------- */
  const [doc, setDoc] = useState<StudyDocument | null>(() => getStudyEtude('etude-comfortably-numb'));
  const [activeEtudeId, setActiveEtudeId] = useState<string | null>('etude-comfortably-numb');
  const [mainTab, setMainTab] = useState<'player' | 'video' | 'import' | 'coach'>('player');
  const [mode, setMode] = useState<'local' | 'youtube'>('local');
  const [decodeMode, setDecodeMode] = useState<'isolated-guitar' | 'full-band-mix'>('isolated-guitar');
  const [currentTime, setCurrentTime] = useState(0);
  const [tabSyncOffsetSec, setTabSyncOffsetSec] = useState(0);
  const [asciiTabInput, setAsciiTabInput] = useState('');
  const [importTitle, setImportTitle] = useState('');
  const [importBpm, setImportBpm] = useState(120);
  const [gpParsed, setGpParsed] = useState<GpParsedFile | null>(null);
  const [gpTrackIdx, setGpTrackIdx] = useState(0);
  const [gpInputRef] = [useRef<HTMLInputElement | null>(null)];
  const [desktopYtDlp, setDesktopYtDlp] = useState(false);
  const [ytFetchingDesktop, setYtFetchingDesktop] = useState(false);

  useEffect(() => {
    let active = true;
    void window.fretlabDesktop?.hasYtDlp().then((has) => {
      if (active) setDesktopYtDlp(Boolean(has));
    });
    return () => {
      active = false;
    };
  }, []);

  // Local media + decode state
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [localFileName, setLocalFileName] = useState('');
  const [localKind, setLocalKind] = useState<'video' | 'audio'>('video');
  const [localDuration, setLocalDuration] = useState(0);
  const [localDecoded, setLocalDecoded] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [decoding, setDecoding] = useState(false);
  const [decodeProgress, setDecodeProgress] = useState(0);
  const [decodeError, setDecodeError] = useState('');
  const [mediaPlaying, setMediaPlaying] = useState(false);

  // Transport state
  const [speed, setSpeed] = useState(1);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [loopOn, setLoopOn] = useState(false);
  const [etudePlaying, setEtudePlaying] = useState(false);

  // YouTube state
  const [ytInput, setYtInput] = useState('');
  const [synthGuideOn, setSynthGuideOn] = useState(false);
  const [ytVideoId, setYtVideoId] = useState<string | null>(null);
  const [ytReady, setYtReady] = useState(false);
  const [ytPlaying, setYtPlaying] = useState(false);
  const [ytDuration, setYtDuration] = useState(0);
  const [ytError, setYtError] = useState('');
  const [offline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);

  // Live capture state
  const [liveListening, setLiveListening] = useState(false);
  const [liveChord, setLiveChord] = useState<string | null>(null);
  const [liveNote, setLiveNote] = useState<StudyNote | null>(null);
  const [liveNoteName, setLiveNoteName] = useState<string | null>(null);
  const [liveError, setLiveError] = useState('');
  const [liveGate, setLiveGate] = useState<number>(MIC_DSP.minGate);
  const [liveRms, setLiveRms] = useState(0);
  const [capturedNotes, setCapturedNotes] = useState<StudyNote[]>([]);

  // View toggles & callouts
  const [showRibbon, setShowRibbon] = useState(true);
  const [showFocus, setShowFocus] = useState(true);
  const [showFingers, setShowFingers] = useState(true);
  const [showHud, setShowHud] = useState(true);
  const [showToolsRow, setShowToolsRow] = useState(false);
  const [toneLoading, setToneLoading] = useState(false);
  const [annotateMode, setAnnotateMode] = useState(false);
  const [selectedCalloutId, setSelectedCalloutId] = useState<string | null>(null);
  const [importError, setImportError] = useState('');
  // Coach & Audit tab (kept mounted after first visit) + Phase-5 Lesson HUD
  const [coachVisited, setCoachVisited] = useState(false);
  const [lastAudit, setLastAudit] = useState<TechniqueAudit | null>(null);
  const [showLessonHud, setShowLessonHud] = useState(false);

  /* ------------------------------- Refs ---------------------------------- */
  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const localInputRef = useRef<HTMLInputElement | null>(null);
  const studyInputRef = useRef<HTMLInputElement | null>(null);
  const ytMountRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YtPlayer | null>(null);
  const localUrlRef = useRef<string | null>(null);
  const localBufferRef = useRef<AudioBuffer | null>(null);
  const decodeAbortRef = useRef<AbortController | null>(null);
  const etudeStopSchedulerRef = useRef<(() => void) | null>(null);
  const etudeSourcesRef = useRef<{ stop: () => void }[]>([]);
  const etudeAnchorRef = useRef<{ ctxTime: number; pos: number; rate: number } | null>(null);
  const etudeGenRef = useRef(0);
  const liveGenRef = useRef(0);
  const lastSpeedRef = useRef(speed);
  const liveGateRef = useRef<number>(MIC_DSP.minGate);
  const liveRmsUiRef = useRef(0);

  const liveRafRef = useRef<number | null>(null);
  const liveStreamRef = useRef<MediaStream | null>(null);
  const liveSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const liveAnalyserRef = useRef<AnalyserNode | null>(null);
  const liveStartRef = useRef(0);
  const liveLastTickRef = useRef(0);
  const liveCapturedRef = useRef<StudyNote[]>([]);
  const liveOpenRef = useRef<{ midi: number; start: number; lastSeen: number; stringIndex: number; fret: number } | null>(null);
  const liveSmoothedRef = useRef<number[]>(new Array<number>(12).fill(0));
  const liveChordLogRef = useRef<{ chord: string; start: number }[]>([]);
  const liveCounterRef = useRef(0);
  const liveListeningRef = useRef(false);

  const docRef = useRef<StudyDocument | null>(doc);
  const currentTimeRef = useRef(currentTime);
  const speedRef = useRef(speed);
  const loopRef = useRef({ loopOn, loopA, loopB });
  const stringsRef = useRef({ stringsMidi, capo, selectedTuningId });
  useEffect(() => {
    docRef.current = doc;
    currentTimeRef.current = currentTime;
    speedRef.current = speed;
    loopRef.current = { loopOn, loopA, loopB };
    stringsRef.current = { stringsMidi, capo, selectedTuningId };
  });

  /* --------------------------- Derived values ---------------------------- */
  const isEtudeDoc = doc?.sourceKind === 'etude' || (!!doc && !ytVideoId && !localUrl);
  const studyTime = Math.max(0, currentTime - tabSyncOffsetSec);
  const transportDuration = mode === 'youtube' && ytVideoId
    ? ytDuration || doc?.durationSec || 0
    : isEtudeDoc
      ? doc?.durationSec ?? 0
      : localDuration || doc?.durationSec || 0;
  const isPlaying = mode === 'youtube' && ytReady
    ? ytPlaying
    : isEtudeDoc
      ? etudePlaying
      : mediaPlaying;

  const displayNotes = useMemo(() => {
    if (liveListening) {
      return liveNote ? [...capturedNotes, liveNote] : capturedNotes;
    }
    return doc?.notes ?? [];
  }, [liveListening, liveNote, capturedNotes, doc]);

  const sortedNotes = useMemo(
    () => [...displayNotes].sort((a, b) => a.startSec - b.startSec || a.stringIndex - b.stringIndex),
    [displayNotes],
  );

  const activeNote = useMemo<StudyNote | null>(() => {
    if (liveListening) return liveNote;
    if (sortedNotes.length === 0) return null;
    let sounding: StudyNote | null = null;
    for (const n of sortedNotes) {
      if (studyTime >= n.startSec - 0.03 && studyTime <= n.endSec + 0.03) {
        if (!sounding || n.startSec > sounding.startSec) sounding = n;
      }
    }
    if (sounding) return sounding;
    let nearest: StudyNote | null = null;
    let bestDist = etudePlaying || mediaPlaying || ytPlaying ? 0.5 : Number.POSITIVE_INFINITY;
    for (const n of sortedNotes) {
      const dist = Math.min(Math.abs(n.startSec - studyTime), Math.abs(n.endSec - studyTime));
      if (dist < bestDist) {
        bestDist = dist;
        nearest = n;
      }
    }
    return nearest;
  }, [liveListening, liveNote, sortedNotes, studyTime, etudePlaying, mediaPlaying, ytPlaying]);

  const activePhrase = useMemo(() => {
    if (!doc || doc.phrases.length === 0) return null;
    const t = activeNote ? activeNote.startSec : studyTime;
    for (const p of doc.phrases) {
      if (t >= p.startSec - 0.05 && t <= p.endSec + 0.05) return p;
    }
    let best = doc.phrases[0];
    let bestDist = Number.POSITIVE_INFINITY;
    for (const p of doc.phrases) {
      const dist = t < p.startSec ? p.startSec - t : t - p.endSec;
      if (dist < bestDist) {
        best = p;
        bestDist = dist;
      }
    }
    return best;
  }, [doc, activeNote, studyTime]);

  const focusStringsBase = doc?.stringsMidi ?? stringsMidi;
  const focusCapo = doc?.capo ?? capo;
  const focusStrings = useMemo(
    () => focusStringsBase.map((m) => m + focusCapo),
    [focusStringsBase, focusCapo],
  );
  const focusScaleIntervals = useMemo(() => {
    if (liveChord) {
      const parsed = parseChordSymbol(liveChord);
      if (parsed) return parsed.intervals.includes(3) ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
    }
    if (doc?.scaleId) {
      const found = SCALES.find((s) => s.id === doc.scaleId);
      if (found) return found.intervals;
    }
    return doc ? (doc.keyIsMinor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]) : scale.intervals;
  }, [doc, liveChord, scale.intervals]);
  const focusRootPc = liveChord
    ? parseChordSymbol(liveChord)?.rootPc ?? doc?.keyRootPc ?? rootPc
    : doc?.keyRootPc ?? rootPc;

  const boxRange = useMemo(() => parseBoxRange(activePhrase?.boxLabel), [activePhrase]);
  const ribbonDuration = liveListening
    ? Math.max(8, currentTime + 4)
    : doc?.durationSec ?? 0;

  const nextChordLabel = useMemo(() => {
    const chords = doc?.chords ?? [];
    const currentChord = activePhrase?.chord ?? activeNote?.chord ?? null;
    const upcoming = chords.find((c) => c.startSec > currentTime + 0.05);
    if (upcoming && upcoming.chord !== currentChord) return upcoming.chord;
    const idx = chords.findIndex((c) => c.chord === currentChord);
    if (idx >= 0 && idx + 1 < chords.length) return chords[idx + 1].chord;
    return upcoming?.chord ?? null;
  }, [doc, activePhrase, activeNote, currentTime]);

  /* ---------------------------- Media controls --------------------------- */
  useEffect(() => {
    const el = mediaRef.current;
    if (!el) return;
    el.playbackRate = speed;
    const legacy = el as HTMLVideoElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean };
    legacy.preservesPitch = true;
    legacy.webkitPreservesPitch = true;
  }, [speed, localUrl]);

  useEffect(() => {
    const player = ytPlayerRef.current;
    if (player && ytReady) {
      try {
        player.setPlaybackRate(speed);
      } catch {
        // Some videos restrict playback rate changes.
      }
    }
  }, [speed, ytReady]);

  useEffect(() => {
    if (!mediaPlaying) return;
    let raf = 0;
    const tick = () => {
      const el = mediaRef.current;
      if (el) {
        const t = el.currentTime;
        setCurrentTime(t);
        const { loopOn: on, loopA: a, loopB: b } = loopRef.current;
        if (on && a !== null && b !== null && b > a && t >= b) {
          try {
            el.currentTime = a;
          } catch {
            // Ignore seek race while loading.
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mediaPlaying]);

  const stopEtude = useCallback((updatePlaying = true) => {
    etudeGenRef.current += 1;
    if (etudeStopSchedulerRef.current) {
      etudeStopSchedulerRef.current();
      etudeStopSchedulerRef.current = null;
    }
    for (const src of etudeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Already ended.
      }
    }
    etudeSourcesRef.current = [];
    etudeAnchorRef.current = null;
    setToneLoading(false);
    if (updatePlaying) setEtudePlaying(false);
  }, []);

  /**
   * Plays the study from `offset` seconds through a 100ms lookahead scheduler.
   * Lead, backing chords, bass and drums all share ONE beat-locked plan and ONE
   * AudioContext clock so pause, seek, loop, and speed changes never double-trigger.
   */
  const playEtudeFrom = useCallback((offset: number) => {
    const startPlayback = async (fromOffset: number) => {
      const current = docRef.current;
      if (!current || current.notes.length === 0) return;
      stopEtude(false);
      const generation = etudeGenRef.current;
      const ctx = audioEngine.ensureContext();
      void ctx.resume?.();
      // Preload recorded guitar tone before the first note; show a subtle pill.
      if (!soundfontEngine.isBandReady()) {
        setToneLoading(true);
        await Promise.race([
          audioEngine.warmupBandSamples(ctx),
          new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
        ]);
        if (generation !== etudeGenRef.current) return;
        setToneLoading(false);
      }
      const startAt = ctx.currentTime + 0.05;
      const startOffset = Math.max(0, Math.min(current.durationSec, fromOffset));
      const spd = Math.max(0.25, speedRef.current);
      const plan = buildEtudePlaybackPlan(current);
      const sources: { stop: () => void }[] = [];
      const whenOf = (sec: number) => startAt + Math.max(0, sec - startOffset) / spd;
      let leadIdx = plan.lead.findIndex((ev) => ev.endSec > startOffset + 0.005);
      if (leadIdx < 0) leadIdx = plan.lead.length;
      let chordIdx = plan.chords.findIndex((ch) => ch.endSec > startOffset + 0.02);
      if (chordIdx < 0) chordIdx = plan.chords.length;
      let bassIdx = plan.bass.findIndex((b) => b.endSec > startOffset + 0.01);
      if (bassIdx < 0) bassIdx = plan.bass.length;
      let drumIdx = plan.drums.findIndex((d) => d.startSec >= startOffset - 0.005);
      if (drumIdx < 0) drumIdx = plan.drums.length;

      etudeSourcesRef.current = sources;
      etudeAnchorRef.current = { ctxTime: startAt, pos: startOffset, rate: spd };
      setEtudePlaying(true);

      const stopSched = startLookaheadScheduler(
        ctx,
        (horizon) => {
          if (generation !== etudeGenRef.current) return;
          while (leadIdx < plan.lead.length) {
            const ev = plan.lead[leadIdx];
            const when = whenOf(ev.startSec);
            if (when > horizon) break;
            leadIdx += 1;
            const note = ev.note;
            const dur = Math.max(0.1, Math.min(4.0, (ev.endSec - Math.max(ev.startSec, startOffset)) / spd));
            const handle = audioEngine.playLeadGuitarNote(note.baseMidi, dur, note.muted ? 0.14 : 0.28, when, {
              bendSemitones: note.bend > 0 ? note.bend : undefined,
              bendRelease: note.bendRelease,
              vibrato: note.vibrato,
              slideFromRatio: note.slide === '/' ? Math.pow(2, -2 / 12) : undefined,
              muted: note.muted,
              delayTimeSec: 0.355 / spd,
            });
            sources.push(handle);
            if (sources.length > 48) sources.shift();
          }
          while (chordIdx < plan.chords.length) {
            const ch = plan.chords[chordIdx];
            const segStart = Math.max(ch.startSec, startOffset);
            const when = whenOf(segStart);
            if (when > horizon) break;
            chordIdx += 1;
            const dur = Math.max(0.35, (ch.endSec - segStart) / spd);
            audioEngine.playChordComp(ch.chord, dur, 0.13, 'strum', when);
          }
          while (bassIdx < plan.bass.length) {
            const b = plan.bass[bassIdx];
            const when = whenOf(b.startSec);
            if (when > horizon) break;
            bassIdx += 1;
            const dur = Math.max(0.12, (b.endSec - Math.max(b.startSec, startOffset)) / spd);
            audioEngine.playBassNote(b.midi, dur, 0.24, when);
          }
          while (drumIdx < plan.drums.length) {
            const d = plan.drums[drumIdx];
            const when = whenOf(d.startSec);
            if (when > horizon) break;
            drumIdx += 1;
            audioEngine.playDrumHit(d.type, d.velocity, 0.2, when);
          }
        },
        (audioNow) => {
          const anchor = etudeAnchorRef.current;
          if (!anchor || generation !== etudeGenRef.current) return;
          const t = anchor.pos + Math.max(0, audioNow - anchor.ctxTime) * anchor.rate;
          const { loopOn: on, loopA: a, loopB: b } = loopRef.current;
          if (on && a !== null && b !== null && b > a && t >= b) {
            void startPlayback(a);
            return;
          }
          if (t >= current.durationSec - 1e-4) {
            // End of solo: stop and rewind to 0:00 so the next Play starts cleanly.
            stopEtude(true);
            currentTimeRef.current = 0;
            setCurrentTime(0);
            return;
          }
          currentTimeRef.current = Math.max(0, t);
          setCurrentTime(Math.max(0, t));
        },
      );
      etudeStopSchedulerRef.current = stopSched;
    };
    void startPlayback(offset);
  }, [stopEtude]);

  // Speed changes rescale the master clock from the current audio position (zero drift).
  useEffect(() => {
    if (speed === lastSpeedRef.current) return;
    lastSpeedRef.current = speed;
    speedRef.current = speed;
    if (!etudePlaying) return;
    const current = docRef.current;
    const anchor = etudeAnchorRef.current;
    if (!current || current.notes.length === 0 || !anchor) return;
    const ctx = audioEngine.ensureContext();
    const pos = Math.max(
      0,
      Math.min(current.durationSec, anchor.pos + (ctx.currentTime - anchor.ctxTime) * anchor.rate),
    );
    playEtudeFrom(pos);
  }, [speed, etudePlaying, playEtudeFrom]);

  const seekTo = useCallback((t: number) => {
    const dur = Math.max(0, transportDuration);
    const clamped = Math.max(0, Math.min(dur || t, t));
    setCurrentTime(clamped);
    const el = mediaRef.current;
    if (el && mode !== 'youtube' && docRef.current?.sourceKind !== 'etude') {
      try {
        el.currentTime = clamped;
      } catch {
        // Media not ready yet.
      }
    }
    if (mode === 'youtube' && ytPlayerRef.current && ytReady) {
      try {
        ytPlayerRef.current.seekTo(clamped, true);
      } catch {
        // Player not ready.
      }
    }
    if (docRef.current && docRef.current.notes.length > 0 && mode !== 'youtube' && !localUrlRef.current && etudePlaying) {
      playEtudeFrom(clamped);
    }
  }, [transportDuration, mode, ytReady, etudePlaying, playEtudeFrom]);

  const togglePlay = useCallback(() => {
    if (mode === 'youtube' && ytPlayerRef.current && ytReady) {
      try {
        if (ytPlayerRef.current.getPlayerState() === 1) ytPlayerRef.current.pauseVideo();
        else ytPlayerRef.current.playVideo();
      } catch {
        setYtError('The YouTube player is not ready yet.');
      }
      return;
    }
    if (docRef.current && docRef.current.notes.length > 0 && !localUrlRef.current) {
      if (etudePlaying) {
        stopEtude(true);
      } else {
        const start = currentTimeRef.current >= docRef.current.durationSec - 0.08 ? 0 : currentTimeRef.current;
        setCurrentTime(start);
        playEtudeFrom(start);
      }
      return;
    }
    const el = mediaRef.current;
    if (!el) return;
    audioEngine.ensureContext();
    if (el.paused) {
      if (Number.isFinite(el.duration) && el.currentTime >= el.duration - 0.05) {
        el.currentTime = 0;
        setCurrentTime(0);
      }
      void el.play().catch(() => setDecodeError('Playback was blocked by the browser. Press Play again.'));
    } else {
      el.pause();
    }
  }, [mode, ytReady, etudePlaying, stopEtude, playEtudeFrom]);

  const setLoopPoint = (which: 'a' | 'b') => {
    const t = currentTimeRef.current;
    if (which === 'a') {
      setLoopA(t);
      setLoopB((prev) => (prev !== null && prev <= t ? null : prev));
    } else {
      setLoopB(t);
      setLoopA((prev) => (prev !== null && t <= prev ? null : prev));
    }
  };

  /* ------------------------- Local file load/decode ---------------------- */
  const loadLocalFile = useCallback(async (file: File) => {
    stopEtude(true);
    const media = mediaRef.current;
    if (media) media.pause();
    ytPlayerRef.current?.pauseVideo();
    decodeAbortRef.current?.abort();
    setDecodeError('');
    setDecodeProgress(0);
    setDecoding(false);
    setDoc(null);
    setActiveEtudeId(null);
    setLoopA(null);
    setLoopB(null);
    setLoopOn(false);
    setCurrentTime(0);
    setLocalDecoded(false);
    setLocalDuration(0);
    setLocalFileName(file.name);
    const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/i.test(file.name);
    setLocalKind(isVideo ? 'video' : 'audio');
    if (localUrlRef.current) URL.revokeObjectURL(localUrlRef.current);
    const url = URL.createObjectURL(file);
    localUrlRef.current = url;
    setLocalUrl(url);
    try {
      const arrayBuffer = await file.arrayBuffer();
      const ctx = audioEngine.ensureContext();
      const decoded = await ctx.decodeAudioData(arrayBuffer);
      localBufferRef.current = decoded;
      setLocalDuration(decoded.duration);
      setLocalDecoded(true);
    } catch {
      localBufferRef.current = null;
      setLocalDecoded(false);
      setDecodeError(
        isVideo
          ? 'Could not decode an audio track from this video. Try MP4 (AAC) or WebM (Opus), or load the song as MP3/WAV/M4A.'
          : 'Could not decode this audio file. Try MP3, WAV, OGG, or M4A.',
      );
    }
  }, [stopEtude]);

  const runDecode = useCallback(async () => {
    const buffer = localBufferRef.current;
    if (!buffer) {
      setDecodeError('Load a local video or audio file first.');
      return;
    }
    decodeAbortRef.current?.abort();
    const controller = new AbortController();
    decodeAbortRef.current = controller;
    setDecoding(true);
    setDecodeProgress(0);
    setDecodeError('');
    try {
      const { stringsMidi: curStrings, capo: curCapo, selectedTuningId: curTuning } = stringsRef.current;
      const result = await decodeAudioBufferToTab(buffer, {
        title: localFileName.replace(/\.[^.]+$/, '') || 'Decoded Track',
        stringsMidi: curStrings,
        capo: curCapo,
        tuningId: curTuning,
        tuningLabel: shortTuningLabel(curTuning),
        mode: decodeMode,
        signal: controller.signal,
        onProgress: (p) => setDecodeProgress(p),
      });
      if (controller.signal.aborted) return;
      setDoc(result);
      setActiveEtudeId(null);
      setDecodeProgress(1);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setDecodeError(err instanceof Error ? err.message : 'Decoding failed for this audio track.');
      }
    } finally {
      setDecoding(false);
    }
  }, [localFileName, decodeMode]);

  const handleImportAsciiTab = () => {
    setImportError('');
    try {
      const parsed = parseAsciiTab(asciiTabInput, {
        title: importTitle.trim() || undefined,
        bpm: importBpm,
        stringsMidi,
        capo,
        tuningId: selectedTuningId,
      });
      stopEtude(true);
      setDoc(parsed);
      setActiveEtudeId(null);
      setCurrentTime(0);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not parse ASCII TAB.');
    }
  };

  const handleLoadGpFile = async (file: File) => {
    setImportError('');
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const parsed = parseGuitarProFile(buf);
      setGpParsed(parsed);
      const leadIdx = Math.max(
        0,
        parsed.tracks.findIndex((t) => !t.isPercussion && /lead|solo|guitar|elec/i.test(t.name))
      );
      setGpTrackIdx(leadIdx);
      stopEtude(true);
      setDoc(parsed.buildDocument(leadIdx));
      setActiveEtudeId(null);
      setCurrentTime(0);
    } catch (err) {
      setGpParsed(null);
      setImportError(err instanceof Error ? err.message : 'Could not read Guitar Pro file.');
    }
  };

  const cancelDecode = () => {
    decodeAbortRef.current?.abort();
    setDecoding(false);
  };

  /* --------------------------- Etude loading ----------------------------- */
  const loadEtude = (id: string) => {
    const next = getStudyEtude(id);
    if (!next) return;
    stopEtude(true);
    const media = mediaRef.current;
    if (media) media.pause();
    ytPlayerRef.current?.pauseVideo();
    setMode('local');
    setDoc(next);
    setActiveEtudeId(id);
    setCurrentTime(0);
    setLoopA(null);
    setLoopB(null);
    setDecodeError('');
    setSelectedCalloutId(null);
  };

  /* ----------------------------- YouTube --------------------------------- */
  const loadYouTube = () => {
    const id = parseYouTubeVideoId(ytInput);
    if (!id) {
      setYtError('Paste a valid YouTube watch, youtu.be or Shorts link.');
      return;
    }
    if (offline) {
      setYtError('You are offline. YouTube playback needs an internet connection — use Upload Video / MP3 mode.');
      return;
    }
    stopEtude(true);
    const media = mediaRef.current;
    if (media) media.pause();
    setMode('youtube');
    setYtVideoId(id);
    setYtError('');
    setYtReady(false);
    setYtPlaying(false);
    setYtDuration(0);
    setCurrentTime(0);
    setLoopA(null);
    setLoopB(null);
  };

  const fetchAndDecodeDesktopYoutube = async () => {
    const bridge = window.fretlabDesktop;
    if (!bridge) return;
    const id = parseYouTubeVideoId(ytInput);
    if (!id) {
      setYtError('Paste a valid YouTube URL first.');
      return;
    }
    setYtFetchingDesktop(true);
    setYtError('');
    setDecodeError('');
    try {
      const res = await bridge.fetchYoutubeAudio(ytInput);
      if (!res.ok) {
        setYtError(res.error);
        return;
      }
      const bytesCopy = new Uint8Array(res.bytes);
      const file = new File([bytesCopy.buffer], res.fileName, { type: 'audio/mpeg' });
      const ctx = audioEngine.ensureContext();
      const decoded = await ctx.decodeAudioData(bytesCopy.buffer.slice(0));
      localBufferRef.current = decoded;
      setLocalDuration(decoded.duration);
      setLocalDecoded(true);
      setLocalFileName(file.name);
      setLocalKind('audio');
      setDecoding(true);
      setDecodeProgress(0);
      const { stringsMidi: curStrings, capo: curCapo, selectedTuningId: curTuning } = stringsRef.current;
      const result = await decodeAudioBufferToTab(decoded, {
        title: `YouTube · ${id}`,
        stringsMidi: curStrings,
        capo: curCapo,
        tuningId: curTuning,
        tuningLabel: shortTuningLabel(curTuning),
        onProgress: (p) => setDecodeProgress(p),
      });
      setDoc(result);
      setActiveEtudeId(null);
      setDecodeProgress(1);
    } catch (err) {
      setYtError(err instanceof Error ? err.message : 'Desktop YouTube decode failed.');
    } finally {
      setYtFetchingDesktop(false);
      setDecoding(false);
    }
  };

  useEffect(() => {
    if (!ytVideoId || mode !== 'youtube') return;
    let disposed = false;
    let player: YtPlayer | null = null;
    const mount = ytMountRef.current;
    if (!mount) return;
    mount.innerHTML = '';
    const host = document.createElement('div');
    mount.appendChild(host);

    const createPlayer = () => {
      const yt = (window as unknown as { YT?: YtNamespace }).YT;
      if (disposed || !yt?.Player) return;
      try {
        player = new yt.Player(host, {
          videoId: ytVideoId,
          width: '100%',
          height: '100%',
          playerVars: {
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (disposed) return;
              ytPlayerRef.current = player;
              setYtReady(true);
              try {
                player?.setPlaybackRate(speedRef.current);
                setYtDuration(player?.getDuration() ?? 0);
              } catch {
                // Ignore rate/duration errors.
              }
            },
            onStateChange: (ev) => {
              if (disposed) return;
              setYtPlaying(ev.data === 1);
            },
            onError: () => {
              if (!disposed) setYtError('This YouTube video cannot be embedded or is unavailable.');
            },
          },
        });
        ytPlayerRef.current = player;
      } catch {
        setYtError('Could not start the YouTube player. Check your connection and try again.');
      }
    };

    const win = window as unknown as {
      YT?: YtNamespace;
      onYouTubeIframeAPIReady?: () => void;
    };
    if (win.YT?.Player) {
      createPlayer();
    } else {
      const existing = document.querySelector('script[data-fretlab-yt]');
      if (!existing) {
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        script.setAttribute('data-fretlab-yt', '1');
        script.addEventListener('error', () => {
          if (!disposed) setYtError('YouTube is unreachable (offline or blocked). Use Local Video/Audio mode instead.');
        });
        document.head.appendChild(script);
      }
      const previous = win.onYouTubeIframeAPIReady;
      win.onYouTubeIframeAPIReady = () => {
        previous?.();
        createPlayer();
      };
    }

    return () => {
      disposed = true;
      setYtReady(false);
      setYtPlaying(false);
      ytPlayerRef.current = null;
      try {
        player?.destroy();
      } catch {
        // Player may already be destroyed.
      }
      mount.innerHTML = '';
    };
  }, [ytVideoId, mode]);

  // Poll YouTube playhead for smooth ribbon, focus neck and A-B loop.
  useEffect(() => {
    if (mode !== 'youtube' || !ytReady || !ytPlaying) return;
    let raf = 0;
    let lastSync = 0;
    const tick = (now: number) => {
      const player = ytPlayerRef.current;
      if (player) {
        try {
          const t = player.getCurrentTime();
          const dur = player.getDuration();
          if (dur && Number.isFinite(dur) && Math.abs(dur - ytDuration) > 0.5) setYtDuration(dur);
          if (now - lastSync > 24) {
            lastSync = now;
            setCurrentTime(t);
          }
          const { loopOn: on, loopA: a, loopB: b } = loopRef.current;
          if (on && a !== null && b !== null && b > a && t >= b) {
            player.seekTo(a, true);
          }
        } catch {
          // Ignore transient player errors.
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mode, ytReady, ytPlaying, ytDuration]);

  /* --------------------- Live Listen & Auto-Transcribe ------------------- */
  const buildCaptureDocument = useCallback(() => {
    const raw = liveCapturedRef.current;
    if (raw.length === 0) {
      setLiveError('No clear single notes were captured. Try a cleaner guitar clip, or decode a local file.');
      return;
    }
    const baseDoc = docRef.current;
    const { stringsMidi: curStrings, capo: curCapo, selectedTuningId: curTuning } = stringsRef.current;
    const strings = baseDoc?.stringsMidi ?? curStrings;
    const useCapo = baseDoc?.capo ?? curCapo;
    const elapsed = Math.max(1, (performance.now() - liveStartRef.current) / 1000);
    const weights = new Array<number>(12).fill(0);
    for (const n of raw) weights[mod12(n.baseMidi)] += Math.max(0.05, n.endSec - n.startSec);
    let keyRootPc = 0;
    let best = -1;
    for (let pc = 0; pc < 12; pc++) {
      if (weights[pc] > best) {
        best = weights[pc];
        keyRootPc = pc;
      }
    }
    const isMinor = weights[mod12(keyRootPc + 3)] > weights[mod12(keyRootPc + 4)];
    const preferFlats = shouldUseFlats(keyRootPc, isMinor);
    const log = liveChordLogRef.current;
    const chords: ChordSegment[] = [];
    if (log.length > 0) {
      log.forEach((entry, idx) => {
        const end = idx + 1 < log.length ? log[idx + 1].start : elapsed;
        if (end > entry.start + 0.05) {
          chords.push({ chord: entry.chord, startSec: entry.start, endSec: end, confidence: 70 });
        }
      });
    }
    if (chords.length === 0) {
      chords.push({
        chord: `${noteName(keyRootPc, preferFlats)}${isMinor ? 'm' : ''}`,
        startSec: 0,
        endSec: elapsed,
        confidence: 55,
      });
    }
    const bpm = baseDoc?.bpm ?? 100;
    const { notes, phrases } = organizeStudy(raw, {
      stringsMidi: strings,
      capo: useCapo,
      rootPc: keyRootPc,
      isMinor,
      tuningLabel: baseDoc?.tuningLabel ?? shortTuningLabel(curTuning),
      chords,
      totalDurationSec: elapsed,
      preferFlats,
      bpm,
    });
    const captureDoc: StudyDocument = {
      id: `capture-${Date.now()}`,
      title: baseDoc && baseDoc.sourceKind === 'etude' ? 'Live Capture' : `${baseDoc?.title ?? 'YouTube'} · Live Capture`,
      subtitle: 'Captured from clean microphone input (82–1350 Hz band-pass, drum/noise gate, McLeod NSDF + 8192-pt FFT)',
      sourceKind: 'capture',
      durationSec: elapsed,
      bpm,
      tuningId: baseDoc?.tuningId ?? curTuning,
      tuningLabel: baseDoc?.tuningLabel ?? shortTuningLabel(curTuning),
      stringsMidi: strings,
      capo: useCapo,
      keyRootPc,
      keyIsMinor: isMinor,
      keyName: `${noteName(keyRootPc, preferFlats)} ${isMinor ? 'minor' : 'major'}`,
      scaleId: isMinor ? 'natural-minor' : 'major',
      chords,
      notes,
      phrases,
      callouts: baseDoc?.callouts ?? [],
    };
    liveCapturedRef.current = [];
    setCapturedNotes([]);
    setActiveEtudeId(null);
    setDoc(captureDoc);
    setCurrentTime(0);
    setLiveChord(null);
  }, []);

  const stopLiveListen = useCallback((finalize: boolean) => {
    liveGenRef.current += 1;
    if (liveRafRef.current !== null) {
      cancelAnimationFrame(liveRafRef.current);
      liveRafRef.current = null;
    }
    const stream = liveStreamRef.current;
    liveStreamRef.current = null;
    if (stream) stream.getTracks().forEach((tr) => tr.stop());
    try {
      liveSourceRef.current?.disconnect();
    } catch {
      // Already disconnected.
    }
    liveSourceRef.current = null;
    liveAnalyserRef.current = null;
    const open = liveOpenRef.current;
    if (open) {
      const now = (performance.now() - liveStartRef.current) / 1000;
      liveCapturedRef.current = [
        ...liveCapturedRef.current,
        {
          id: `live-${liveCounterRef.current++}`,
          startSec: Math.max(0, open.start - 0.05),
          endSec: Math.max(open.start + 0.08, Math.max(open.lastSeen, now) - 0.02),
          midi: open.midi,
          baseMidi: open.midi,
          stringIndex: open.stringIndex,
          fret: open.fret,
          bend: 0,
        },
      ];
      liveOpenRef.current = null;
      setCapturedNotes(liveCapturedRef.current);
    }
    const wasListening = liveListeningRef.current;
    liveListeningRef.current = false;
    setLiveListening(false);
    setLiveNote(null);
    setLiveNoteName(null);
    if (finalize && wasListening) buildCaptureDocument();
  }, [buildCaptureDocument]);

  const startLiveListen = useCallback(async () => {
    if (liveListeningRef.current) return;
    setLiveError('');
    const generation = (liveGenRef.current += 1);
    let stream: MediaStream | null = null;
    try {
      const md = navigator.mediaDevices;
      if (!md?.getUserMedia) throw new Error('No microphone API available');
      try {
        stream = await md.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
      } catch {
        stream = await md.getUserMedia({ audio: true });
      }
      if (generation !== liveGenRef.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
    } catch {
      if (generation !== liveGenRef.current) return;
      setLiveError('Microphone permission was denied or unavailable. Allow microphone access to capture your guitar.');
      return;
    }

    const ctx = audioEngine.ensureContext();
    void ctx.resume?.();
    const source = ctx.createMediaStreamSource(stream);
    // Shared guitar-mic band-pass: highpass 82 Hz (Q 1.0) -> lowpass 1350 Hz (Q 0.8)
    const { analyser } = createGuitarMicAnalyser(ctx, source, 8192, 0);
    liveStreamRef.current = stream;
    liveSourceRef.current = source;
    liveAnalyserRef.current = analyser;
    liveStartRef.current = performance.now();
    liveLastTickRef.current = 0;
    liveCapturedRef.current = [];
    liveOpenRef.current = null;
    liveSmoothedRef.current = new Array<number>(12).fill(0);
    liveChordLogRef.current = [];
    liveCounterRef.current = 0;
    setCapturedNotes([]);
    setLiveListening(true);
    liveListeningRef.current = true;
    setLiveChord(null);
    setLiveError('');

    const timeData = new Float32Array(2048);
    const freqBins = new Uint8Array(analyser.frequencyBinCount);
    const calSamples: number[] = [];
    let calibratedGate: number = MIC_DSP.minGate;
    let calibrated = false;
    const noteLock = new ThreeFrameNoteLock();

    const tick = (now: number) => {
      liveRafRef.current = requestAnimationFrame(tick);
      if (now - liveLastTickRef.current < 25) return;
      liveLastTickRef.current = now;
      const currentAnalyser = liveAnalyserRef.current;
      if (!currentAnalyser) return;
      const rel = (now - liveStartRef.current) / 1000;
      currentAnalyser.getFloatTimeDomainData(timeData);
      let sumSq = 0;
      for (let i = 0; i < timeData.length; i++) sumSq += timeData[i] * timeData[i];
      const rms = Math.sqrt(sumSq / timeData.length);

      if (now - liveRmsUiRef.current > 60) {
        liveRmsUiRef.current = now;
        setLiveRms(rms);
      }

      // Auto-calibrate ambient noise floor over the first 400 ms
      if (!calibrated) {
        calSamples.push(rms);
        if (rel >= MIC_DSP.calibrationMs / 1000) {
          calibratedGate = computeCalibratedGate(median(calSamples));
          liveGateRef.current = calibratedGate;
          setLiveGate(calibratedGate);
          calibrated = true;
        }
        setCurrentTime(rel);
        return;
      }

      currentAnalyser.getByteFrequencyData(freqBins);
      const binHz = ctx.sampleRate / 8192;
      const bandStart = Math.max(1, Math.floor(80 / binHz));
      const bandEnd = Math.min(freqBins.length, Math.ceil(1600 / binHz));
      const spectralFlatness = computeSpectralFlatness(freqBins, bandStart, bandEnd);
      const pitch = detectPitchNsdf(timeData, ctx.sampleRate, calibratedGate);

      const preferFlats = shouldUseFlats(rootPc, scale.isMinorFeel);
      if (rms >= liveGateRef.current && spectralFlatness <= MIC_DSP.maxSpectralFlatness) {
        const chroma = analyzeChromagram(freqBins, ctx.sampleRate, 8192, liveSmoothedRef.current, preferFlats);
        liveSmoothedRef.current = chroma.nextChroma;
        if (chroma.match && chroma.match.confidence >= 52) {
          const chord = chroma.match.chord;
          const log = liveChordLogRef.current;
          if (log.length === 0 || log[log.length - 1].chord !== chord) {
            log.push({ chord, start: rel });
            setLiveChord(chord);
          }
        }
      }

      const { stringsMidi: curStrings, capo: curCapo } = stringsRef.current;
      const liveStrings = docRef.current?.stringsMidi ?? curStrings;
      const liveCapo = docRef.current?.capo ?? curCapo;
      let changed = false;

      const passesTonalGate =
        pitch !== null &&
        isTonalGuitarFrame({
          rms,
          minRms: calibratedGate,
          clarity: pitch.clarity,
          spectralFlatness,
        });

      const midiFloat = passesTonalGate && pitch ? 69 + 12 * Math.log2(pitch.freq / 440) : null;
      const cents = midiFloat !== null ? Math.round((midiFloat - Math.round(midiFloat)) * 100) : 999;
      const lockedMidi = passesTonalGate ? noteLock.push(midiFloat, cents, now) : noteLock.push(null, 999, now);
      const minDurSec = MIC_DSP.minNoteDurationMs / 1000;

      if (lockedMidi !== null) {
        const open = liveOpenRef.current;
        if (!open) {
          const pos = optimizeFretPath([lockedMidi], liveStrings, liveCapo, 24)[0] ?? { stringIndex: 0, fret: 0 };
          liveOpenRef.current = { midi: lockedMidi, start: rel, lastSeen: rel, ...pos };
        } else if (lockedMidi !== open.midi) {
          const prev = open;
          // Minimum note duration: short blips are never logged.
          if (rel - prev.start >= minDurSec) {
            const committed: StudyNote = {
              id: `live-${liveCounterRef.current++}`,
              startSec: prev.start,
              endSec: Math.max(prev.start + minDurSec, rel),
              midi: prev.midi,
              baseMidi: prev.midi,
              stringIndex: prev.stringIndex,
              fret: prev.fret,
              bend: 0,
            };
            liveCapturedRef.current = [...liveCapturedRef.current, committed];
            changed = true;
          }
          const pos = optimizeFretPath([lockedMidi], liveStrings, liveCapo, 24)[0] ?? { stringIndex: 0, fret: 0 };
          liveOpenRef.current = { midi: lockedMidi, start: rel, lastSeen: rel, ...pos };
        } else {
          open.lastSeen = rel;
        }
      } else if (liveOpenRef.current && rel - liveOpenRef.current.lastSeen > 0.35) {
        const prev = liveOpenRef.current;
        if (prev.lastSeen - prev.start >= minDurSec) {
          const committed: StudyNote = {
            id: `live-${liveCounterRef.current++}`,
            startSec: prev.start,
            endSec: prev.lastSeen + 0.04,
            midi: prev.midi,
            baseMidi: prev.midi,
            stringIndex: prev.stringIndex,
            fret: prev.fret,
            bend: 0,
          };
          liveCapturedRef.current = [...liveCapturedRef.current, committed];
          changed = true;
        }
        liveOpenRef.current = null;
      }

      if (changed) setCapturedNotes(liveCapturedRef.current);
      const openNow = liveOpenRef.current;
      if (openNow) {
        const octave = Math.floor(openNow.midi / 12) - 1;
        setLiveNote({
          id: 'live-open',
          startSec: openNow.start,
          endSec: rel,
          midi: openNow.midi,
          baseMidi: openNow.midi,
          stringIndex: openNow.stringIndex,
          fret: openNow.fret,
          bend: 0,
        });
        setLiveNoteName(`${noteName(mod12(openNow.midi), false)}${octave}`);
      } else if (liveNoteName !== null) {
        setLiveNote(null);
        setLiveNoteName(null);
      }
      setCurrentTime(rel);
    };
    liveRafRef.current = requestAnimationFrame(tick);
  }, [rootPc, scale.isMinorFeel, liveNoteName]);

  /* ------------------------------ Callouts ------------------------------- */
  const ensureDocWithCallout = (callout: StudyCallout) => {
    setDoc((prev) => {
      if (prev) {
        return { ...prev, callouts: [...prev.callouts, callout] };
      }
      return {
        id: `study-${Date.now()}`,
        title: localFileName.replace(/\.[^.]+$/, '') || 'Video Study',
        sourceKind: mode === 'youtube' ? 'youtube' : 'decoded',
        durationSec: Math.max(5, transportDuration || 10),
        bpm: 100,
        tuningId: selectedTuningId,
        tuningLabel: shortTuningLabel(selectedTuningId),
        stringsMidi: [...stringsMidi],
        capo,
        keyRootPc: rootPc,
        keyIsMinor: scale.isMinorFeel,
        keyName: `${noteName(rootPc)} ${scale.isMinorFeel ? 'minor' : 'major'}`,
        chords: [],
        notes: [],
        phrases: [],
        callouts: [callout],
      };
    });
    setSelectedCalloutId(callout.id);
  };

  const addCalloutAt = (xPct: number, yPct: number) => {
    const start = Math.max(0, currentTimeRef.current);
    const dur = transportDuration || doc?.durationSec || 10;
    const callout: StudyCallout = {
      id: `callout-${Date.now()}`,
      startSec: start,
      endSec: Math.min(Math.max(start + 3, dur), start + 4.5),
      xPct: Math.round(Math.max(2, Math.min(94, xPct))),
      yPct: Math.round(Math.max(6, Math.min(92, yPct))),
      text: 'Coaching note',
    };
    ensureDocWithCallout(callout);
  };

  const updateCallout = (id: string, patch: Partial<StudyCallout>) => {
    setDoc((prev) => prev ? {
      ...prev,
      callouts: prev.callouts.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    } : prev);
  };

  const deleteCallout = (id: string) => {
    setDoc((prev) => prev ? { ...prev, callouts: prev.callouts.filter((c) => c.id !== id) } : prev);
    setSelectedCalloutId((cur) => (cur === id ? null : cur));
  };

  /* --------------------------- Note / doc editing ------------------------ */
  const handleEditNote = (noteId: string, patch: Partial<StudyNote>) => {
    setDoc((prev) => prev ? {
      ...prev,
      notes: prev.notes.map((n) => (n.id === noteId ? { ...n, ...patch } : n)),
    } : prev);
  };

  const handleEditCoaching = (phraseIndex: number, text: string) => {
    setDoc((prev) => prev ? {
      ...prev,
      phrases: prev.phrases.map((p) => (p.index === phraseIndex ? { ...p, coaching: text } : p)),
    } : prev);
  };

  /* ------------------------------ Pack I/O ------------------------------- */
  const exportPack = () => {
    if (!doc) return;
    const blob = new Blob([serializeStudyPack(doc)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(doc.title || 'study').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.fretstudy.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importPack = async (file: File) => {
    setImportError('');
    try {
      const parsed = parseStudyPack(await file.text());
      if (!parsed) {
        setImportError('This is not a valid .fretstudy.json study pack.');
        return;
      }
      stopEtude(true);
      const media = mediaRef.current;
      if (media) media.pause();
      ytPlayerRef.current?.pauseVideo();
      setDoc(parsed);
      setActiveEtudeId(null);
      setCurrentTime(0);
      setMode('local');
      setSelectedCalloutId(null);
      if (parsed.videoUrl) {
        setYtInput(parsed.videoUrl);
        const vid = parseYouTubeVideoId(parsed.videoUrl);
        if (vid && !offline) {
          setMode('youtube');
          setYtVideoId(vid);
        }
      }
    } catch {
      setImportError('Could not read that study pack file.');
    }
  };

  /* ------------------------------ Send onward ---------------------------- */
  const sendTabToStudio = () => {
    if (!doc || doc.notes.length === 0) return;
    onSendTabToStudio(doc.notes, doc.stringsMidi, doc.title);
  };

  const sendChordsToJam = () => {
    if (!doc || doc.chords.length === 0) return;
    const chords = doc.chords.map((c) => c.chord);
    onSendChordsToJam(chords, doc.bpm, doc.keyRootPc, doc.keyIsMinor);
  };

  const sendToSongMaker = () => {
    if (!doc || !onSendToSong || doc.chords.length === 0) return;
    const typeCycle: SongSectionType[] = ['Verse', 'Chorus', 'Verse', 'Bridge', 'Chorus'];
    const sections: SongProject['sections'] = [];
    const chunk = 8;
    for (let i = 0; i < doc.chords.length; i += chunk) {
      const type = typeCycle[Math.floor(i / chunk) % typeCycle.length];
      sections.push({
        id: `cinema-${i}`,
        type,
        label: `${type} ${Math.floor(i / chunk) + 1}`,
        chords: doc.chords.slice(i, i + chunk).map((c) => c.chord),
        beatsPerChord: 4,
        repeats: 1,
        energy: 'medium',
        strumPatternId: STRUM_PATTERNS[0].id,
        lyrics: '',
      });
    }
    onSendToSong({
      id: `cinema-song-${Date.now()}`,
      title: doc.title,
      keyRootPc: doc.keyRootPc,
      isMinorKey: doc.keyIsMinor,
      bpm: doc.bpm || 100,
      grooveId: 'rock-ballad',
      sections,
    });
  };

  /* ------------------------------- Cleanup ------------------------------- */
  useEffect(() => {
    return () => {
      liveGenRef.current += 1;
      decodeAbortRef.current?.abort();
      stopEtude(false);
      const stream = liveStreamRef.current;
      if (stream) stream.getTracks().forEach((tr) => tr.stop());
      if (liveRafRef.current !== null) cancelAnimationFrame(liveRafRef.current);
      if (localUrlRef.current) URL.revokeObjectURL(localUrlRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const overlayGetTime = useCallback(() => currentTimeRef.current, []);
  const overlayGetVideoEl = useCallback(() => mediaRef.current, []);
  const handleCoachLoop = useCallback(
    (startSec: number, endSec: number) => {
      setLoopA(Math.max(0, startSec));
      setLoopB(Math.max(startSec + 0.2, endSec));
      setLoopOn(true);
      setSpeed(1);
      seekTo(startSec);
    },
    [seekTo],
  );

    /* -------------------------------- Render ------------------------------- */
  const hasLoadedVideoOrYoutube =
    (mode === 'youtube' && (!!ytVideoId || !!ytError)) ||
    (mode !== 'youtube' && !isEtudeDoc && !!localUrl);
  const callouts = doc?.callouts ?? [];
  const activeCallout = selectedCalloutId ? callouts.find((c) => c.id === selectedCalloutId) ?? null : null;
  const selectedCalloutEditorOpen = annotateMode && activeCallout !== null;

  const hudNotes = useMemo(() => {
    if (sortedNotes.length === 0) return [];
    return sortedNotes
      .filter((n) => n.startSec >= currentTime - 1.6 && n.startSec <= currentTime + 2.8)
      .slice(0, 9);
  }, [sortedNotes, currentTime]);

  const hudNextChord = nextChordLabel;
  const hudChord = liveChord ?? activePhrase?.chord ?? activeNote?.chord ?? doc?.chords[0]?.chord ?? '—';
  const hudChordBeat = doc ? currentTime / (60 / Math.max(1, doc.bpm)) : 0;

  const liveButton = (
    <button
      type="button"
      onClick={() => (liveListening ? stopLiveListen(true) : void startLiveListen())}
      className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer transition ${
        liveListening
          ? 'border border-rose-400/60 bg-rose-500/20 text-rose-200'
          : 'border border-white/[0.07] bg-[#171a23] text-[#f4f4f6] hover:bg-[#1e222e]'
      }`}
      title="Clean Mic is strictly for a solo guitar played into the microphone (82–1350 Hz band-pass + 400 ms room calibration + 4-frame note lock)"
    >
      {liveListening ? <Pause className="h-3.5 w-3.5 text-rose-300" /> : <Radio className="h-3.5 w-3.5 text-[#10b981]" />}
      {liveListening ? 'Stop Mic' : 'Clean Mic'}
    </button>
  );

  const MAIN_TABS: { id: 'player' | 'video' | 'import' | 'coach'; label: string }[] = [
    { id: 'player', label: 'Study Player' },
    { id: 'video', label: 'YouTube / Video' },
    { id: 'import', label: 'Import TAB / .gp5' },
    { id: 'coach', label: 'Coach & Audit' },
  ];

  return (
    <section className="space-y-3">
      {/* ===================== ZONE 1: Slim Header (<= 52px) ===================== */}
      <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] px-3 sm:px-4 h-12 max-h-[52px] flex items-center justify-between gap-3 overflow-x-auto">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h2 className="font-editorial italic text-lg sm:text-xl text-[#f4f4f6] leading-none whitespace-nowrap truncate max-w-[42vw] sm:max-w-none">
            {doc?.title ?? 'Solo Cinema'}
          </h2>
          {doc && (
            <span className="font-mono text-[11px] text-[#9ca3af] tabular-nums whitespace-nowrap">
              {doc.keyName} · {doc.bpm} BPM
            </span>
          )}
        </div>

        <div className="flex items-center rounded-lg border border-white/[0.07] bg-[#08090c] p-0.5 text-[11px] sm:text-xs shrink-0">
          {MAIN_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setMainTab(t.id);
                if (t.id === 'coach') setCoachVisited(true);
              }}
              className={`rounded-md px-2 sm:px-2.5 py-1 font-medium whitespace-nowrap cursor-pointer transition ${
                mainTab === t.id
                  ? t.id === 'coach'
                    ? 'bg-[#f5b942] text-[#08090c] font-semibold'
                    : 'bg-[#171a23] text-[#f4f4f6] font-semibold'
                  : 'text-[#9ca3af] hover:text-[#f4f4f6]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {mainTab !== 'coach' && (
        <div className="space-y-3">
          {/* Demo / source strip on the Study Player tab */}
          {mainTab === 'player' && (
            <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="rounded-md border border-[#f5b942]/35 bg-[#f5b942]/10 px-2 py-0.5 font-mono font-semibold uppercase tracking-wider text-[#f5b942]">
                  Study Player
                </span>
                <span className="text-[#9ca3af]">
                  Demo study: <strong className="text-[#f4f4f6]">Comfortably Numb</strong> · B minor · 127 BPM
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {activeEtudeId !== 'etude-comfortably-numb' && (
                  <button
                    type="button"
                    onClick={() => loadEtude('etude-comfortably-numb')}
                    className="rounded-lg border border-white/[0.07] bg-[#171a23] px-2.5 py-1 text-[11px] font-medium text-[#f4f4f6] hover:bg-[#1e222e] cursor-pointer"
                  >
                    Load demo study
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setMainTab('video')}
                  className="rounded-lg border border-white/[0.07] bg-[#171a23] px-2.5 py-1 text-[11px] font-medium text-[#9ca3af] hover:text-[#f4f4f6] cursor-pointer"
                >
                  YouTube / Video
                </button>
                <button
                  type="button"
                  onClick={() => setMainTab('import')}
                  className="rounded-lg border border-white/[0.07] bg-[#171a23] px-2.5 py-1 text-[11px] font-medium text-[#9ca3af] hover:text-[#f4f4f6] cursor-pointer"
                >
                  Import TAB / .gp5
                </button>
              </div>
            </div>
          )}

          {/* ===================== ZONE 2A: Hero Focus Fretboard ===================== */}
          {showFocus && (doc || liveListening) && (
            <FocusFretboard
              stringsMidi={focusStrings}
              rootPc={focusRootPc}
              scaleIntervals={focusScaleIntervals}
              preferFlats={doc ? shouldUseFlats(doc.keyRootPc, doc.keyIsMinor) : undefined}
              notes={sortedNotes}
              activeNote={activeNote}
              boxMin={boxRange.min}
              boxMax={boxRange.max}
              boxNumber={activePhrase?.box}
              boxLabel={activePhrase?.boxLabel}
              phraseLabel={activePhrase?.label}
              phraseContour={activePhrase?.contour}
              contourPoints={activePhrase?.contourPoints}
              chordLabel={
                liveListening
                  ? liveChord ?? activeNote?.chord ?? doc?.chords[0]?.chord
                  : activePhrase?.chord ?? activeNote?.chord ?? doc?.chords[0]?.chord
              }
              showFingers={showFingers}
              isPlaying={isPlaying || liveListening}
            />
          )}

          {/* ===================== TAB: YouTube / Video ===================== */}
          {mainTab === 'video' && (
            <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={ytInput}
                  onChange={(e) => setYtInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') loadYouTube();
                  }}
                  placeholder="Paste any YouTube URL (watch?v=…, youtu.be/…, shorts/…)"
                  aria-label="YouTube URL"
                  className="flex-1 min-w-[200px] rounded-lg border border-white/[0.07] bg-[#08090c] px-3 py-1.5 text-xs text-[#f4f4f6] placeholder:text-[#64748b] focus:border-[#f5b942]/50 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={loadYouTube}
                  className="flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#171a23] px-3 py-1.5 text-xs font-semibold text-[#f4f4f6] hover:bg-[#1e222e] cursor-pointer"
                >
                  <Link2 className="h-3.5 w-3.5 text-[#f5b942]" /> Embed Video
                </button>
                {desktopYtDlp && (
                  <button
                    type="button"
                    disabled={ytFetchingDesktop || decoding}
                    onClick={() => void fetchAndDecodeDesktopYoutube()}
                    className="flex items-center gap-1.5 rounded-lg border border-[#10b981]/45 bg-[#10b981]/15 px-3 py-1.5 text-xs font-semibold text-[#10b981] hover:bg-[#10b981]/25 disabled:opacity-40 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {ytFetchingDesktop ? 'Fetching Audio…' : 'Fetch Track Decode (Desktop)'}
                  </button>
                )}
              </div>

              <div
                className={`rounded-lg border border-dashed px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 transition ${
                  dragOver ? 'border-[#f5b942] bg-[#f5b942]/5' : 'border-white/[0.12] bg-[#0c0e13]'
                }`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void loadLocalFile(file);
                }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {localKind === 'video' ? (
                    <Film className="h-4 w-4 text-[#f5b942] shrink-0" />
                  ) : (
                    <FileAudio className="h-4 w-4 text-[#10b981] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#f4f4f6] truncate">
                      {localFileName || 'Drop a local video or audio file (.mp4, .webm, .mp3, .wav, .m4a)'}
                    </div>
                    <div className="text-[11px] text-[#64748b] tabular-nums">
                      {localFileName
                        ? `${localKind === 'video' ? 'Video' : 'Audio'} · ${formatClock(localDuration)}${localDecoded ? ' · decoded' : ''}`
                        : 'Runs on-device. Decode isolated guitar, or extract chords & key from a full mix.'}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center rounded-lg border border-white/[0.07] bg-[#08090c] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setDecodeMode('isolated-guitar')}
                      className={`rounded-md px-2 py-1 font-medium cursor-pointer ${
                        decodeMode === 'isolated-guitar'
                          ? 'bg-[#171a23] text-[#f5b942] font-semibold'
                          : 'text-[#9ca3af] hover:text-[#f4f4f6]'
                      }`}
                    >
                      Isolated Guitar
                    </button>
                    <button
                      type="button"
                      onClick={() => setDecodeMode('full-band-mix')}
                      className={`rounded-md px-2 py-1 font-medium cursor-pointer ${
                        decodeMode === 'full-band-mix'
                          ? 'bg-[#171a23] text-[#10b981] font-semibold'
                          : 'text-[#9ca3af] hover:text-[#f4f4f6]'
                      }`}
                    >
                      Full Band (Chords &amp; Key)
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => localInputRef.current?.click()}
                    className="flex items-center gap-1.5 rounded-lg bg-[#f5b942] px-3 py-1.5 text-xs font-semibold text-[#08090c] hover:bg-amber-300 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" /> Choose File
                  </button>
                  <button
                    type="button"
                    onClick={() => void runDecode()}
                    disabled={!localDecoded || decoding}
                    className="flex items-center gap-1.5 rounded-lg border border-[#10b981]/45 bg-[#10b981]/15 px-3 py-1.5 text-xs font-semibold text-[#10b981] hover:bg-[#10b981]/25 disabled:opacity-40 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {decodeMode === 'full-band-mix' ? 'Extract Chords & Key' : 'Decode Solo to TAB'}
                  </button>
                </div>
              </div>

              {decoding && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between font-mono text-xs text-[#f5b942] tabular-nums">
                    <span>Analyzing pitch contour, bends &amp; harmony…</span>
                    <span>{Math.round(decodeProgress * 100)}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#08090c]">
                    <div
                      className="h-full rounded-full bg-[#f5b942] transition-[width]"
                      style={{ width: `${Math.max(2, decodeProgress * 100)}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={cancelDecode}
                    className="rounded-md border border-white/[0.07] px-2 py-1 text-[11px] text-[#9ca3af] hover:text-[#f4f4f6] cursor-pointer"
                  >
                    Cancel decode
                  </button>
                </div>
              )}
              {decodeError && (
                <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {decodeError}
                </div>
              )}
              {offline && (
                <div className="rounded-lg border border-[#f5b942]/30 bg-[#f5b942]/10 px-3 py-2 text-xs text-[#f5b942]">
                  You are offline. YouTube needs internet — use a local file or the Study Player demo.
                </div>
              )}
              {ytError && (
                <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {ytError}
                </div>
              )}
              <p className="text-[11px] text-[#9ca3af] leading-relaxed">
                <strong className="text-[#f4f4f6]">Full-band &amp; YouTube tracks:</strong> decode extracts Key, BPM
                &amp; chords. For exact solo notes,{' '}
                <button
                  type="button"
                  onClick={() => setMainTab('import')}
                  className="underline text-[#f5b942] hover:text-amber-300 cursor-pointer"
                >
                  paste ASCII TAB or drop a .gp3/.gp4/.gp5
                </button>{' '}
                and align it to the video with Sync Offset &amp; BPM. Clean Mic &amp; Coach Audit are strictly for a
                solo guitar on the microphone.
              </p>
            </div>
          )}

          {/* ===================== TAB: Import TAB / .gp5 ===================== */}
          {mainTab === 'import' && (
            <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#f4f4f6]">
                    Import TAB or Guitar Pro (.gp3 / .gp4 / .gp5)
                  </h3>
                  <p className="text-[11px] text-[#64748b]">
                    Exact notes, bends &amp; boxes synced to any loaded YouTube or local video with Sync Offset &amp; BPM.
                  </p>
                </div>
                <input
                  ref={gpInputRef}
                  type="file"
                  accept=".gp3,.gp4,.gp5"
                  className="hidden"
                  aria-label="Choose Guitar Pro file"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleLoadGpFile(file);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => gpInputRef.current?.click()}
                  className="flex items-center gap-1.5 rounded-lg bg-[#f5b942] px-3 py-1.5 text-xs font-semibold text-[#08090c] hover:bg-amber-300 cursor-pointer"
                >
                  <FileUp className="h-3.5 w-3.5" /> Load .gp3 / .gp4 / .gp5
                </button>
              </div>

              {gpParsed && (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#10b981]/35 bg-[#10b981]/10 px-3 py-2 text-xs">
                  <span className="font-semibold text-[#10b981]">
                    {gpParsed.title} ({gpParsed.version} · {gpParsed.tempo} BPM)
                  </span>
                  <label className="flex items-center gap-1.5 text-[#f4f4f6]">
                    Track:
                    <select
                      value={gpTrackIdx}
                      onChange={(e) => {
                        const idx = Number(e.target.value);
                        setGpTrackIdx(idx);
                        stopEtude(true);
                        setDoc(gpParsed.buildDocument(idx));
                        setActiveEtudeId(null);
                        setCurrentTime(0);
                      }}
                      className="rounded-md border border-white/[0.07] bg-[#08090c] px-2 py-1 text-xs text-[#f4f4f6] cursor-pointer"
                    >
                      {gpParsed.tracks.map((tr) => (
                        <option key={tr.index} value={tr.index}>
                          {tr.index + 1}. {tr.name} {tr.isPercussion ? '(Drums)' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              <textarea
                value={asciiTabInput}
                onChange={(e) => setAsciiTabInput(e.target.value)}
                rows={6}
                placeholder={`Paste any 6-string ASCII TAB here:\nBm              A               G               Em\ne|--------------19--21b22~--19--|\nB|------19--22------------------|\nG|--9b11~-----------------------|\nD|------------------------------|\nA|------------------------------|\nE|------------------------------|`}
                aria-label="Paste ASCII guitar TAB"
                className="w-full rounded-lg border border-white/[0.07] bg-[#08090c] p-3 font-mono text-xs text-[#f4f4f6] placeholder:text-[#64748b] focus:border-[#f5b942]/50 focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={importTitle}
                    onChange={(e) => setImportTitle(e.target.value)}
                    placeholder="Song Title (optional)"
                    className="w-40 rounded-lg border border-white/[0.07] bg-[#08090c] px-2.5 py-1.5 text-xs text-[#f4f4f6] placeholder:text-[#64748b] focus:outline-none"
                  />
                  <label className="flex items-center gap-1.5 text-xs text-[#9ca3af]">
                    BPM
                    <input
                      type="number"
                      min={40}
                      max={240}
                      value={importBpm}
                      onChange={(e) => setImportBpm(Math.max(40, Math.min(240, Number(e.target.value) || 120)))}
                      className="w-16 rounded-lg border border-white/[0.07] bg-[#08090c] px-2 py-1.5 font-mono text-xs text-[#f4f4f6] tabular-nums focus:outline-none"
                    />
                  </label>
                  <div className="flex items-center gap-1 rounded-lg border border-white/[0.07] bg-[#08090c] px-2 py-1 text-xs">
                    <span className="text-[#9ca3af]">Sync Offset</span>
                    <button
                      type="button"
                      onClick={() => setTabSyncOffsetSec((v) => Math.round((v - 0.25) * 100) / 100)}
                      className="rounded px-1.5 py-0.5 font-mono text-[#9ca3af] hover:text-[#f4f4f6] cursor-pointer"
                    >
                      −0.25s
                    </button>
                    <span className="font-mono font-semibold text-[#f5b942] tabular-nums w-14 text-center">
                      {tabSyncOffsetSec >= 0 ? `+${tabSyncOffsetSec.toFixed(2)}s` : `${tabSyncOffsetSec.toFixed(2)}s`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setTabSyncOffsetSec((v) => Math.round((v + 0.25) * 100) / 100)}
                      className="rounded px-1.5 py-0.5 font-mono text-[#9ca3af] hover:text-[#f4f4f6] cursor-pointer"
                    >
                      +0.25s
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleImportAsciiTab}
                  disabled={!asciiTabInput.trim()}
                  className="rounded-lg bg-[#10b981] px-4 py-1.5 text-xs font-semibold text-[#08090c] hover:bg-emerald-400 disabled:opacity-40 cursor-pointer"
                >
                  Parse ASCII TAB to Solo Cinema
                </button>
              </div>
              {importError && (
                <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {importError}
                </div>
              )}
            </div>
          )}

          {/* Hidden shared local file input */}
          <input
            ref={localInputRef}
            type="file"
            accept={ACCEPT_LOCAL}
            className="hidden"
            aria-label="Choose local video or audio file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void loadLocalFile(file);
              e.target.value = '';
            }}
          />

          {/* Collapsible Tools Row (view toggles, annotations, study pack) */}
          {showToolsRow && (
            <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] px-3.5 py-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowRibbon((v) => !v)}
                className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer ${
                  showRibbon ? 'border-[#f5b942]/45 bg-[#f5b942]/10 text-[#f5b942]' : 'border-white/[0.07] text-[#9ca3af]'
                }`}
              >
                <Captions className="h-3.5 w-3.5" /> TAB Ribbon
              </button>
              <button
                type="button"
                onClick={() => setShowFocus((v) => !v)}
                className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer ${
                  showFocus ? 'border-[#10b981]/45 bg-[#10b981]/10 text-[#10b981]' : 'border-white/[0.07] text-[#9ca3af]'
                }`}
              >
                <CircleDot className="h-3.5 w-3.5" /> Focus Box
              </button>
              <button
                type="button"
                onClick={() => setShowFingers((v) => !v)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer ${
                  showFingers ? 'border-[#f5b942]/45 bg-[#f5b942]/10 text-[#f5b942]' : 'border-white/[0.07] text-[#9ca3af]'
                }`}
              >
                Fingerings
              </button>
              <button
                type="button"
                onClick={() => setShowHud((v) => !v)}
                className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer ${
                  showHud ? 'border-[#f5b942]/45 bg-[#f5b942]/10 text-[#f5b942]' : 'border-white/[0.07] text-[#9ca3af]'
                }`}
              >
                {showHud ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />} Corner HUD
              </button>
              <button
                type="button"
                onClick={() => {
                  setAnnotateMode((v) => {
                    if (v) setSelectedCalloutId(null);
                    return !v;
                  });
                }}
                className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer ${
                  annotateMode ? 'border-rose-400/50 bg-rose-500/10 text-rose-300' : 'border-white/[0.07] text-[#9ca3af]'
                }`}
              >
                <MapPin className="h-3.5 w-3.5" /> Annotate Video
              </button>
              <span className="h-4 w-px bg-white/[0.07] mx-1 hidden sm:block" />
              <button
                type="button"
                onClick={exportPack}
                disabled={!doc}
                className="flex items-center gap-1 rounded-lg border border-white/[0.07] bg-[#171a23] px-2.5 py-1 text-[11px] text-[#f4f4f6] hover:bg-[#1e222e] disabled:opacity-40 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" /> Export .fretstudy.json
              </button>
              <input
                ref={studyInputRef}
                type="file"
                accept=".json,.fretstudy.json,application/json"
                className="hidden"
                aria-label="Import study pack"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void importPack(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => studyInputRef.current?.click()}
                className="flex items-center gap-1 rounded-lg border border-white/[0.07] bg-[#171a23] px-2.5 py-1 text-[11px] text-[#f4f4f6] hover:bg-[#1e222e] cursor-pointer"
              >
                <FileUp className="h-3.5 w-3.5" /> Import Pack
              </button>
              {importError && <span className="text-[11px] text-rose-300">{importError}</span>}
            </div>
          )}

          {/* ===================== ZONE 2B: 65 / 35 Hero Split ===================== */}
          {(doc || liveListening || hasLoadedVideoOrYoutube) && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-start">
              {/* Left (65% -> 8 cols): Video stage, TAB ribbon, one transport */}
              <div className="xl:col-span-8 space-y-3 min-w-0">
                {/* Video stage */}
                <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] overflow-hidden">
                  <div className="relative w-full bg-black overflow-hidden" style={{ aspectRatio: '16 / 9', maxHeight: 400 }}>
                    {mode === 'youtube' && ytVideoId && !offline && (
                      <div className="absolute inset-0 [&>iframe]:h-full [&>iframe]:w-full [&>iframe]:border-0">
                        <div ref={ytMountRef} className="absolute inset-0" />
                        {!ytReady && (
                          <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-xs text-[#9ca3af] pointer-events-none">
                            Loading YouTube player…
                          </div>
                        )}
                      </div>
                    )}

                    {mode === 'youtube' && !ytVideoId && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0c0e13] px-6 text-center">
                        <Link2 className="h-7 w-7 text-[#f5b942]" />
                        <div className="font-editorial text-lg text-[#f4f4f6]">Open the YouTube / Video tab</div>
                        <div className="text-xs text-[#9ca3af]">Paste a YouTube link or drop a local video.

</div>
                        <button
                          type="button"
                          onClick={() => setMainTab('video')}
                          className="mt-1 rounded-lg bg-[#f5b942] px-3 py-1.5 text-xs font-semibold text-[#08090c] hover:bg-amber-300 cursor-pointer"
                        >
                          Choose source
                        </button>
                      </div>
                    )}

                    {localUrl && (
                      <video
                        ref={mediaRef}
                        src={localUrl}
                        playsInline
                        className={`absolute inset-0 h-full w-full bg-black object-contain ${
                          mode !== 'youtube' && !isEtudeDoc && localKind === 'video' ? 'block' : 'hidden'
                        }`}
                        onLoadedMetadata={(e) => {
                          const el = e.currentTarget;
                          el.playbackRate = speedRef.current;
                          const legacy = el as HTMLVideoElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean };
                          legacy.preservesPitch = true;
                          legacy.webkitPreservesPitch = true;
                          if (Number.isFinite(el.duration)) setLocalDuration(el.duration);
                          try {
                            el.currentTime = Math.max(0, Math.min(currentTimeRef.current, el.duration || 0));
                          } catch {
                            // Ignore seek errors while loading.
                          }
                        }}
                        onPlay={() => setMediaPlaying(true)}
                        onPause={() => setMediaPlaying(false)}
                        onEnded={(e) => {
                          const { loopOn: on, loopA: a, loopB: b } = loopRef.current;
                          if (on && a !== null && b !== null && b > a) {
                            try {
                              e.currentTarget.currentTime = a;
                              void e.currentTarget.play();
                            } catch {
                              setMediaPlaying(false);
                            }
                          } else {
                            setMediaPlaying(false);
                          }
                        }}
                      />
                    )}

                    {mode !== 'youtube' && !isEtudeDoc && localKind === 'audio' && localUrl && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0c0e13] px-6">
                        <FileAudio className="h-8 w-8 text-[#10b981] mb-2" />
                        <div className="font-editorial text-lg text-[#f4f4f6] text-center truncate max-w-full">{localFileName}</div>
                        <div className="mt-1 font-mono text-xs text-[#64748b] tabular-nums">{formatClock(localDuration)}</div>
                      </div>
                    )}

                    {/* Demo / study stage when no video or audio is loaded */}
                    {!hasLoadedVideoOrYoutube && (doc || liveListening) && (
                      <div className="absolute inset-0 flex flex-col justify-between bg-gradient-to-br from-[#0c0e13] via-[#08090c] to-[#0e1016] px-4 sm:px-6 py-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-md border border-[#f5b942]/35 bg-[#f5b942]/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#f5b942]">
                            {liveListening ? 'Live mic capture' : activeEtudeId ? 'Study Player · Demo' : doc?.sourceKind === 'capture' ? 'Live capture' : 'Study Player'}
                          </span>
                          {doc && (
                            <span className="font-mono text-[11px] text-[#9ca3af] tabular-nums">
                              Bar {Math.min(doc.chords.length || 8, Math.floor(Math.max(0, hudChordBeat) / 4) + 1)} · {formatClock(currentTime)}
                            </span>
                          )}
                        </div>
                        <div className="text-center">
                          <div className="font-editorial italic text-2xl sm:text-3xl text-[#f4f4f6] truncate">
                            {doc?.title ?? (liveListening ? 'Listening…' : 'Solo Cinema')}
                          </div>
                          <div className="mt-1 text-[11px] sm:text-xs text-[#9ca3af] truncate">{doc?.subtitle}</div>
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                          {(doc?.chords ?? []).map((c, idx) => {
                            const active = hudChord === c.chord && currentTime >= c.startSec - 0.05 && currentTime < c.endSec;
                            return (
                              <button
                                key={`${c.chord}-${idx}-${c.startSec}`}
                                type="button"
                                onClick={() => seekTo(c.startSec + tabSyncOffsetSec)}
                                className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold cursor-pointer transition ${
                                  active
                                    ? 'border-[#f5b942] bg-[#f5b942] text-[#08090c]'
                                    : 'border-white/[0.07] bg-[#101218] text-[#9ca3af] hover:text-[#f4f4f6]'
                                }`}
                              >
                                {c.chord}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Callout pins */}
                    {callouts.length > 0 && (
                      <div className="pointer-events-none absolute inset-0 z-30">
                        {callouts.map((c) => {
                          const inTime = currentTime >= c.startSec && currentTime <= c.endSec;
                          if (!inTime && !annotateMode) return null;
                          const selected = selectedCalloutId === c.id;
                          return (
                            <div
                              key={c.id}
                              className={`absolute ${annotateMode ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'}`}
                              style={{ left: `${c.xPct}%`, top: `${c.yPct}%`, opacity: inTime ? 1 : 0.45 }}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (annotateMode) setSelectedCalloutId(c.id);
                              }}
                            >
                              <span className={`block h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#f5b942] ${selected ? 'ring-2 ring-rose-400' : ''}`} />
                              <div
                                className={`mt-1 rounded-md border px-2 py-1 text-[11px] max-w-[200px] shadow-xl ${
                                  selected
                                    ? 'border-rose-400 bg-[#1a0c10]/95 text-rose-100'
                                    : 'border-[#f5b942]/45 bg-[#08090c]/95 text-[#f4f4f6]'
                                }`}
                              >
                                {c.text || 'Coaching note'}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {annotateMode && (
                      <div
                        className="absolute inset-0 z-20 cursor-crosshair bg-[#f5b942]/5"
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const xPct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
                          const yPct = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
                          addCalloutAt(xPct, yPct);
                        }}
                      />
                    )}

                    {showHud && (
                      <div className="pointer-events-none absolute bottom-2 right-2 z-40 max-w-[65%] rounded-lg border border-white/[0.12] bg-[#08090c]/80 px-2.5 py-1.5 backdrop-blur-md">
                        <div className="flex items-center gap-2 font-mono text-[10px] tabular-nums">
                          <span className="font-bold text-[#f5b942]">{hudChord}</span>
                          {hudNextChord && hudNextChord !== hudChord && (
                            <span className="text-[#9ca3af]">→ {hudNextChord}</span>
                          )}
                          <span className="text-[#64748b]">{formatClock(currentTime)}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-1 overflow-hidden">
                          {hudNotes.map((n, idx) => (
                            <span
                              key={n.id}
                              className={`rounded px-1 py-0.5 font-mono text-[10px] font-bold ${
                                activeNote?.id === n.id
                                  ? 'bg-[#f5b942] text-[#08090c]'
                                  : 'bg-[#171a23] text-[#f4f4f6]'
                              }`}
                            >
                              {formatTabToken(n, hudNotes[idx + 1] ?? null)}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {showLessonHud && (
                      <LessonOverlay
                        getTime={overlayGetTime}
                        durationSec={transportDuration}
                        notes={sortedNotes}
                        pitchTrace={lastAudit?.pitchTrace}
                        stringsMidi={doc?.stringsMidi ?? stringsMidi}
                        capo={doc?.capo ?? capo}
                        preferFlats={doc ? shouldUseFlats(doc.keyRootPc, doc.keyIsMinor) : false}
                        getVideoEl={overlayGetVideoEl}
                        title={doc?.title}
                        onClose={() => setShowLessonHud(false)}
                      />
                    )}
                  </div>

                  {selectedCalloutEditorOpen && activeCallout && (
                    <div className="border-t border-white/[0.07] bg-[#0c0e13] px-3.5 py-2.5 flex flex-wrap items-end gap-2">
                      <label className="flex-1 min-w-[160px] text-[11px] text-[#9ca3af]">
                        Callout
                        <input
                          value={activeCallout.text}
                          onChange={(e) => updateCallout(activeCallout.id, { text: e.target.value })}
                          className="mt-1 w-full rounded-lg border border-white/[0.07] bg-[#08090c] px-2.5 py-1.5 text-xs text-[#f4f4f6] focus:outline-none"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => deleteCallout(activeCallout.id)}
                        className="rounded-lg border border-rose-400/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 cursor-pointer"
                      >
                        Delete pin
                      </button>
                    </div>
                  )}
                </div>

                {/* TAB ribbon */}
                {showRibbon && (sortedNotes.length > 0 || doc) && (
                  <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] overflow-hidden">
                    <ScrollingTabRibbon
                      notes={sortedNotes}
                      chords={liveListening ? [] : doc?.chords ?? []}
                      stringsMidi={doc?.stringsMidi ?? stringsMidi}
                      capo={doc?.capo ?? capo}
                      currentTime={studyTime}
                      durationSec={ribbonDuration}
                      tuningLabel={doc?.tuningLabel ?? shortTuningLabel(selectedTuningId)}
                      boxLabel={activePhrase?.boxLabel}
                      title={liveListening ? 'Live Capture' : doc?.title}
                      showFingers={showFingers}
                      editable={!liveListening && !!doc && doc.notes.length > 0}
                      onEditNote={handleEditNote}
                      onSeek={(t) => seekTo(t + tabSyncOffsetSec)}
                    />
                  </div>
                )}

                {/* One transport */}
                <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] px-3 py-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer transition ${
                      isPlaying
                        ? 'bg-rose-500 text-white hover:bg-rose-400'
                        : 'bg-[#f5b942] text-[#08090c] hover:bg-amber-300'
                    }`}
                  >
                    {isPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                    {isPlaying ? 'Pause' : 'Play'}
                  </button>

                  <div className="flex items-center rounded-lg border border-white/[0.07] bg-[#171a23] p-0.5 font-mono text-[11px]">
                    {([0.5, 0.75, 1] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSpeed(s)}
                        className={`rounded px-2 py-0.5 cursor-pointer tabular-nums ${
                          speed === s ? 'bg-[#f5b942] text-[#08090c] font-bold' : 'text-[#9ca3af] hover:text-[#f4f4f6]'
                        }`}
                      >
                        {s}×
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 rounded-lg border border-white/[0.07] bg-[#171a23] px-2 py-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setLoopPoint('a')}
                      className="rounded px-1.5 py-0.5 font-mono font-semibold text-[#f5b942] hover:bg-white/[0.05] cursor-pointer tabular-nums"
                    >
                      A {loopA !== null ? formatClock(loopA) : '—'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setLoopPoint('b')}
                      className="rounded px-1.5 py-0.5 font-mono font-semibold text-[#10b981] hover:bg-white/[0.05] cursor-pointer tabular-nums"
                    >
                      B {loopB !== null ? formatClock(loopB) : '—'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setLoopOn((v) => !v)}
                      className={`flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold cursor-pointer ${
                        loopOn ? 'bg-[#10b981]/20 text-[#10b981]' : 'text-[#9ca3af] hover:text-[#f4f4f6]'
                      }`}
                    >
                      <Repeat className="h-3 w-3" /> A–B Loop
                    </button>
                    {(loopA !== null || loopB !== null) && (
                      <button
                        type="button"
                        onClick={() => {
                          setLoopA(null);
                          setLoopB(null);
                          setLoopOn(false);
                        }}
                        className="rounded p-0.5 text-[#64748b] hover:text-[#f4f4f6] cursor-pointer"
                        title="Clear loop"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1 rounded-lg border border-white/[0.07] bg-[#171a23] px-2 py-1 text-[11px]">
                    <span className="text-[#9ca3af]">Sync</span>
                    <button
                      type="button"
                      onClick={() => setTabSyncOffsetSec((v) => Math.round((v - 0.25) * 100) / 100)}
                      className="rounded px-1.5 py-0.5 font-mono text-[#9ca3af] hover:text-[#f4f4f6] cursor-pointer"
                      title="Sync Offset −0.25 s"
                    >
                      −
                    </button>
                    <span className="font-mono font-semibold text-[#f5b942] tabular-nums w-12 text-center">
                      {tabSyncOffsetSec >= 0 ? `+${tabSyncOffsetSec.toFixed(2)}s` : `${tabSyncOffsetSec.toFixed(2)}s`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setTabSyncOffsetSec((v) => Math.round((v + 0.25) * 100) / 100)}
                      className="rounded px-1.5 py-0.5 font-mono text-[#9ca3af] hover:text-[#f4f4f6] cursor-pointer"
                      title="Sync Offset +0.25 s"
                    >
                      +
                    </button>
                  </div>

                  {hasLoadedVideoOrYoutube && doc && doc.notes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSynthGuideOn((prev) => {
                          const next = !prev;
                          if (!next) stopEtude();
                          else if (isPlaying) playEtudeFrom(studyTime);
                          return next;
                        });
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition ${
                        synthGuideOn
                          ? 'border-[#f5b942]/50 bg-[#f5b942]/15 text-[#f5b942]'
                          : 'border-white/[0.07] bg-[#171a23] text-[#9ca3af] hover:text-[#f4f4f6]'
                      }`}
                      title="Synth guide is Off by default while real media plays. Toggle On to check TAB sync."
                    >
                      Synth Guide: {synthGuideOn ? 'On' : 'Off'}
                    </button>
                  )}

                  {hasLoadedVideoOrYoutube && (
                    <button
                      type="button"
                      onClick={() => setShowLessonHud((v) => !v)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition ${
                        showLessonHud
                          ? 'border-white/60 bg-white/10 text-white'
                          : 'border-white/[0.07] bg-[#171a23] text-[#9ca3af] hover:text-[#f4f4f6]'
                      }`}
                      title="Lesson HUD: minimal white and single-yellow overlay with fretboard lens, pitch line and TAB strip"
                    >
                      Lesson HUD
                    </button>
                  )}

                  {liveButton}

                  {toneLoading && (
                    <span
                      role="status"
                      className="flex items-center gap-1.5 rounded-full border border-[#f5b942]/35 bg-[#f5b942]/10 px-2.5 py-1 text-[11px] font-medium text-[#f5b942]"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-[#f5b942] animate-pulse" />
                      Loading guitar tone…
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowToolsRow((v) => !v)}
                    title="View toggles, Annotations & .fretstudy.json Pack"
                    aria-label="Studio Tools"
                    className={`flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] cursor-pointer transition ${
                      showToolsRow || annotateMode
                        ? 'border-[#f5b942]/50 bg-[#f5b942]/10 text-[#f5b942]'
                        : 'border-white/[0.07] bg-[#171a23] text-[#9ca3af] hover:text-[#f4f4f6]'
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                  </button>

                  <div className="ml-auto flex items-center gap-2 font-mono text-[11px] tabular-nums">
                    <span className="text-[#f5b942] font-semibold">{formatClock(currentTime)}</span>
                    <span className="text-[#64748b]">/ {formatClock(transportDuration)}</span>
                    <button
                      type="button"
                      onClick={() => seekTo(0)}
                      className="rounded p-1 text-[#9ca3af] hover:text-[#f4f4f6] cursor-pointer"
                      title="Back to start"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                    <input
                      type="range"
                      aria-label="Seek"
                      min={0}
                      max={Math.max(0.1, transportDuration)}
                      step={0.01}
                      value={Math.min(currentTime, transportDuration || 0.1)}
                      onChange={(e) => seekTo(Number(e.target.value))}
                      className="w-20 sm:w-28 accent-[#f5b942]"
                    />
                  </div>
                </div>

                {/* Live mic status + draggable gate threshold meter */}
                {(liveListening || liveError) && (
                  <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] px-3.5 py-2.5 space-y-2">
                    {liveListening && (
                      <>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#10b981]">
                          <span className="flex items-center gap-1.5 font-semibold">
                            <span className="h-2 w-2 rounded-full bg-[#10b981] animate-pulse" /> Listening (solo guitar on mic)
                          </span>
                          <span className="font-mono tabular-nums text-[#f4f4f6]">Note: {liveNoteName ?? '—'}</span>
                          <span className="font-mono tabular-nums text-[#f4f4f6]">Chord: {liveChord ?? '—'}</span>
                          <span className="font-mono tabular-nums text-[#9ca3af]">Logged: {capturedNotes.length}</span>
                        </div>
                        <MicGateMeter
                          level={liveRms}
                          gate={liveGate}
                          onChangeGate={(next) => {
                            liveGateRef.current = next;
                            setLiveGate(next);
                          }}
                          maxLevel={0.2}
                          minGate={0.02}
                          maxGate={0.15}
                          className="max-w-md"
                        />
                      </>
                    )}
                    {liveError && (
                      <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                        {liveError}
                      </div>
                    )}
                  </div>
                )}

                <p className="text-[10px] text-[#64748b] leading-relaxed px-1">
                  Clean Mic logs only a solo guitar on a microphone: 82–1350 Hz band-pass, 400 ms room calibration,
                  4 stable frames (~80 ms) within ±30¢, notes held ≥120 ms. Claps, talk, breath, fans and drums are
                  rejected. For full-band or YouTube tracks, import/paste TAB and align with Sync Offset &amp; BPM.
                </p>
              </div>

              {/* Right (35% -> 4 cols): Editorial Coaching Card + actions */}
              <div className="xl:col-span-4 space-y-3 min-w-0">
                {doc && (
                  <CoachingCard
                    doc={doc}
                    currentTime={studyTime}
                    activePhrase={activePhrase}
                    activeNote={activeNote}
                    nextChord={nextChordLabel}
                    onEditCoaching={handleEditCoaching}
                    defaultWarm={false}
                  />
                )}

                <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] p-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={sendTabToStudio}
                    disabled={!doc || doc.notes.length === 0}
                    className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#171a23] px-2.5 py-2 text-xs font-medium text-[#f4f4f6] hover:bg-[#1e222e] disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5 text-[#f5b942]" /> Send to TAB
                  </button>
                  <button
                    type="button"
                    onClick={sendChordsToJam}
                    disabled={!doc || doc.chords.length === 0}
                    className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#171a23] px-2.5 py-2 text-xs font-medium text-[#f4f4f6] hover:bg-[#1e222e] disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5 text-[#10b981]" /> Send to Jam
                  </button>
                  {onSendToSong && (
                    <button
                      type="button"
                      onClick={sendToSongMaker}
                      disabled={!doc || doc.chords.length === 0}
                      className="flex items-center justify-center gap-1 rounded-lg border border-white/[0.07] bg-[#171a23] px-2.5 py-2 text-xs font-medium text-[#9ca3af] hover:text-[#f4f4f6] disabled:opacity-40 cursor-pointer"
                    >
                      Song
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={exportPack}
                    disabled={!doc}
                    className="flex items-center justify-center gap-1 rounded-lg border border-white/[0.07] bg-[#171a23] px-2.5 py-2 text-xs font-medium text-[#9ca3af] hover:text-[#f4f4f6] disabled:opacity-40 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" /> Export
                  </button>
                  {onOpenSlowdowner && (
                    <button
                      type="button"
                      onClick={onOpenSlowdowner}
                      className="flex items-center justify-center gap-1 rounded-lg border border-white/[0.07] bg-[#171a23] px-2.5 py-2 text-xs font-medium text-[#9ca3af] hover:text-[#f5b942] cursor-pointer"
                    >
                      Slowdowner
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {coachVisited && (
        <div className={mainTab === 'coach' ? '' : 'hidden'}>
          <GuitarCoach
            stringsMidi={stringsMidi}
            capo={capo}
            selectedTuningId={selectedTuningId}
            rootPc={rootPc}
            doc={doc}
            onSendTabToStudio={onSendTabToStudio}
            onPracticeLoop={handleCoachLoop}
            onAuditChange={setLastAudit}
          />
        </div>
      )}
    </section>
  );
};

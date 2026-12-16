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
import { detectPitchNsdf, analyzeChromagram } from '../engine/audioDetection';
import {
  computeCalibratedGate,
  computeSpectralFlatness,
  isTonalGuitarFrame,
  median,
  ThreeFrameNoteLock,
} from '../engine/audioDsp';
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
import { getStudyEtude } from '../engine/studyEtudes';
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

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25];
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
  const [sourceTab, setSourceTab] = useState<'demo' | 'youtube' | 'upload' | 'import'>('demo');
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
  const [capturedNotes, setCapturedNotes] = useState<StudyNote[]>([]);

  // View toggles & callouts
  const [showRibbon, setShowRibbon] = useState(true);
  const [showFocus, setShowFocus] = useState(true);
  const [showFingers, setShowFingers] = useState(true);
  const [showHud, setShowHud] = useState(true);
  const [showToolsRow, setShowToolsRow] = useState(false);
  const [annotateMode, setAnnotateMode] = useState(false);
  const [selectedCalloutId, setSelectedCalloutId] = useState<string | null>(null);
  const [importError, setImportError] = useState('');
  // Coach & Audit workspace tab + Phase-5 Lesson HUD
  const [workTab, setWorkTab] = useState<'cinema' | 'coach'>('cinema');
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
  const etudeRafRef = useRef<number | null>(null);
  const etudeSourcesRef = useRef<{ stop: () => void }[]>([]);
  const etudeCtxStartRef = useRef(0);
  const etudeOffsetRef = useRef(0);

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
    if (etudeRafRef.current !== null) {
      cancelAnimationFrame(etudeRafRef.current);
      etudeRafRef.current = null;
    }
    for (const src of etudeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Already ended.
      }
    }
    etudeSourcesRef.current = [];
    if (updatePlaying) setEtudePlaying(false);
  }, []);

  const playEtudeFrom = useCallback((offset: number) => {
    const startPlayback = (fromOffset: number) => {
      const current = docRef.current;
      if (!current || current.notes.length === 0) return;
      stopEtude(false);
      const ctx = audioEngine.ensureContext();
      void ctx.resume?.();
      const startAt = ctx.currentTime + 0.06;
      const startOffset = Math.max(0, Math.min(current.durationSec, fromOffset));
      const spd = Math.max(0.25, speedRef.current);
      etudeCtxStartRef.current = startAt;
      etudeOffsetRef.current = startOffset;
      const sources: { stop: () => void }[] = [];
      for (const n of current.notes) {
        if (n.endSec <= startOffset + 0.005) continue;
        const when = startAt + Math.max(0, n.startSec - startOffset) / spd;
        const dur = Math.max(0.1, Math.min(4.0, (n.endSec - Math.max(n.startSec, startOffset)) / spd));
        const handle = audioEngine.playLeadGuitarNote(n.baseMidi, dur, n.muted ? 0.14 : 0.28, when, {
          bendSemitones: n.bend > 0 ? n.bend : undefined,
          bendRelease: n.bendRelease,
          vibrato: n.vibrato,
          slideFromRatio: n.slide === '/' ? Math.pow(2, -2 / 12) : undefined,
          muted: n.muted,
          delayTimeSec: 0.355 / spd,
        });
        sources.push(handle);
      }
      // Warm backing chord bed + deep bass + steady rock ballad pulse
      for (const seg of current.chords) {
        if (seg.endSec <= startOffset + 0.02) continue;
        const segStart = Math.max(seg.startSec, startOffset);
        const when = startAt + Math.max(0, segStart - startOffset) / spd;
        const dur = Math.max(0.35, (seg.endSec - segStart) / spd);
        audioEngine.playChordComp(seg.chord, dur, 0.11, 'pad', when);
        const parsed = parseChordSymbol(seg.chord);
        if (parsed) {
          const bassPc = parsed.bassPc ?? parsed.rootPc;
          const bassMidi = 36 + mod12(bassPc) + (mod12(bassPc) < 4 ? 12 : 0);
          audioEngine.playBassNote(bassMidi, Math.min(dur, 2.2), 0.2, when);
        }
        // Subtle 4-beat ballad drum groove within each chord bar
        const beatDur = dur / 4;
        for (let beat = 0; beat < 4; beat++) {
          const bt = when + beat * beatDur;
          audioEngine.playDrumHit('hat', 0.12, 0.18, bt);
          if (beat === 0 || beat === 2) audioEngine.playDrumHit('kick', 0.38, 0.22, bt);
          if (beat === 1 || beat === 3) audioEngine.playDrumHit('snare', 0.26, 0.18, bt);
        }
      }
      etudeSourcesRef.current = sources;
      setEtudePlaying(true);
      const tick = () => {
        const t = startOffset + (ctx.currentTime - startAt) * spd;
        const { loopOn: on, loopA: a, loopB: b } = loopRef.current;
        if (on && a !== null && b !== null && b > a && t >= b) {
          startPlayback(a);
          return;
        }
        if (t >= current.durationSec) {
          setCurrentTime(current.durationSec);
          stopEtude(true);
          return;
        }
        setCurrentTime(Math.max(0, t));
        etudeRafRef.current = requestAnimationFrame(tick);
      };
      etudeRafRef.current = requestAnimationFrame(tick);
    };
    startPlayback(offset);
  }, [stopEtude]);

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
    setSourceTab('youtube');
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
      subtitle: 'Captured from live Tab Audio / Microphone with McLeod NSDF + 8192-pt FFT',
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
    } catch {
      setLiveError('Microphone permission was denied or unavailable. Allow microphone access to capture your guitar.');
      return;
    }

    const ctx = audioEngine.ensureContext();
    void ctx.resume?.();
    const source = ctx.createMediaStreamSource(stream);
    // Hardware-grade band-pass chain: strip <80 Hz rumble/kick and >1350 Hz hiss/cymbals
    const hpFilter = ctx.createBiquadFilter();
    hpFilter.type = 'highpass';
    hpFilter.frequency.value = 80;
    hpFilter.Q.value = 0.707;
    const lpFilter = ctx.createBiquadFilter();
    lpFilter.type = 'lowpass';
    lpFilter.frequency.value = 1350;
    lpFilter.Q.value = 0.707;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 8192;
    analyser.smoothingTimeConstant = 0;
    source.connect(hpFilter);
    hpFilter.connect(lpFilter);
    lpFilter.connect(analyser);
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
    let calibratedGate = 0.028;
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

      // Auto-calibrate ambient noise floor over the first 350ms
      if (!calibrated) {
        calSamples.push(rms);
        if (rel >= 0.35) {
          calibratedGate = computeCalibratedGate(median(calSamples));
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
      if (rms >= calibratedGate && spectralFlatness <= 0.28) {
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
      const lockedMidi = passesTonalGate ? noteLock.push(midiFloat, cents) : noteLock.push(null, 999);

      if (lockedMidi !== null) {
        const open = liveOpenRef.current;
        if (!open) {
          const pos = optimizeFretPath([lockedMidi], liveStrings, liveCapo, 24)[0] ?? { stringIndex: 0, fret: 0 };
          liveOpenRef.current = { midi: lockedMidi, start: rel, lastSeen: rel, ...pos };
        } else if (lockedMidi !== open.midi) {
          const prev = open;
          const committed: StudyNote = {
            id: `live-${liveCounterRef.current++}`,
            startSec: Math.max(0, prev.start - 0.05),
            endSec: Math.max(prev.start + 0.08, rel - 0.03),
            midi: prev.midi,
            baseMidi: prev.midi,
            stringIndex: prev.stringIndex,
            fret: prev.fret,
            bend: 0,
          };
          liveCapturedRef.current = [...liveCapturedRef.current, committed];
          changed = true;
          const pos = optimizeFretPath([lockedMidi], liveStrings, liveCapo, 24)[0] ?? { stringIndex: 0, fret: 0 };
          liveOpenRef.current = { midi: lockedMidi, start: rel, lastSeen: rel, ...pos };
        } else {
          open.lastSeen = rel;
        }
      } else if (liveOpenRef.current && rel - liveOpenRef.current.lastSeen > 0.35) {
        const prev = liveOpenRef.current;
        const committed: StudyNote = {
          id: `live-${liveCounterRef.current++}`,
          startSec: Math.max(0, prev.start - 0.05),
          endSec: Math.max(prev.start + 0.08, prev.lastSeen + 0.04),
          midi: prev.midi,
          baseMidi: prev.midi,
          stringIndex: prev.stringIndex,
          fret: prev.fret,
          bend: 0,
        };
        liveCapturedRef.current = [...liveCapturedRef.current, committed];
        liveOpenRef.current = null;
        changed = true;
      }

      if (changed) setCapturedNotes(liveCapturedRef.current);
      const openNow = liveOpenRef.current;
      if (openNow) {
        const octave = Math.floor(openNow.midi / 12) - 1;
        setLiveNote({
          id: 'live-open',
          startSec: Math.max(0, openNow.start - 0.05),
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

  const liveButton = (
    <button
      type="button"
      onClick={() => (liveListening ? stopLiveListen(true) : void startLiveListen())}
      className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition ${
        liveListening
          ? 'border border-rose-400/60 bg-rose-500/20 text-rose-200'
          : 'border border-white/[0.07] bg-[#171a23] text-[#f4f4f6] hover:bg-[#1e222e]'
      }`}
      title="Capture your own guitar cleanly via filtered microphone (80–1350 Hz + drum/noise rejector)"
    >
      {liveListening ? <Pause className="h-3.5 w-3.5 text-rose-300" /> : <Radio className="h-3.5 w-3.5 text-[#10b981]" />}
      {liveListening ? 'Stop Mic Capture' : 'Clean Mic Note Capture'}
    </button>
  );

  return (
    <section className="space-y-4">
      {/* ===================== Clean Single-Row Header ====================== */}
      <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3 min-w-0">
          <h2 className="font-editorial text-2xl text-[#f4f4f6] leading-none truncate">
            {doc?.title ?? 'Solo Cinema'}
          </h2>
          {doc && (
            <span className="font-mono text-xs text-[#9ca3af] tabular-nums hidden sm:inline">
              {doc.keyName} · {doc.bpm} BPM
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-white/[0.07] bg-[#08090c] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setWorkTab('cinema')}
              className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition ${
                workTab === 'cinema'
                  ? 'bg-[#171a23] text-[#f4f4f6] font-semibold'
                  : 'text-[#9ca3af] hover:text-[#f4f4f6]'
              }`}
            >
              Solo Cinema
            </button>
            <button
              type="button"
              onClick={() => {
                setWorkTab('coach');
                setCoachVisited(true);
              }}
              className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition ${
                workTab === 'coach'
                  ? 'bg-[#facc15] text-[#08090c] font-semibold'
                  : 'text-[#9ca3af] hover:text-[#facc15]'
              }`}
            >
              Coach &amp; Audit
            </button>
          </div>
          {workTab === 'cinema' && (
            <>
          <div className="flex flex-wrap items-center rounded-lg border border-white/[0.07] bg-[#08090c] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setSourceTab('demo');
                loadEtude('etude-comfortably-numb');
              }}
              className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition ${
                sourceTab === 'demo' && activeEtudeId === 'etude-comfortably-numb'
                  ? 'bg-[#f5b942] text-[#08090c] font-semibold'
                  : 'text-[#9ca3af] hover:text-[#f4f4f6]'
              }`}
            >
              Demo: Comfortably Numb
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceTab('youtube');
                setMode('youtube');
              }}
              className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition ${
                sourceTab === 'youtube'
                  ? 'bg-[#171a23] text-[#f4f4f6] font-semibold'
                  : 'text-[#9ca3af] hover:text-[#f4f4f6]'
              }`}
            >
              YouTube URL
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceTab('upload');
                setMode('local');
              }}
              className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition ${
                sourceTab === 'upload'
                  ? 'bg-[#171a23] text-[#f4f4f6] font-semibold'
                  : 'text-[#9ca3af] hover:text-[#f4f4f6]'
              }`}
            >
              Upload Video / MP3
            </button>
            <button
              type="button"
              onClick={() => setSourceTab('import')}
              className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition ${
                sourceTab === 'import'
                  ? 'bg-[#171a23] text-[#f5b942] font-semibold'
                  : 'text-[#9ca3af] hover:text-[#f4f4f6]'
              }`}
            >
              Import TAB / .gp5
            </button>
            {onOpenSlowdowner && (
              <button
                type="button"
                onClick={onOpenSlowdowner}
                className="rounded-md px-2.5 py-1 font-medium text-[#9ca3af] hover:text-[#f5b942] cursor-pointer transition"
              >
                Slowdowner
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowToolsRow((v) => !v)}
            title="View toggles, Annotations & .fretstudy.json Pack"
            className={`flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs cursor-pointer transition ${
              showToolsRow || annotateMode
                ? 'border-[#f5b942]/50 bg-[#f5b942]/10 text-[#f5b942]'
                : 'border-white/[0.07] bg-[#171a23] text-[#9ca3af] hover:text-[#f4f4f6]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Studio Tools</span>
          </button>
            </>
          )}
        </div>
      </div>

      <div className={workTab === 'cinema' ? 'space-y-4' : 'hidden'}>
      {/* Collapsible Secondary Tools Row */}
      {showToolsRow && (
        <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] px-4 py-2.5 flex flex-wrap items-center gap-2">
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
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer ${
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

      {/* Conditional Source Bar: YouTube URL */}
      {sourceTab === 'youtube' && (
        <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={ytInput}
              onChange={(e) => setYtInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') loadYouTube();
              }}
              placeholder="Paste any YouTube URL (watch?v=..., youtu.be/..., shorts/...)…"
              aria-label="YouTube URL"
              className="flex-1 min-w-[240px] rounded-lg border border-white/[0.07] bg-[#08090c] px-3 py-2 text-xs text-[#f4f4f6] placeholder:text-[#64748b] focus:border-[#f5b942]/50 focus:outline-none"
            />
            <button
              type="button"
              onClick={loadYouTube}
              className="flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#171a23] px-3 py-2 text-xs font-semibold text-[#f4f4f6] hover:bg-[#1e222e] cursor-pointer"
            >
              <Link2 className="h-3.5 w-3.5 text-[#f5b942]" /> Embed Video
            </button>
            <button
              type="button"
              onClick={() => setSourceTab('import')}
              className="flex items-center gap-1.5 rounded-lg bg-[#f5b942] px-3 py-2 text-xs font-semibold text-[#08090c] hover:bg-amber-300 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" /> Paste ASCII TAB / .gp5
            </button>
            {liveButton}
            {desktopYtDlp && (
              <button
                type="button"
                disabled={ytFetchingDesktop || decoding}
                onClick={() => void fetchAndDecodeDesktopYoutube()}
                className="flex items-center gap-1.5 rounded-lg border border-[#10b981]/45 bg-[#10b981]/15 px-3 py-2 text-xs font-semibold text-[#10b981] hover:bg-[#10b981]/25 disabled:opacity-40 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {ytFetchingDesktop ? 'Fetching Audio…' : '1-Click Full Track Decode (Desktop)'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSourceTab('upload');
                setMode('local');
                localInputRef.current?.click();
              }}
              className="flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#171a23] px-3 py-2 text-xs text-[#9ca3af] hover:text-[#f4f4f6] cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" /> Drop .mp4 / .mp3 for Instant Decode
            </button>
          </div>

          {offline && (
            <div className="rounded-lg border border-[#f5b942]/30 bg-[#f5b942]/10 px-3 py-2 text-xs text-[#f5b942]">
              You are offline. YouTube streaming requires internet access — use Upload Video / MP3 or Demo: Comfortably Numb.
            </div>
          )}
          {ytError && (
            <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {ytError}
            </div>
          )}
          {ytVideoId && !ytError && (
            <div className="text-xs text-[#9ca3af] space-y-1">
              <div>
                Video loaded (<span className="font-mono text-[#10b981]">{ytVideoId}</span>).{' '}
                <strong className="text-[#f5b942]">For any song / full mix:</strong> pair this video with{' '}
                <button
                  type="button"
                  onClick={() => setSourceTab('import')}
                  className="underline text-[#f5b942] hover:text-amber-300 cursor-pointer"
                >
                  Paste ASCII TAB or Drop .gp3/.gp4/.gp5
                </button>{' '}
                for 100% exact notes, bends &amp; boxes synced to the real YouTube audio.
              </div>
              <div className="text-[#64748b]">
                Playing your own guitar? Use <strong className="text-[#f4f4f6]">Clean Mic Note Capture</strong> (80–1350 Hz band-pass + drum/noise rejector + 3-frame lock).
              </div>
            </div>
          )}
          {liveError && (
            <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {liveError}
            </div>
          )}
          {liveListening && (
            <div className="flex flex-wrap items-center gap-4 rounded-lg border border-[#10b981]/35 bg-[#10b981]/10 px-3 py-2 text-xs text-[#10b981]">
              <span className="flex items-center gap-1.5 font-semibold">
                <span className="h-2 w-2 rounded-full bg-[#10b981] animate-pulse" /> Listening Live
              </span>
              <span className="font-mono tabular-nums">Note: {liveNoteName ?? '—'}</span>
              <span className="font-mono tabular-nums">Chord: {liveChord ?? '—'}</span>
              <span className="font-mono tabular-nums">Captured: {capturedNotes.length}</span>
            </div>
          )}
        </div>
      )}

      {/* Conditional Source Bar: Upload Local Video / MP3 */}
      {sourceTab === 'upload' && (
        <div
          className={`rounded-[14px] border border-dashed p-4 transition ${
            dragOver ? 'border-[#f5b942] bg-[#f5b942]/5' : 'border-white/[0.12] bg-[#101218]'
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {localKind === 'video' ? (
                <Film className="h-5 w-5 text-[#f5b942] shrink-0" />
              ) : (
                <FileAudio className="h-5 w-5 text-[#10b981] shrink-0" />
              )}
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#f4f4f6] truncate">
                  {localFileName || 'Drop any guitar tutorial video or audio track (.mp4, .mp3, .wav, .m4a)'}
                </div>
                <div className="text-xs text-[#64748b] tabular-nums">
                  {localFileName
                    ? `${localKind === 'video' ? 'Video' : 'Audio'} · ${formatClock(localDuration)}${localDecoded ? ' · audio decoded' : ''}`
                    : 'Runs 100% on-device — decodes notes, bends, vibrato, chords & coaching.'}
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
                  Isolated Guitar / Tutorial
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
                  Full Band Mix (Chords &amp; Key)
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
                <Sparkles className="h-3.5 w-3.5" />{' '}
                {decodeMode === 'full-band-mix' ? 'Extract Chords & Key' : 'Decode Solo to TAB'}
              </button>
            </div>
          </div>

          {decodeMode === 'full-band-mix' && (
            <p className="mt-2 text-[11px] text-[#9ca3af]">
              Full Band Mix extracts accurate Key, BPM &amp; Chord changes cleanly. Pair with{' '}
              <button
                type="button"
                onClick={() => setSourceTab('import')}
                className="text-[#f5b942] underline cursor-pointer"
              >
                Import TAB / .gp5
              </button>{' '}
              for 100% exact solo frets synced to the mix.
            </p>
          )}

          {decoding && (
            <div className="mt-3 space-y-1.5">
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
            <div className="mt-3 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {decodeError}
            </div>
          )}
        </div>
      )}

      {/* Conditional Source Bar: Import ASCII TAB or Guitar Pro (.gp3/.gp4/.gp5) */}
      {sourceTab === 'import' && (
        <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-[#f4f4f6]">
                Import ASCII TAB or Guitar Pro (.gp3 / .gp4 / .gp5)
              </h3>
              <p className="text-xs text-[#64748b]">
                Paste any text TAB or load a Guitar Pro file. Optionally pair it with any loaded YouTube URL or local MP4/MP3 using Sync Offset.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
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
                className="w-44 rounded-lg border border-white/[0.07] bg-[#08090c] px-2.5 py-1.5 text-xs text-[#f4f4f6] placeholder:text-[#64748b] focus:outline-none"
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

      {/* ================== HERO CENTERPIECE: FOCUS FRETBOARD ================== */}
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
          chordLabel={liveListening ? liveChord ?? activeNote?.chord : activePhrase?.chord ?? activeNote?.chord}
          showFingers={showFingers}
          isPlaying={isPlaying || liveListening}
        />
      )}

      {/* ================ 2-COLUMN BOTTOM STUDIO DECK (65% / 35%) ============== */}
      {(doc || liveListening || hasLoadedVideoOrYoutube) && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Left Column (65% -> 8 cols): Scrolling TAB Ribbon + Transport + Video Stage */}
          <div className="xl:col-span-8 space-y-4">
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

                {/* Clean Studio Transport Bar */}
                <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.07] bg-[#0c0e13] px-3.5 py-2.5">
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
                    {SPEEDS.filter((s) => s !== 0.25).map((s) => (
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
                      <Repeat className="h-3 w-3" /> Loop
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
                      title="Internal synth is auto-muted while real video/MP3 audio plays. Toggle On to check TAB sync."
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
                          ? 'border-[#facc15]/60 bg-[#facc15]/10 text-[#facc15]'
                          : 'border-white/[0.07] bg-[#171a23] text-[#9ca3af] hover:text-[#f4f4f6]'
                      }`}
                      title="Minimalist white & yellow visual lesson overlay: round fretboard lens, moving pitch line and bottom TAB strip"
                    >
                      Lesson HUD
                    </button>
                  )}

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
                      className="w-24 sm:w-32 accent-[#f5b942]"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Integrated Video Viewport (when YouTube or local media is loaded) */}
            {hasLoadedVideoOrYoutube && (
              <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] overflow-hidden">
                <div className="relative w-full bg-black overflow-hidden" style={{ aspectRatio: '16 / 9', maxHeight: 460 }}>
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

                  {mode !== 'youtube' && !isEtudeDoc && localKind === 'audio' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0c0e13] px-6">
                      <FileAudio className="h-9 w-9 text-[#10b981] mb-2" />
                      <div className="font-editorial text-xl text-[#f4f4f6] text-center truncate max-w-full">{localFileName}</div>
                      <div className="mt-1 font-mono text-xs text-[#64748b] tabular-nums">{formatClock(localDuration)}</div>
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
                  <div className="border-t border-white/[0.07] bg-[#0c0e13] px-3.5 py-3 flex flex-wrap items-end gap-2">
                    <label className="flex-1 min-w-[180px] text-[11px] text-[#9ca3af]">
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
            )}
          </div>

          {/* Right Column (35% -> 4 cols): Editorial Coaching Card + Clean Studio Actions */}
          <div className="xl:col-span-4 space-y-3">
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
            </div>
          </div>
        </div>
      )}
      </div>

      {coachVisited && (
        <div className={workTab === 'coach' ? '' : 'hidden'}>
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

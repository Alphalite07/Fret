import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  CircleDot,
  Download,
  Eye,
  EyeOff,
  Film,
  FileAudio,
  FileUp,
  Gauge,
  Link2,
  MapPin,
  Pause,
  Play,
  Radio,
  Repeat,
  RotateCcw,
  Send,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { ScaleDefinition, SongProject, SongSectionType } from '../engine/theory';
import {
  SCALES,
  STRUM_PATTERNS,
  mod12,
  midiToFreq,
  noteName,
  parseChordSymbol,
  shouldUseFlats,
} from '../engine/theory';
import { audioEngine } from '../engine/audioEngine';
import { scheduleKarplusPluck } from '../engine/karplusStrong';
import { detectPitchNsdf, analyzeChromagram } from '../engine/audioDetection';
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
import { STUDY_ETUDES, getStudyEtude } from '../engine/studyEtudes';
import type { StudyCallout, StudyDocument, StudyNote } from '../engine/studyTypes';
import { CoachingCard } from './CoachingCard';
import { FocusFretboard } from './FocusFretboard';
import { ScrollingTabRibbon } from './ScrollingTabRibbon';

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
}) => {
  /* --------------------------- Core study state --------------------------- */
  const [doc, setDoc] = useState<StudyDocument | null>(() => getStudyEtude('etude-velvet-wing'));
  const [activeEtudeId, setActiveEtudeId] = useState<string | null>('etude-velvet-wing');
  const [mode, setMode] = useState<'local' | 'youtube'>('local');
  const [currentTime, setCurrentTime] = useState(0);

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
  const [annotateMode, setAnnotateMode] = useState(false);
  const [selectedCalloutId, setSelectedCalloutId] = useState<string | null>(null);
  const [importError, setImportError] = useState('');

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
  const etudeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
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
  const isEtudeDoc = doc?.sourceKind === 'etude';
  const localActiveVisual = mode !== 'youtube' && !isEtudeDoc && !!localUrl;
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
      if (currentTime >= n.startSec - 0.03 && currentTime <= n.endSec + 0.03) {
        if (!sounding || n.startSec > sounding.startSec) sounding = n;
      }
    }
    if (sounding) return sounding;
    let nearest: StudyNote | null = null;
    let bestDist = 0.4;
    for (const n of sortedNotes) {
      const dist = Math.abs(n.startSec - currentTime);
      if (dist < bestDist) {
        bestDist = dist;
        nearest = n;
      }
    }
    return nearest;
  }, [liveListening, liveNote, sortedNotes, currentTime]);

  const activePhrase = useMemo(() => {
    if (!doc || doc.phrases.length === 0) return null;
    const t = activeNote ? activeNote.startSec : currentTime;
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
  }, [doc, activeNote, currentTime]);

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
      try {
        src.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    etudeSourcesRef.current = [];
    if (updatePlaying) setEtudePlaying(false);
  }, []);

  const playEtudeFrom = useCallback((offset: number) => {
    const startPlayback = (fromOffset: number) => {
      const current = docRef.current;
      if (!current || current.sourceKind !== 'etude') return;
      stopEtude(false);
      const ctx = audioEngine.ensureContext();
      void ctx.resume?.();
      const startAt = ctx.currentTime + 0.06;
      const startOffset = Math.max(0, Math.min(current.durationSec, fromOffset));
      etudeCtxStartRef.current = startAt;
      etudeOffsetRef.current = startOffset;
      const sources: AudioBufferSourceNode[] = [];
      for (const n of current.notes) {
        if (n.endSec <= startOffset + 0.005) continue;
        const when = startAt + Math.max(0, n.startSec - startOffset);
        const dur = Math.max(0.08, Math.min(2.8, n.endSec - Math.max(n.startSec, startOffset)));
        const src = scheduleKarplusPluck(ctx, ctx.destination, midiToFreq(n.baseMidi), {
          at: when,
          durationSec: dur,
          volume: n.muted ? 0.12 : 0.26,
          tone: 'clean-electric',
          muted: n.muted,
          slideFromRatio: n.slide === '/' ? Math.pow(2, -2 / 12) : undefined,
          bendSemitones: n.bend > 0 ? n.bend : undefined,
          vibrato: n.vibrato,
          releaseAt: n.bendRelease ? 0.5 : 0.88,
        });
        sources.push(src);
      }
      etudeSourcesRef.current = sources;
      setEtudePlaying(true);
      const tick = () => {
        const t = startOffset + (ctx.currentTime - startAt);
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
    if (docRef.current?.sourceKind === 'etude' && etudePlaying) {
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
    if (docRef.current?.sourceKind === 'etude') {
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
      void el.play().catch(() => setDecodeError('Playback was blocked by the browser. Press Play again.'));
    } else {
      el.pause();
    }
  }, [mode, ytReady, etudePlaying, stopEtude, playEtudeFrom]);

  const nudge = (delta: number) => {
    seekTo(currentTimeRef.current + delta);
  };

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
  }, [localFileName]);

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
      setYtError('You are offline. YouTube playback needs an internet connection — use Local Video/Audio mode.');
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
      const md = navigator.mediaDevices as MediaDevices & {
        getDisplayMedia?: (constraints: DisplayMediaStreamOptions) => Promise<MediaStream>;
      };
      if (md?.getDisplayMedia) {
        try {
          const display = await md.getDisplayMedia({ audio: true, video: true } as DisplayMediaStreamOptions);
          if (display.getAudioTracks().length > 0) {
            stream = display;
          } else {
            display.getTracks().forEach((tr) => tr.stop());
          }
        } catch {
          stream = null;
        }
      }
      if (!stream) {
        if (!md?.getUserMedia) throw new Error('No capture API available');
        stream = await md.getUserMedia({ audio: true });
      }
    } catch {
      setLiveError('Live capture permission was denied or unavailable. Choose a tab and tick "Share tab audio", or allow microphone access.');
      return;
    }

    const ctx = audioEngine.ensureContext();
    void ctx.resume?.();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 8192;
    analyser.smoothingTimeConstant = 0;
    source.connect(analyser);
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

    const tick = (now: number) => {
      liveRafRef.current = requestAnimationFrame(tick);
      if (now - liveLastTickRef.current < 45) return;
      liveLastTickRef.current = now;
      const currentAnalyser = liveAnalyserRef.current;
      if (!currentAnalyser) return;
      const rel = (now - liveStartRef.current) / 1000;
      currentAnalyser.getFloatTimeDomainData(timeData);
      const pitch = detectPitchNsdf(timeData, ctx.sampleRate, 0.012);
      currentAnalyser.getByteFrequencyData(freqBins);
      const preferFlats = shouldUseFlats(rootPc, scale.isMinorFeel);
      const chroma = analyzeChromagram(freqBins, ctx.sampleRate, 8192, liveSmoothedRef.current, preferFlats);
      liveSmoothedRef.current = chroma.nextChroma;
      if (chroma.match && chroma.match.confidence >= 50) {
        const chord = chroma.match.chord;
        const log = liveChordLogRef.current;
        if (log.length === 0 || log[log.length - 1].chord !== chord) {
          log.push({ chord, start: rel });
          setLiveChord(chord);
        }
      }

      const { stringsMidi: curStrings, capo: curCapo } = stringsRef.current;
      const liveStrings = docRef.current?.stringsMidi ?? curStrings;
      const liveCapo = docRef.current?.capo ?? curCapo;
      let changed = false;

      if (pitch && pitch.clarity >= 0.58) {
        const midiFloat = 69 + 12 * Math.log2(pitch.freq / 440);
        const rounded = Math.round(midiFloat);
        const open = liveOpenRef.current;
        if (!open) {
          const pos = optimizeFretPath([rounded], liveStrings, liveCapo, 24)[0] ?? { stringIndex: 0, fret: 0 };
          liveOpenRef.current = { midi: rounded, start: rel, lastSeen: rel, ...pos };
        } else if (rounded !== open.midi) {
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
          const pos = optimizeFretPath([rounded], liveStrings, liveCapo, 24)[0] ?? { stringIndex: 0, fret: 0 };
          liveOpenRef.current = { midi: rounded, start: rel, lastSeen: rel, ...pos };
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

  /* -------------------------------- Render ------------------------------- */
  const showStage = mode === 'youtube' ? !!ytVideoId || !!ytError : !!localUrl || !!doc;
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
      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer transition ${
        liveListening
          ? 'border-rose-400/60 bg-rose-500/20 text-rose-200'
          : 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
      }`}
      title="Capture tab audio (or microphone) and transcribe live"
    >
      {liveListening ? <Pause className="h-3.5 w-3.5" /> : <Radio className="h-3.5 w-3.5" />}
      {liveListening ? 'Stop Live Transcribe' : 'Live Listen & Auto-Transcribe'}
    </button>
  );

  return (
    <section className="space-y-5">
      {/* ============================ Studio Header ============================ */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#0f1014] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[10px] font-bold tracking-[0.22em] text-amber-400">SOLO CINEMA · v1.2</div>
            <h3 className="font-display text-lg font-bold text-white flex items-center gap-2 mt-0.5">
              <Film className="h-5 w-5 text-amber-400" /> Video & Audio-to-TAB Transcriber
            </h3>
            <p className="text-xs text-zinc-500 mt-1 max-w-2xl">
              Drop any downloaded YouTube tutorial, song video or audio track. FretLab decodes notes, bends,
              vibrato, slides, hammer-ons, fingerings, chords and coaching 100% on-device — or study one of the
              three built-in masterclass etudes on the Karplus-Strong engine.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-zinc-950 p-1">
            <button
              type="button"
              onClick={() => setMode('local')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                mode === 'local' ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Upload className="h-3.5 w-3.5" /> Local Video / Audio
            </button>
            <button
              type="button"
              onClick={() => setMode('youtube')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                mode === 'youtube' ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Link2 className="h-3.5 w-3.5" /> YouTube Study
            </button>
          </div>
        </div>

        {/* Built-in masterclass etudes */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {STUDY_ETUDES.map((etude) => {
            const active = activeEtudeId === etude.id;
            return (
              <button
                key={etude.id}
                type="button"
                onClick={() => loadEtude(etude.id)}
                className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                  active
                    ? 'border-amber-400/60 bg-amber-500/10 shadow-[0_0_22px_-8px_rgba(251,191,36,0.6)]'
                    : 'border-white/[0.07] bg-[#0a0b0e] hover:border-white/[0.16] hover:bg-[#0d0e12]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-bold text-white">{etude.title}</span>
                  <span className="rounded border border-emerald-400/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
                    {etude.tuningLabel}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-zinc-400 leading-snug">{etude.subtitle}</div>
                <div className="mt-2 font-mono text-[10px] text-zinc-500">
                  {etude.bpm} BPM · {etude.notes.length} notes · {etude.phrases.length} phrases
                </div>
                <div className="mt-1.5 flex items-center gap-1 text-[10px] font-semibold text-amber-300">
                  <Sparkles className="h-3 w-3" /> {active ? 'Loaded — press Play' : 'Play with Karplus-Strong'}
                </div>
              </button>
            );
          })}
        </div>

        {/* Mode A — local upload / decode */}
        {mode === 'local' && (
          <div className="space-y-3">
            <div
              className={`rounded-xl border border-dashed p-4 transition ${
                dragOver ? 'border-amber-400/70 bg-amber-500/5' : 'border-white/[0.1] bg-[#0a0b0e]'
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
                    <Film className="h-6 w-6 text-amber-400 shrink-0" />
                  ) : (
                    <FileAudio className="h-6 w-6 text-sky-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">
                      {localFileName || 'Drag & drop a tutorial video or song file here'}
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      {localFileName
                        ? `${localKind === 'video' ? 'Video' : 'Audio'} · ${formatClock(localDuration)}${localDecoded ? ' · audio track decoded' : ''}`
                        : 'MP4, WebM, MOV, MP3, WAV, OGG or M4A — nothing ever leaves your device.'}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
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
                  <button
                    type="button"
                    onClick={() => localInputRef.current?.click()}
                    className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" /> Load Video / Audio
                  </button>
                  <button
                    type="button"
                    onClick={() => void runDecode()}
                    disabled={!localDecoded || decoding}
                    className="flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Decode Notes, TAB, Chords & Coaching
                  </button>
                </div>
              </div>
              {decoding && (
                <div className="mt-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-amber-300 font-mono">
                    <span>Analyzing pitch contour, bends, vibrato & harmony…</span>
                    <span>{Math.round(decodeProgress * 100)}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-[width]"
                      style={{ width: `${Math.max(2, decodeProgress * 100)}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={cancelDecode}
                    className="rounded-md border border-white/[0.1] px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                  >
                    Cancel decode
                  </button>
                </div>
              )}
              {decodeError && (
                <div className="mt-3 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
                  {decodeError}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Mode B — YouTube URL + live capture */}
        {mode === 'youtube' && (
          <div className="space-y-2.5 rounded-xl border border-white/[0.08] bg-[#0a0b0e] p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={ytInput}
                onChange={(e) => setYtInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') loadYouTube();
                }}
                placeholder="Paste youtube.com/watch?v=…, youtu.be/… or youtube.com/shorts/…"
                aria-label="YouTube URL"
                className="flex-1 min-w-[240px] rounded-lg border border-white/[0.1] bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400/50 focus:outline-none"
              />
              <button
                type="button"
                onClick={loadYouTube}
                className="flex items-center gap-1.5 rounded-lg bg-rose-500 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-400 cursor-pointer"
              >
                <Link2 className="h-3.5 w-3.5" /> Load YouTube
              </button>
              {liveButton}
            </div>
            {offline && (
              <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                You are offline. YouTube playback needs an internet connection — use Local Video/Audio mode to
                decode downloaded videos, or play the built-in etudes.
              </div>
            )}
            {ytError && (
              <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                {ytError}
              </div>
            )}
            {ytVideoId && !ytError && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                <span className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-emerald-300">ID {ytVideoId}</span>
                <span>
                  Press Play, then <strong className="text-emerald-300">Live Listen &amp; Auto-Transcribe</strong> and pick
                  this tab with “Share tab audio” so FretLab can listen to the tutorial live. If tab audio is
                  unavailable it falls back to microphone input.
                </span>
              </div>
            )}
            {liveError && (
              <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
                {liveError}
              </div>
            )}
            {liveListening && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
                <span className="flex items-center gap-1.5 font-semibold">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" /> Listening live…
                </span>
                <span className="font-mono">Note: {liveNoteName ?? '—'}</span>
                <span className="font-mono">Chord: {liveChord ?? '—'}</span>
                <span className="font-mono">Captured: {capturedNotes.length}</span>
              </div>
            )}
          </div>
        )}

        {/* Action bar */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.07] pt-3">
          <button
            type="button"
            onClick={sendTabToStudio}
            disabled={!doc || doc.notes.length === 0}
            className="flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-40 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" /> Send TAB → TAB Studio
          </button>
          <button
            type="button"
            onClick={sendChordsToJam}
            disabled={!doc || doc.chords.length === 0}
            className="flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" /> Send Chords → Fretboard &amp; Jam
          </button>
          {onSendToSong && (
            <button
              type="button"
              onClick={sendToSongMaker}
              disabled={!doc || doc.chords.length === 0}
              className="flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-40 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" /> Send Chords → Song Maker
            </button>
          )}
          <span className="mx-1 hidden sm:block h-4 w-px bg-white/[0.08]" />
          <button
            type="button"
            onClick={exportPack}
            disabled={!doc}
            className="flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-zinc-950 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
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
            className="flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-zinc-950 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
          >
            <FileUp className="h-3.5 w-3.5" /> Import Pack
          </button>
          <span className="mx-1 hidden sm:block h-4 w-px bg-white/[0.08]" />
          <button
            type="button"
            onClick={() => setShowRibbon((v) => !v)}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] cursor-pointer ${
              showRibbon ? 'border-amber-400/50 bg-amber-500/10 text-amber-300' : 'border-white/[0.08] text-zinc-400'
            }`}
          >
            <Captions className="h-3.5 w-3.5" /> Ribbon
          </button>
          <button
            type="button"
            onClick={() => setShowFocus((v) => !v)}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] cursor-pointer ${
              showFocus ? 'border-emerald-400/50 bg-emerald-500/10 text-emerald-300' : 'border-white/[0.08] text-zinc-400'
            }`}
          >
            <CircleDot className="h-3.5 w-3.5" /> Focus Box
          </button>
          <button
            type="button"
            onClick={() => setShowFingers((v) => !v)}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] cursor-pointer ${
              showFingers ? 'border-sky-400/50 bg-sky-500/10 text-sky-300' : 'border-white/[0.08] text-zinc-400'
            }`}
          >
            Fingers
          </button>
          <button
            type="button"
            onClick={() => setShowHud((v) => !v)}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] cursor-pointer ${
              showHud ? 'border-violet-400/50 bg-violet-500/10 text-violet-300' : 'border-white/[0.08] text-zinc-400'
            }`}
          >
            {showHud ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />} Mini-TAB HUD
          </button>
          <button
            type="button"
            onClick={() => {
              setAnnotateMode((v) => {
                if (v) setSelectedCalloutId(null);
                return !v;
              });
            }}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] cursor-pointer ${
              annotateMode ? 'border-rose-400/50 bg-rose-500/10 text-rose-300' : 'border-white/[0.08] text-zinc-400'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" /> Annotate
          </button>
          {importError && <span className="text-[11px] text-rose-300">{importError}</span>}
        </div>
      </div>

      {/* ============================ Video Stage ============================== */}
      {showStage && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#0f1014] overflow-hidden">
          <div className="relative w-full bg-black overflow-hidden" style={{ aspectRatio: '16 / 9', maxHeight: 560 }}>
            {/* YouTube iframe mount */}
            {mode === 'youtube' && ytVideoId && !offline && (
              <div className="absolute inset-0 [&>iframe]:h-full [&>iframe]:w-full [&>iframe]:border-0">
                <div ref={ytMountRef} className="absolute inset-0" />
                {!ytReady && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-xs text-zinc-400 pointer-events-none">
                    Loading YouTube player…
                  </div>
                )}
              </div>
            )}

            {/* Local media element (video or audio) */}
            {localUrl && (
              <video
                ref={mediaRef}
                src={localUrl}
                playsInline
                className={`absolute inset-0 h-full w-full bg-black object-contain ${
                  localActiveVisual && localKind === 'video' ? 'block' : 'hidden'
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

            {/* Audio-only local placeholder */}
            {localActiveVisual && localKind === 'audio' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-br from-[#0b1020] via-[#0b0c10] to-[#14100a] px-6">
                <FileAudio className="h-10 w-10 text-sky-400/80 mb-3" />
                <div className="font-display text-xl font-bold text-white text-center break-all">{localFileName}</div>
                <div className="mt-1 text-[11px] text-zinc-500 font-mono">Audio study track · {formatClock(localDuration)}</div>
              </div>
            )}

            {/* Etude / decoded no-video cinematic stage */}
            {mode !== 'youtube' && (!localUrl || isEtudeDoc) && doc && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-br from-[#171208] via-[#0b0c10] to-[#081714] px-6">
                <div className="text-[10px] font-bold tracking-[0.25em] text-amber-400/80">
                  {isEtudeDoc ? 'MASTERCLASS ETUDE · KARPLUS-STRONG GUITAR ENGINE' : 'SOLO CINEMA STUDY STAGE'}
                </div>
                <div className="mt-2 font-display text-2xl sm:text-4xl font-black text-amber-100 text-center">
                  {doc.title}
                </div>
                <div className="mt-1 text-xs text-zinc-400 text-center">{doc.subtitle ?? doc.keyName}</div>
                <div className="mt-5 flex items-end gap-1 h-12">
                  {Array.from({ length: 28 }, (_, i) => {
                    const h = 6 + Math.abs(Math.sin(currentTime * 4.2 + i * 0.65)) * 34;
                    return (
                      <span
                        key={i}
                        className="w-1.5 rounded-full bg-gradient-to-t from-amber-500/60 to-amber-300"
                        style={{ height: `${h.toFixed(1)}px`, opacity: isPlaying ? 0.9 : 0.35 }}
                      />
                    );
                  })}
                </div>
                <div className="mt-3 font-mono text-[10px] text-zinc-500">
                  {doc.tuningLabel} tuning · {doc.bpm} BPM · {doc.notes.length} notes
                </div>
              </div>
            )}

            {mode === 'local' && !localUrl && !doc && (
              <div className="absolute inset-0 flex items-center justify-center text-xs text-zinc-500">
                Load a local video / audio file above to open the cinema stage.
              </div>
            )}

            {/* Callout pins */}
            {showStage && callouts.length > 0 && (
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
                      <span className={`block h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.95)] ${selected ? 'ring-2 ring-rose-400' : ''}`} />
                      <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width="1" height="1" aria-hidden="true">
                        <line x1="0" y1="0" x2="22" y2="-30" stroke="#fbbf24" strokeWidth="1.2" opacity="0.85" />
                      </svg>
                      <div
                        className={`absolute left-[20px] top-[-52px] max-w-[210px] rounded-md border px-2 py-1 text-[11px] leading-snug shadow-xl ${
                          selected
                            ? 'border-rose-400 bg-[#1a0c10]/95 text-rose-100'
                            : 'border-amber-400/50 bg-[#0b0c10]/95 text-zinc-100'
                        }`}
                      >
                        {c.text || 'Coaching note'}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Annotation click layer */}
            {annotateMode && (
              <div
                className="absolute inset-0 z-20 cursor-crosshair"
                style={{ background: 'rgba(251,191,36,0.03)' }}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const xPct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
                  const yPct = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
                  addCalloutAt(xPct, yPct);
                }}
              >
                <div className="absolute left-2 top-2 rounded-md border border-rose-400/50 bg-black/80 px-2 py-1 text-[10px] font-semibold text-rose-200 pointer-events-none">
                  ANNOTATE MODE · click the frame to drop a callout pin · click a pin to edit
                </div>
              </div>
            )}

            {/* Floating Corner Mini-TAB HUD */}
            {showHud && (
              <div className="pointer-events-none absolute bottom-2 right-2 z-40 max-w-[62%] rounded-xl border border-white/15 bg-black/70 px-2.5 py-1.5 backdrop-blur-md shadow-2xl">
                <div className="flex items-center gap-2 font-mono text-[10px]">
                  <span className="font-bold text-amber-300">{hudChord}</span>
                  {hudNextChord && hudNextChord !== hudChord && (
                    <span className="text-zinc-400">→ {hudNextChord}</span>
                  )}
                  <span className="text-zinc-500">{formatClock(currentTime)}</span>
                  {liveListening && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />}
                </div>
                <div className="mt-1 flex items-center gap-1 overflow-hidden">
                  {hudNotes.length === 0 ? (
                    <span className="font-mono text-[10px] text-zinc-600">— TAB —</span>
                  ) : (
                    hudNotes.map((n, idx) => {
                      const next = hudNotes[idx + 1] ?? null;
                      const active = activeNote?.id === n.id;
                      return (
                        <span
                          key={n.id}
                          className={`rounded px-1 py-0.5 font-mono text-[10px] font-bold ${
                            active
                              ? 'bg-amber-400 text-zinc-950 shadow-[0_0_10px_rgba(251,191,36,0.8)]'
                              : 'bg-zinc-900/90 text-zinc-200 border border-white/[0.12]'
                          }`}
                        >
                          {formatTabToken(n, next)}
                        </span>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Live badge */}
            {liveListening && (
              <div className="absolute left-2 bottom-2 z-40 flex items-center gap-1.5 rounded-full border border-rose-400/50 bg-black/75 px-2.5 py-1 font-mono text-[10px] font-bold text-rose-200 backdrop-blur">
                <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" /> LIVE TRANSCRIBE
              </div>
            )}
          </div>

          {/* Transport bar */}
          <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.07] bg-[#0a0b0e] px-3.5 py-2.5">
            <button
              type="button"
              onClick={togglePlay}
              className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
                isPlaying ? 'bg-rose-500 text-white hover:bg-rose-400' : 'bg-amber-400 text-zinc-950 hover:bg-amber-300'
              }`}
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
              {isPlaying ? 'Pause' : 'Play'}
            </button>
            <button
              type="button"
              onClick={() => nudge(-0.5)}
              className="rounded-lg border border-white/[0.1] px-2 py-1.5 font-mono text-[11px] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
              title="Nudge back 0.5s"
            >
              −0.5s
            </button>
            <button
              type="button"
              onClick={() => nudge(0.5)}
              className="rounded-lg border border-white/[0.1] px-2 py-1.5 font-mono text-[11px] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
              title="Nudge forward 0.5s"
            >
              +0.5s
            </button>

            <div className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-zinc-950 px-2 py-1.5">
              <Gauge className="h-3.5 w-3.5 text-zinc-400" />
              <select
                aria-label="Playback speed"
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="bg-transparent font-mono text-[11px] text-zinc-200 focus:outline-none cursor-pointer"
              >
                {SPEEDS.map((s) => (
                  <option key={s} value={s} className="bg-zinc-950">
                    {s}×
                  </option>
                ))}
              </select>
              <span className="hidden sm:inline text-[9px] text-zinc-600">pitch locked</span>
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-2 py-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setLoopPoint('a')}
                className="rounded bg-zinc-900 px-2 py-0.5 font-mono font-bold text-amber-300 hover:bg-zinc-800 cursor-pointer"
                title="Set loop start (A)"
              >
                A {loopA !== null ? formatClock(loopA) : '—'}
              </button>
              <button
                type="button"
                onClick={() => setLoopPoint('b')}
                className="rounded bg-zinc-900 px-2 py-0.5 font-mono font-bold text-sky-300 hover:bg-zinc-800 cursor-pointer"
                title="Set loop end (B)"
              >
                B {loopB !== null ? formatClock(loopB) : '—'}
              </button>
              <button
                type="button"
                onClick={() => setLoopOn((v) => !v)}
                className={`flex items-center gap-1 rounded px-2 py-0.5 font-semibold cursor-pointer ${
                  loopOn ? 'bg-emerald-500/20 text-emerald-300' : 'text-zinc-400 hover:text-white'
                }`}
                title="Toggle A–B loop"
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
                  className="rounded px-1 py-0.5 text-zinc-500 hover:text-white cursor-pointer"
                  title="Clear A–B loop"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="ml-auto flex items-center gap-3 font-mono text-[11px] text-zinc-400">
              <span className="text-amber-300">{formatClock(currentTime)}</span>
              <span className="text-zinc-600">/ {formatClock(transportDuration)}</span>
              <button
                type="button"
                onClick={() => seekTo(0)}
                className="rounded p-1 text-zinc-400 hover:text-white cursor-pointer"
                title="Back to start"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              {/* Scrub slider */}
              <input
                type="range"
                aria-label="Seek"
                min={0}
                max={Math.max(0.1, transportDuration)}
                step={0.01}
                value={Math.min(currentTime, transportDuration || 0.1)}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="w-24 sm:w-40 accent-amber-400"
              />
            </div>
            {mode === 'youtube' && liveButton}
          </div>

          {/* Selected callout editor */}
          {selectedCalloutEditorOpen && activeCallout && (
            <div className="border-t border-white/[0.07] bg-[#0d0e12] px-3.5 py-3">
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex-1 min-w-[200px] text-[11px] text-zinc-400">
                  <span className="block text-[10px] font-semibold tracking-wider text-zinc-500">CALLOUT TEXT</span>
                  <input
                    value={activeCallout.text}
                    onChange={(e) => updateCallout(activeCallout.id, { text: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-white/[0.1] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-400/60 focus:outline-none"
                  />
                </label>
                <label className="text-[11px] text-zinc-400">
                  <span className="block text-[10px] font-semibold tracking-wider text-zinc-500">START (s)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    max={activeCallout.endSec}
                    value={Number(activeCallout.startSec.toFixed(2))}
                    onChange={(e) => updateCallout(activeCallout.id, { startSec: Math.max(0, Number(e.target.value) || 0) })}
                    className="mt-1 w-20 rounded-lg border border-white/[0.1] bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:outline-none"
                  />
                </label>
                <label className="text-[11px] text-zinc-400">
                  <span className="block text-[10px] font-semibold tracking-wider text-zinc-500">END (s)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={activeCallout.startSec}
                    value={Number(activeCallout.endSec.toFixed(2))}
                    onChange={(e) => updateCallout(activeCallout.id, { endSec: Math.max(activeCallout.startSec, Number(e.target.value) || activeCallout.startSec) })}
                    className="mt-1 w-20 rounded-lg border border-white/[0.1] bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:outline-none"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => deleteCallout(activeCallout.id)}
                  className="rounded-lg border border-rose-400/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                >
                  Delete pin
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ====================== Study workspace ============================== */}
      {(doc || liveListening) && (
        <>
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-4 items-start">
            {doc && (
              <CoachingCard
                doc={doc}
                currentTime={currentTime}
                activePhrase={activePhrase}
                activeNote={activeNote}
                nextChord={nextChordLabel}
                onEditCoaching={handleEditCoaching}
              />
            )}
            {showFocus && (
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
          </div>

          {showRibbon && (sortedNotes.length > 0 || doc) && (
            <ScrollingTabRibbon
              notes={sortedNotes}
              chords={liveListening ? [] : doc?.chords ?? []}
              stringsMidi={doc?.stringsMidi ?? stringsMidi}
              capo={doc?.capo ?? capo}
              currentTime={currentTime}
              durationSec={ribbonDuration}
              tuningLabel={doc?.tuningLabel ?? shortTuningLabel(selectedTuningId)}
              boxLabel={activePhrase?.boxLabel}
              title={liveListening ? 'Live Capture' : doc?.title}
              showFingers={showFingers}
              editable={!liveListening && !!doc && doc.notes.length > 0}
              onEditNote={handleEditNote}
              onSeek={seekTo}
            />
          )}
        </>
      )}
    </section>
  );
};

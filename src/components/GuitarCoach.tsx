import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Camera,
  Check,
  ChevronRight,
  Copy,
  FileUp,
  Pause,
  Play,
  RefreshCw,
  Send,
  Square,
} from 'lucide-react';
import { audioEngine } from '../engine/audioEngine';
import { MIC_DSP, computeCalibratedGate, createGuitarMicAnalyser } from '../engine/audioDsp';
import { MicGateMeter } from './MicGateMeter';
import { shortTuningLabel } from '../engine/coaching';
import type { StudyDocument, StudyNote } from '../engine/studyTypes';
import {
  COACH_PLAN_STORAGE_KEY,
  auditedToStudyNotes,
  auditGuitarTake,
  buildSevenDayPlan,
  computeTakeDelta,
  formatAuditAsciiTab,
  parsePracticePlan,
  recordCleanRep,
  serializePracticePlan,
  type PracticePlan,
  type TechniqueAudit,
} from '../engine/techniqueAudit';
import { LessonOverlay } from './LessonOverlay';

export interface GuitarCoachProps {
  stringsMidi: number[];
  capo: number;
  selectedTuningId: string;
  rootPc: number;
  doc: StudyDocument | null;
  onSendTabToStudio: (notes: StudyNote[], stringsMidi: number[], title: string) => void;
  onPracticeLoop?: (startSec: number, endSec: number, bpm: number) => void;
  onAuditChange?: (audit: TechniqueAudit | null) => void;
}

const ACCEPT_TAKE = '.mp4,.mov,.webm,.wav,.m4a,.mp3,video/*,audio/*';
const YELLOW = '#facc15';

const PHASES = [
  { n: 1, label: 'Setup & Take' },
  { n: 2, label: 'Transcription' },
  { n: 3, label: 'Top 5 Fixes' },
  { n: 4, label: '7-Day Plan' },
  { n: 5, label: 'Lesson Overlay' },
] as const;

function fmtClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function signed(v: number, digits = 0): string {
  const r = Number(v.toFixed(digits));
  return r > 0 ? `+${r}` : `${r}`;
}

export const GuitarCoach: React.FC<GuitarCoachProps> = ({
  stringsMidi,
  capo,
  selectedTuningId,
  doc,
  onSendTabToStudio,
  onPracticeLoop,
  onAuditChange,
}) => {
  const [phase, setPhase] = useState<number>(1);
  const [bpm, setBpm] = useState<number>(() => Math.max(40, Math.min(240, Math.round(doc?.bpm ?? 100))));
  const [useReference, setUseReference] = useState<boolean>(() => Boolean(doc));

  // Take + audit state
  const [takeUrl, setTakeUrl] = useState<string | null>(null);
  const [takeName, setTakeName] = useState('');
  const [takeDuration, setTakeDuration] = useState(0);
  const [audit, setAudit] = useState<TechniqueAudit | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [auditProgress, setAuditProgress] = useState(0);
  const [error, setError] = useState('');

  // Day 7 comparison upload
  const [day7Audit, setDay7Audit] = useState<TechniqueAudit | null>(null);
  const [day7Busy, setDay7Busy] = useState(false);
  const [day7Name, setDay7Name] = useState('');

  // Plan (persisted in localStorage under `fretlab_coach_plan`)
  const [plan, setPlan] = useState<PracticePlan | null>(() => {
    try {
      const raw = globalThis.localStorage?.getItem(COACH_PLAN_STORAGE_KEY);
      return raw ? parsePracticePlan(raw) : null;
    } catch {
      return null;
    }
  });

  // Recording + mic check
  const [recording, setRecording] = useState(false);
  const [countInLeft, setCountInLeft] = useState<number | null>(null);
  const [countInOn, setCountInOn] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [micChecking, setMicChecking] = useState(false);
  const [micCalibrating, setMicCalibrating] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micFloor, setMicFloor] = useState<number | null>(null);
  const [micGate, setMicGate] = useState<number | null>(null);
  const [micClip, setMicClip] = useState(false);

  // Phase 2 / 5 UI
  const [copied, setCopied] = useState(false);
  const [showOverlay, setShowOverlay] = useState(true);
  const [loopRange, setLoopRange] = useState<{ a: number; b: number } | null>(null);
  const [pendingSeek, setPendingSeek] = useState<number | null>(null);
  const [takeTime, setTakeTime] = useState(0);
  const [takePlaying, setTakePlaying] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const day7InputRef = useRef<HTMLInputElement | null>(null);
  const previewRef = useRef<HTMLVideoElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const takeUrlRef = useRef<string | null>(null);

  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micRafRef = useRef<number | null>(null);
  const micGenRef = useRef(0);
  const micCalRef = useRef<number[]>([]);
  const micStartRef = useRef(0);

  const recStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recStartRef = useRef<number | null>(null);
  const countInTimersRef = useRef<number[]>([]);
  const cancelCountInRef = useRef(false);

  /* --------------------------- Persistence ------------------------------- */
  useEffect(() => {
    if (!plan) return;
    try {
      globalThis.localStorage?.setItem(COACH_PLAN_STORAGE_KEY, serializePracticePlan(plan));
    } catch {
      // Ignore quota / storage denial.
    }
  }, [plan]);

  useEffect(() => {
    onAuditChange?.(audit);
  }, [audit, onAuditChange]);

  /* --------------------------- Mic check meter --------------------------- */
  const stopMicCheck = useCallback(() => {
    micGenRef.current += 1;
    if (micRafRef.current !== null) {
      cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    }
    micStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    micStreamRef.current = null;
    try {
      void micCtxRef.current?.close();
    } catch {
      // Ignore close errors.
    }
    micCtxRef.current = null;
    setMicChecking(false);
    setMicCalibrating(false);
    setMicLevel(0);
    setMicClip(false);
  }, []);

  const startMicCheck = useCallback(async () => {
    setError('');
    stopMicCheck();
    const generation = micGenRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      if (generation !== micGenRef.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      void ctx.resume?.();
      const source = ctx.createMediaStreamSource(stream);
      // Shared guitar-mic band-pass: highpass 82 Hz (Q 1.0) -> lowpass 1350 Hz (Q 0.8)
      const { analyser } = createGuitarMicAnalyser(ctx, source, 2048, 0.2);
      micStreamRef.current = stream;
      micCtxRef.current = ctx;
      micCalRef.current = [];
      micStartRef.current = performance.now();
      setMicChecking(true);
      setMicCalibrating(true);
      setMicFloor(null);
      setMicGate(null);

      const data = new Float32Array(analyser.fftSize);
      let calibrated = false;
      const tick = () => {
        micRafRef.current = requestAnimationFrame(tick);
        analyser.getFloatTimeDomainData(data);
        let sum = 0;
        let peak = 0;
        for (let i = 0; i < data.length; i++) {
          const v = data[i];
          sum += v * v;
          if (Math.abs(v) > peak) peak = Math.abs(v);
        }
        const rms = Math.sqrt(sum / data.length);
        setMicLevel(Math.min(1, rms / 0.35));
        setMicClip(peak > 0.98);
        const since = (performance.now() - micStartRef.current) / 1000;
        if (since < MIC_DSP.calibrationMs / 1000) {
          micCalRef.current.push(rms);
        } else if (!calibrated) {
          calibrated = true;
          const sorted = [...micCalRef.current].sort((a, b) => a - b);
          const floor = sorted[Math.floor(sorted.length / 2)] ?? 0;
          setMicFloor(floor);
          setMicGate(computeCalibratedGate(floor));
          setMicCalibrating(false);
        }
      };
      micRafRef.current = requestAnimationFrame(tick);
    } catch {
      setError('Microphone permission was denied or unavailable. Allow microphone access to run the live check.');
    }
  }, [stopMicCheck]);

  /* ----------------------------- Auditing -------------------------------- */
  const runAudit = useCallback(
    async (buffer: AudioBuffer, name: string, target: 'main' | 'day7') => {
      const reference = useReference && doc ? doc : null;
      const setBusy = target === 'main' ? setAuditing : setDay7Busy;
      setBusy(true);
      setError('');
      try {
        const result = await auditGuitarTake(buffer, {
          title: name,
          bpm,
          reference,
          stringsMidi: doc?.stringsMidi ?? stringsMidi,
          capo: doc?.capo ?? capo,
          tuningLabel: doc?.tuningLabel ?? shortTuningLabel(selectedTuningId),
          onProgress: (p) => {
            if (target === 'main') setAuditProgress(p);
          },
        });
        if (target === 'main') {
          setAudit(result);
          setAuditProgress(1);
          setLoopRange(null);
          setDay7Audit(null);
          setDay7Name('');
          setPlan(buildSevenDayPlan(result));
          setPhase(2);
        } else {
          setDay7Audit(result);
          setDay7Name(name);
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setError(err instanceof Error ? err.message : 'Could not analyze this take.');
        }
      } finally {
        setBusy(false);
      }
    },
    [bpm, capo, doc, selectedTuningId, stringsMidi, useReference],
  );

  const decodeBlobAndAudit = useCallback(
    async (blob: Blob, name: string, target: 'main' | 'day7') => {
      try {
        const ctx = audioEngine.ensureContext();
        const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
        if (target === 'main') setTakeDuration(buffer.duration);
        await runAudit(buffer, name, target);
      } catch {
        setError(
          'Could not decode audio from this take. Use a .webm, .wav, .mp4 or .mov file with a clear audio track.',
        );
        if (target === 'day7') setDay7Busy(false);
      }
    },
    [runAudit],
  );

  const handleTakeFile = useCallback(
    (file: File, target: 'main' | 'day7') => {
      const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm|mkv)$/i.test(file.name);
      const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Coach Take';
      if (target === 'main') {
        if (takeUrlRef.current) URL.revokeObjectURL(takeUrlRef.current);
        const url = URL.createObjectURL(file);
        takeUrlRef.current = url;
        setTakeUrl(url);
        setTakeName(cleanName);
        setLoopRange(null);
        setDay7Audit(null);
        setDay7Name('');
        setTakeTime(0);
        if (!isVideo) setTakeDuration(0);
      }
      void decodeBlobAndAudit(file, cleanName, target);
    },
    [decodeBlobAndAudit],
  );

  /* ----------------------------- Recording ------------------------------- */
  const stopStreamTracks = (stream: MediaStream | null) => {
    stream?.getTracks().forEach((tr) => tr.stop());
  };

  const clearCountInTimers = () => {
    for (const id of countInTimersRef.current) window.clearTimeout(id);
    countInTimersRef.current = [];
  };

  const startRecorder = useCallback(
    (stream: MediaStream) => {
      const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) =>
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m),
      );
      let recorder: MediaRecorder;
      try {
        recorder = mime ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 3_500_000 }) : new MediaRecorder(stream);
      } catch {
        recorder = new MediaRecorder(stream);
      }
      recChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stopStreamTracks(stream);
        recStreamRef.current = null;
        const blob = new Blob(recChunksRef.current, { type: 'video/webm' });
        recChunksRef.current = [];
        recStartRef.current = null;
        setRecording(false);
        if (blob.size === 0) {
          setError('Recording was empty. Check webcam and microphone permissions and try again.');
          return;
        }
        if (takeUrlRef.current) URL.revokeObjectURL(takeUrlRef.current);
        const url = URL.createObjectURL(blob);
        takeUrlRef.current = url;
        setTakeUrl(url);
        setTakeName('Webcam Take');
        setLoopRange(null);
        setDay7Audit(null);
        setDay7Name('');
        setTakeTime(0);
        void decodeBlobAndAudit(blob, 'Webcam Take', 'main');
      };
      recorderRef.current = recorder;
      recorder.start(200);
      recStartRef.current = performance.now();
      setElapsed(0);
    },
    [decodeBlobAndAudit],
  );

  const stopRecording = useCallback(() => {
    if (countInLeft !== null) {
      cancelCountInRef.current = true;
      clearCountInTimers();
      setCountInLeft(null);
      setRecording(false);
      stopStreamTracks(recStreamRef.current);
      recStreamRef.current = null;
      return;
    }
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        setRecording(false);
      }
    } else {
      setRecording(false);
      stopStreamTracks(recStreamRef.current);
      recStreamRef.current = null;
    }
  }, [countInLeft]);

  const startRecording = useCallback(async () => {
    setError('');
    stopMicCheck();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      recStreamRef.current = stream;
      if (previewRef.current) previewRef.current.srcObject = stream;
      setRecording(true);
      cancelCountInRef.current = false;
      const beats = countInOn ? 4 : 0;
      if (beats === 0) {
        startRecorder(stream);
        return;
      }
      const beatSec = 60 / Math.max(30, bpm);
      setCountInLeft(beats);
      try {
        const ctx = audioEngine.ensureContext();
        void ctx.resume?.();
        for (let i = 0; i < beats; i++) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.frequency.value = i === 0 ? 1250 : 950;
          gain.gain.setValueAtTime(0.0001, ctx.currentTime + i * beatSec);
          gain.gain.exponentialRampToValueAtTime(0.16, ctx.currentTime + i * beatSec + 0.005);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * beatSec + 0.07);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(ctx.currentTime + i * beatSec);
          osc.stop(ctx.currentTime + i * beatSec + 0.08);
        }
      } catch {
        // Count-in click is optional.
      }
      for (let i = 1; i <= beats; i++) {
        const id = window.setTimeout(() => {
          if (cancelCountInRef.current) return;
          if (i < beats) {
            setCountInLeft(beats - i);
          } else {
            setCountInLeft(null);
            if (!cancelCountInRef.current) startRecorder(stream);
          }
        }, Math.round(i * beatSec * 1000));
        countInTimersRef.current.push(id);
      }
    } catch {
      setError('Webcam/microphone permission was denied or unavailable. Allow access, or upload a take instead.');
      setRecording(false);
      stopStreamTracks(recStreamRef.current);
      recStreamRef.current = null;
    }
  }, [bpm, countInOn, startRecorder, stopMicCheck]);

  /* --------------------------- Elapsed timer ----------------------------- */
  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => {
      if (recStartRef.current !== null) setElapsed((performance.now() - recStartRef.current) / 1000);
    }, 100);
    return () => window.clearInterval(id);
  }, [recording]);

  /* ------------------------- Phase 5 playback loop ----------------------- */
  useEffect(() => {
    if (phase !== 5 || !takeUrl) return;
    let raf = 0;
    let lastUi = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const el = videoRef.current;
      if (!el) return;
      if (loopRange && el.currentTime >= loopRange.b) {
        try {
          el.currentTime = loopRange.a;
        } catch {
          // Ignore seek errors.
        }
      }
      const now = performance.now();
      if (now - lastUi > 30) {
        lastUi = now;
        setTakeTime(el.currentTime);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase, takeUrl, loopRange]);

  useEffect(() => {
    if (phase !== 5 || pendingSeek === null) return;
    const id = window.setTimeout(() => {
      const el = videoRef.current;
      if (!el) return;
      try {
        el.currentTime = Math.max(0, pendingSeek - 1.5);
        void el.play().catch(() => undefined);
      } catch {
        // Ignore seek errors.
      }
      setPendingSeek(null);
    }, 60);
    return () => window.clearTimeout(id);
  }, [phase, pendingSeek, takeUrl]);

  const takeGetTime = useCallback(() => videoRef.current?.currentTime ?? 0, []);
  const takeGetVideoEl = useCallback(() => videoRef.current, []);

  const toggleTakePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => undefined);
    else el.pause();
  };

  /* ----------------------------- Cleanup --------------------------------- */
  useEffect(() => {
    return () => {
      stopMicCheck();
      clearCountInTimers();
      cancelCountInRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // Ignore stop errors during unmount.
        }
      }
      recStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      recStreamRef.current = null;
      if (takeUrlRef.current) URL.revokeObjectURL(takeUrlRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* --------------------------- Derived values ---------------------------- */
  const useRefActive = useReference && Boolean(doc);
  const referenceLabel = useRefActive && doc ? doc.title : 'Freestyle (BPM grid)';

  const auditNotes = useMemo(() => (audit ? auditedToStudyNotes(audit) : []), [audit]);
  const asciiTab = useMemo(
    () => (audit ? formatAuditAsciiTab(audit.notes, audit.bpm, audit.title) : ''),
    [audit],
  );
  const delta = useMemo(() => (audit && day7Audit ? computeTakeDelta(audit, day7Audit) : null), [audit, day7Audit]);
  const lowById = useMemo(
    () => new Map((audit?.lowConfidence ?? []).map((l) => [l.noteId, l])),
    [audit],
  );

  const copyTab = () => {
    if (!asciiTab) return;
    void navigator.clipboard
      ?.writeText(asciiTab)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => setError('Clipboard is blocked. Select the TAB text and copy it manually.'));
  };

  const sendToTabStudio = () => {
    if (!audit) return;
    onSendTabToStudio(auditedToStudyNotes(audit), audit.stringsMidi, audit.title);
  };

  const loadDayLoop = (day: PracticePlan['day7']) => {
    onPracticeLoop?.(day.loopStartSec, day.loopEndSec, day.currentBpm);
  };

  const jumpToIssue = (timestampSec: number) => {
    const a = Math.max(0, round1(timestampSec - 1.5));
    const b = Math.min(takeDuration > 0 ? takeDuration : timestampSec + 1.5, round1(timestampSec + 1.5));
    setLoopRange({ a, b });
    setPendingSeek(timestampSec);
    setPhase(5);
  };

  const handleCleanRep = (dayNumber: number) => {
    setPlan((prev) => (prev ? recordCleanRep(prev, dayNumber) : prev));
  };

  const totalBars = audit ? (plan?.totalBars ?? 0) : 0;

  /* -------------------------------- Render ------------------------------- */
  return (
    <section className="space-y-4">
      {/* 5-Phase Stepper */}
      <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] px-3 py-2.5 flex flex-wrap items-center gap-2">
        {PHASES.map((p) => {
          const active = phase === p.n;
          const locked = (p.n === 2 || p.n === 3 || p.n === 4 || p.n === 5) && !audit;
          return (
            <button
              key={p.n}
              type="button"
              onClick={() => setPhase(p.n)}
              className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                active
                  ? 'border-[#facc15]/70 bg-[#facc15]/10 text-[#facc15]'
                  : locked
                    ? 'border-white/[0.05] bg-[#0c0e13] text-[#64748b] hover:text-[#9ca3af]'
                    : 'border-white/[0.07] bg-[#171a23] text-[#9ca3af] hover:text-[#f4f4f6]'
              }`}
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10px] font-bold ${
                  active ? 'bg-[#facc15] text-[#08090c]' : 'bg-white/[0.08] text-[#9ca3af]'
                }`}
              >
                {p.n}
              </span>
              {p.label}
              {p.n < PHASES.length && <ChevronRight className="h-3 w-3 text-[#475569]" />}
            </button>
          );
        })}
        <span className="ml-auto font-mono text-[11px] text-[#64748b] tabular-nums">
          {bpm} BPM · {referenceLabel}
        </span>
      </div>

      {error && (
        <div className="rounded-[14px] border border-rose-400/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* ============================ PHASE 1 ============================== */}
      {phase === 1 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] p-4 space-y-3">
            <h3 className="font-editorial text-lg text-[#f4f4f6]">Pre-Recording Setup &amp; Live Check</h3>
            <ol className="space-y-1.5 text-xs text-[#cbd5e1] list-decimal list-inside">
              <li>Place the camera 2.5–3 ft away at fret height so the full neck and picking hand are in frame.</li>
              <li>Use front lighting — face a lamp or window, never light the guitar from behind.</li>
              <li>Set the guitar-to-backing audio balance to 3:1 (dry guitar clearly louder than the track).</li>
              <li>Frame the full neck plus the picking hand; keep the phone or webcam steady.</li>
              <li>Tune up, lock the BPM, and confirm the riff/song below before recording.</li>
            </ol>

            <div className="rounded-xl border border-white/[0.07] bg-[#08090c] p-3 space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#facc15]">Confirmation Bar</div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="text-[#9ca3af]">
                  Tuning: <span className="text-[#f4f4f6]">{doc?.tuningLabel ?? shortTuningLabel(selectedTuningId)}</span>
                </span>
                <label className="flex items-center gap-1.5 text-[#9ca3af]">
                  BPM
                  <input
                    type="number"
                    min={40}
                    max={240}
                    value={bpm}
                    onChange={(e) => setBpm(Math.max(40, Math.min(240, Math.round(Number(e.target.value) || 100))))}
                    className="w-16 rounded-md border border-white/[0.07] bg-[#171a23] px-2 py-1 font-mono text-xs text-[#f4f4f6] tabular-nums focus:border-[#facc15]/50 focus:outline-none"
                  />
                </label>
                {doc && (
                  <button
                    type="button"
                    onClick={() => setUseReference((v) => !v)}
                    className={`rounded-md border px-2 py-1 text-[11px] cursor-pointer transition ${
                      useReference
                        ? 'border-[#facc15]/50 bg-[#facc15]/10 text-[#facc15]'
                        : 'border-white/[0.07] bg-[#171a23] text-[#9ca3af]'
                    }`}
                    title="Align the take to the loaded riff/song notes, or analyze on a freestyle BPM grid"
                  >
                    Riff/Song: {useReference ? doc.title : 'Freestyle grid'}
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.07] bg-[#08090c] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#facc15]">
                  <Activity className="h-3.5 w-3.5" /> Live Mic Noise-Floor &amp; Clip Meter
                </div>
                <button
                  type="button"
                  onClick={() => (micChecking ? stopMicCheck() : void startMicCheck())}
                  disabled={recording}
                  className="rounded-lg border border-white/[0.07] bg-[#171a23] px-2.5 py-1 text-[11px] font-medium text-[#f4f4f6] hover:bg-[#1e222e] disabled:opacity-40 cursor-pointer"
                >
                  {micChecking ? 'Stop Mic Check' : 'Start Mic Check'}
                </button>
              </div>
              <MicGateMeter
                level={micLevel * 0.35}
                gate={micGate ?? MIC_DSP.minGate}
                onChangeGate={(next) => setMicGate(next)}
                maxLevel={0.35}
                minGate={0.02}
                maxGate={0.2}
                calibrating={micCalibrating}
                disabled={!micChecking}
              />
              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#9ca3af] tabular-nums">
                <span>
                  Noise floor:{' '}
                  <span className="text-[#f4f4f6]">{micFloor !== null ? micFloor.toFixed(3) : micCalibrating ? 'calibrating…' : '—'}</span>
                </span>
                <span>
                  Gate: <span className="text-[#f4f4f6]">{micGate !== null ? micGate.toFixed(3) : '—'}</span>
                </span>
                <span className={micClip ? 'text-rose-300 font-semibold' : ''}>{micClip ? 'CLIP!' : 'No clip'}</span>
              </div>
            </div>
          </div>

          <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] p-4 space-y-3">
            <h3 className="font-editorial text-lg text-[#f4f4f6]">Capture Your Take</h3>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => (recording ? stopRecording() : void startRecording())}
                disabled={auditing}
                className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer transition disabled:opacity-50 ${
                  recording ? 'bg-rose-500 text-white hover:bg-rose-400' : 'bg-[#facc15] text-[#08090c] hover:bg-yellow-300'
                }`}
              >
                {recording ? <Square className="h-3.5 w-3.5 fill-current" /> : <Camera className="h-3.5 w-3.5" />}
                {recording ? `Stop Recording${countInLeft !== null ? ` (count-in ${countInLeft})` : ` · ${fmtClock(elapsed)}`}` : 'Record Take Now (Webcam + Mic)'}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={recording || auditing}
                className="flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#171a23] px-3.5 py-2 text-xs font-medium text-[#f4f4f6] hover:bg-[#1e222e] disabled:opacity-40 cursor-pointer"
              >
                <FileUp className="h-3.5 w-3.5 text-[#facc15]" /> Upload Take (Phone .mp4/.mov/.webm/.wav)
              </button>
              <label className="flex items-center gap-1.5 text-[11px] text-[#9ca3af]">
                <input
                  type="checkbox"
                  checked={countInOn}
                  onChange={(e) => setCountInOn(e.target.checked)}
                  className="accent-[#facc15]"
                />
                4-beat metronome count-in
              </label>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPT_TAKE}
              className="hidden"
              aria-label="Upload guitar take"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleTakeFile(file, 'main');
                e.target.value = '';
              }}
            />

            {recording && (
              <div className="relative overflow-hidden rounded-xl border border-white/[0.07] bg-black" style={{ aspectRatio: '16 / 9' }}>
                <video
                  ref={(el) => {
                    previewRef.current = el;
                    if (el && recStreamRef.current) el.srcObject = recStreamRef.current;
                  }}
                  muted
                  playsInline
                  autoPlay
                  className="h-full w-full object-cover"
                />
                <div className="absolute left-2 top-2 flex items-center gap-1.5 rounded-full border border-white/30 bg-black/70 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                  REC {fmtClock(elapsed)}
                </div>
                {countInLeft !== null && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/50 font-mono text-6xl font-bold text-[#facc15]">
                    {countInLeft}
                  </div>
                )}
              </div>
            )}

            {auditing && (
              <div className="rounded-xl border border-white/[0.07] bg-[#08090c] p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-[#9ca3af]">
                  <span className="flex items-center gap-1.5">
                    <RefreshCw className="h-3 w-3 animate-spin text-[#facc15]" /> Real DSP audit running…
                  </span>
                  <span className="font-mono tabular-nums">{Math.round(auditProgress * 100)}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#171a23]">
                  <div className="h-full rounded-full" style={{ width: `${Math.round(auditProgress * 100)}%`, background: YELLOW }} />
                </div>
              </div>
            )}

            {audit && takeName && !auditing && (
              <div className="rounded-xl border border-[#facc15]/35 bg-[#facc15]/[0.06] p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#f4f4f6]">{takeName}</div>
                    <div className="font-mono text-[11px] text-[#9ca3af] tabular-nums">
                      {audit.summary.noteCount} notes · {fmtClock(audit.durationSec)} · {audit.bpm} BPM
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPhase(2)}
                    className="flex items-center gap-1 rounded-lg bg-[#facc15] px-3 py-1.5 text-xs font-semibold text-[#08090c] hover:bg-yellow-300 cursor-pointer"
                  >
                    View Transcription <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-2 font-mono text-[11px] text-[#cbd5e1] tabular-nums">
                  <span>Timing tightness {audit.summary.timingTightnessPct}%</span>
                  <span>· Pitch/Bend {audit.summary.pitchBendAccuracyPct}%</span>
                  <span>· Clarity {audit.summary.noteClarityPct}%</span>
                  <span>· Avg timing {signed(audit.summary.avgTimingErrorMs)}ms</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================ PHASE 2 ============================== */}
      {phase === 2 && (
        audit ? (
          <div className="space-y-4">
            <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-editorial text-lg text-[#f4f4f6]">Note-by-Note Transcription &amp; Bar-Aligned TAB</h3>
                  <div className="font-mono text-[11px] text-[#9ca3af] tabular-nums">
                    {audit.title} · {audit.bpm} BPM · {audit.tuningLabel}
                    {audit.referenceTitle ? ` · aligned to ${audit.referenceTitle}` : ' · freestyle BPM grid'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={copyTab}
                    className="flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#171a23] px-3 py-1.5 text-xs font-medium text-[#f4f4f6] hover:bg-[#1e222e] cursor-pointer"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-[#facc15]" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy TAB'}
                  </button>
                  <button
                    type="button"
                    onClick={sendToTabStudio}
                    disabled={audit.notes.length === 0}
                    className="flex items-center gap-1.5 rounded-lg bg-[#facc15] px-3 py-1.5 text-xs font-semibold text-[#08090c] hover:bg-yellow-300 disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" /> Send to TAB Studio
                  </button>
                </div>
              </div>

              <div className="overflow-auto rounded-xl border border-white/[0.07]">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-[#08090c] font-mono uppercase tracking-wider text-[#64748b]">
                    <tr>
                      <th className="px-2.5 py-2">Time</th>
                      <th className="px-2.5 py-2">Bar</th>
                      <th className="px-2.5 py-2">String/Fret</th>
                      <th className="px-2.5 py-2">Finger</th>
                      <th className="px-2.5 py-2">Note</th>
                      <th className="px-2.5 py-2 text-right">Timing ms</th>
                      <th className="px-2.5 py-2 text-right">Pitch ¢</th>
                      <th className="px-2.5 py-2 text-right">Confidence %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05] font-mono tabular-nums">
                    {audit.notes.map((n) => {
                      const low = lowById.get(n.id);
                      const bendErr = n.bendPeakErrorCents;
                      return (
                        <tr key={n.id} className={low ? 'bg-[#facc15]/[0.05]' : ''}>
                          <td className="px-2.5 py-1.5 text-[#f4f4f6]">{n.timestampSec.toFixed(2)}s</td>
                          <td className="px-2.5 py-1.5 text-[#9ca3af]">
                            {n.bar}.{n.beat}
                          </td>
                          <td className="px-2.5 py-1.5 text-[#f4f4f6]">
                            s{n.string + 1} / f{n.fret}
                            {n.expectedBend > 0 ? ` · ${n.fret}b${n.fret + n.expectedBend}` : ''}
                          </td>
                          <td className="px-2.5 py-1.5 text-[#9ca3af]">{n.finger}</td>
                          <td className="px-2.5 py-1.5 text-[#f4f4f6]">
                            {n.noteName}
                            {n.expectedBend > 0 ? ` → ${n.targetNoteName}` : ''}
                          </td>
                          <td className={`px-2.5 py-1.5 text-right ${n.timingErrorMs <= -25 ? 'text-rose-300' : n.timingErrorMs >= 25 ? 'text-amber-300' : 'text-[#f4f4f6]'}`}>
                            {signed(n.timingErrorMs)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right text-[#f4f4f6]">
                            {signed(n.pitchErrorCents, 1)}
                            {bendErr !== null && Math.abs(bendErr) > 15 ? (
                              <span className="ml-1 text-rose-300">(bend {signed(bendErr)})</span>
                            ) : null}
                          </td>
                          <td className={`px-2.5 py-1.5 text-right ${n.confidence < 85 ? 'font-bold text-rose-300' : 'text-[#f4f4f6]'}`}>
                            {n.confidence}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#facc15]">
                    Bar-Aligned ASCII TAB
                  </div>
                  <pre className="max-h-72 overflow-auto rounded-xl border border-white/[0.07] bg-[#08090c] p-3 font-mono text-[11px] leading-5 text-[#f4f4f6]">
                    {asciiTab}
                  </pre>
                </div>
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#facc15]">
                    Low-Confidence Review List (&lt;85%)
                  </div>
                  <div className="max-h-72 overflow-auto rounded-xl border border-white/[0.07] bg-[#08090c] p-2 space-y-1.5">
                    {audit.lowConfidence.length === 0 && (
                      <div className="px-2 py-4 text-xs text-[#64748b]">
                        Every detected note scored 85% or higher confidence.
                      </div>
                    )}
                    {audit.lowConfidence.map((l) => (
                      <button
                        key={l.noteId}
                        type="button"
                        onClick={() => jumpToIssue(l.timestampSec)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#101218] px-2.5 py-1.5 text-left text-[11px] hover:border-[#facc15]/40 cursor-pointer"
                      >
                        <span className="font-mono text-[#f4f4f6] tabular-nums">
                          {l.timestampSec.toFixed(2)}s · Bar {l.bar} · s{l.string + 1} / f{l.fret} · {l.noteName}
                        </span>
                        <span className="font-mono font-bold text-rose-300 tabular-nums">{l.confidence}%</span>
                        <span className="text-[#9ca3af] truncate max-w-[45%]">{l.reason}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <EmptyPhase message="Record or upload a take in Phase 1 to see the note-by-note transcription." onGo={() => setPhase(1)} />
        )
      )}

      {/* ============================ PHASE 3 ============================== */}
      {phase === 3 && (
        audit ? (
          <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] p-4 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-editorial text-lg text-[#f4f4f6]">The 5 Biggest Fixes</h3>
              <span className="font-mono text-[11px] text-[#9ca3af] tabular-nums">
                1 note = 1 real measurement · click any card to loop ±1.5s in the Lesson Overlay
              </span>
            </div>
            {audit.fixes.length === 0 && (
              <div className="rounded-xl border border-white/[0.07] bg-[#08090c] px-3 py-6 text-center text-xs text-[#9ca3af]">
                No high-severity mechanical faults were detected in this take.
              </div>
            )}
            <div className="space-y-2.5">
              {audit.fixes.map((fix) => (
                <button
                  key={fix.id}
                  type="button"
                  onClick={() => jumpToIssue(fix.timestampSec)}
                  className="block w-full rounded-xl border border-white/[0.07] bg-[#08090c] p-3.5 text-left transition hover:border-[#facc15]/45 hover:bg-[#0c0e13] cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#facc15] font-mono text-[11px] font-bold text-[#08090c]">
                      {fix.rank}
                    </span>
                    <span className="text-sm font-semibold text-[#f4f4f6]">{fix.label}</span>
                    <span className="rounded-md border border-white/[0.09] px-1.5 py-0.5 font-mono text-[10px] text-[#9ca3af] tabular-nums">
                      {fix.timestampSec.toFixed(2)}s · Bar {fix.bar}
                    </span>
                    <span className="ml-auto font-mono text-[10px] text-[#facc15]">Loop ±1.5s ↗</span>
                  </div>
                  <div className="mt-2 text-xs text-[#f4f4f6]">{fix.whatHappened}</div>
                  <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-lg border border-white/[0.06] bg-[#101218] p-2.5">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#9ca3af]">Root cause</div>
                      <div className="mt-1 text-[#cbd5e1]">{fix.rootCause}</div>
                    </div>
                    <div className="rounded-lg border border-[#facc15]/25 bg-[#facc15]/[0.05] p-2.5">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#facc15]">Physical fix cue</div>
                      <div className="mt-1 text-[#f4f4f6]">{fix.physicalFixCue}</div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <EmptyPhase message="Record or upload a take in Phase 1 to rank your Top 5 fixes." onGo={() => setPhase(1)} />
        )
      )}

      {/* ============================ PHASE 4 ============================== */}
      {phase === 4 && (
        plan && audit ? (
          <div className="space-y-4">
            <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] p-4 space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-editorial text-lg text-[#f4f4f6]">7-Day 20-Minute Practice Plan</h3>
                <span className="font-mono text-[11px] text-[#9ca3af] tabular-nums">
                  {plan.sourceTitle} · {plan.bpm} BPM · saved to localStorage
                </span>
              </div>
              <div className="rounded-xl border border-[#facc15]/25 bg-[#facc15]/[0.05] p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#facc15]">
                  2-Minute Tailored Warm-Up · Frets {plan.warmup.fretZoneLabel}
                </div>
                <ul className="mt-1.5 space-y-1 text-[11px] text-[#cbd5e1]">
                  {plan.warmup.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ul>
                <div className="mt-1.5 text-[11px] text-[#f4f4f6]">{plan.warmup.cue}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {plan.days.map((day) => {
                const atTarget = day.currentBpm >= day.targetBpm;
                return (
                  <div key={day.day} className="rounded-[14px] border border-white/[0.07] bg-[#101218] p-3.5 space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="text-sm font-semibold text-[#f4f4f6]">{day.title}</div>
                      <span className="rounded-md border border-white/[0.09] px-1.5 py-0.5 font-mono text-[10px] text-[#9ca3af] tabular-nums">
                        {day.barLabel}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#cbd5e1]">{day.focus}</div>
                    <div className="rounded-lg border border-white/[0.06] bg-[#08090c] p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                        <span className="text-[#9ca3af]">
                          {day.currentBpm} BPM
                          <span className="text-[#64748b]"> → {day.targetBpm} BPM</span>
                        </span>
                        <span className="text-[#facc15]">
                          Start {day.startBpm} ({Math.round((day.startBpm / day.targetBpm) * 100)}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#171a23]">
                        <div
                          className="h-full rounded-full bg-[#facc15]"
                          style={{
                            width: `${Math.round(((day.currentBpm - day.startBpm) / Math.max(1, day.targetBpm - day.startBpm)) * 100)}%`,
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5" title="3-Clean-Reps-In-A-Row Progression Gate">
                          {[0, 1, 2].map((i) => (
                            <span
                              key={i}
                              className="inline-block h-3 w-3 rounded-full border"
                              style={{
                                borderColor: i < day.reps ? YELLOW : 'rgba(255,255,255,0.45)',
                                background: i < day.reps ? YELLOW : 'transparent',
                              }}
                            />
                          ))}
                          <span className="ml-1 font-mono text-[10px] text-[#9ca3af] tabular-nums">
                            {atTarget ? (day.reps >= 3 ? 'TARGET CLEARED' : `${day.reps}/3 at target`) : `${day.reps}/3 clean reps`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCleanRep(day.day)}
                          className="rounded-md border border-[#facc15]/40 bg-[#facc15]/10 px-2 py-0.5 text-[10px] font-semibold text-[#facc15] hover:bg-[#facc15]/20 cursor-pointer"
                        >
                          Clean Rep +1
                        </button>
                      </div>
                      <div className="text-[10px] text-[#64748b]">
                        After 3 clean reps in a row: unlock +5% / +5 BPM toward {day.targetBpm} BPM.
                      </div>
                    </div>
                    <div className="text-[11px] text-[#f4f4f6]">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[#facc15]">Cue: </span>
                      {day.cue}
                    </div>
                    <button
                      type="button"
                      onClick={() => loadDayLoop(day)}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#facc15] px-3 py-1.5 text-[11px] font-semibold text-[#08090c] hover:bg-yellow-300 cursor-pointer"
                    >
                      <Play className="h-3 w-3 fill-current" /> Load Bar Loop in Speed Trainer · {day.currentBpm} BPM
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Day 7 — Side-by-Side Comparison */}
            <div className="rounded-[14px] border border-[#facc15]/30 bg-[#101218] p-4 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-editorial text-lg text-[#f4f4f6]">{plan.day7.title}</h3>
                <span className="font-mono text-[11px] text-[#facc15] tabular-nums">
                  {plan.day7.barLabel} · {plan.day7.targetBpm} BPM · {totalBars} bars in take
                </span>
              </div>
              <div className="text-xs text-[#cbd5e1]">{plan.day7.cue}</div>
              {plan.day7.filmingSpec && (
                <div className="rounded-lg border border-white/[0.07] bg-[#08090c] p-2.5 font-mono text-[11px] text-[#9ca3af]">
                  FILMING SPEC: {plan.day7.filmingSpec}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => day7InputRef.current?.click()}
                  disabled={day7Busy}
                  className="flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#171a23] px-3 py-1.5 text-xs font-medium text-[#f4f4f6] hover:bg-[#1e222e] disabled:opacity-40 cursor-pointer"
                >
                  {day7Busy ? <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#facc15]" /> : <FileUp className="h-3.5 w-3.5 text-[#facc15]" />}
                  {day7Busy ? 'Analyzing Day 7 take…' : 'Upload Day 7 Comparison Take'}
                </button>
                <input
                  ref={day7InputRef}
                  type="file"
                  accept={ACCEPT_TAKE}
                  className="hidden"
                  aria-label="Upload Day 7 comparison take"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const name = file.name.replace(/\.[^.]+$/, '') || 'Day 7 Take';
                      void decodeBlobAndAudit(file, name, 'day7');
                    }
                    e.target.value = '';
                  }}
                />
                {day7Audit && (
                  <span className="font-mono text-[11px] text-[#9ca3af] tabular-nums">
                    Loaded: {day7Name || day7Audit.title} · {day7Audit.summary.noteCount} notes
                  </span>
                )}
              </div>
              {delta && (
                <div className="rounded-xl border border-[#facc15]/35 bg-[#facc15]/[0.06] p-3 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#facc15]">
                    Day 1 vs Day 7 Delta Comparison
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 font-mono tabular-nums">
                    <DeltaCell
                      label="Timing gain"
                      value={`${signed(delta.timingGainMs, 1)} ms`}
                      sub={`${delta.day1.avgAbsTimingErrorMs} → ${delta.day7.avgAbsTimingErrorMs} ms avg`}
                      good={delta.timingGainMs > 0}
                    />
                    <DeltaCell
                      label="Cents accuracy gain"
                      value={`${signed(delta.centsGain, 1)} ¢`}
                      sub={`${delta.day1.avgAbsPitchCents} → ${delta.day7.avgAbsPitchCents} ¢ avg`}
                      good={delta.centsGain > 0}
                    />
                    <DeltaCell
                      label="Clarity gain"
                      value={`${signed(delta.clarityGainPct)}%`}
                      sub={`${delta.day1.noteClarityPct}% → ${delta.day7.noteClarityPct}%`}
                      good={delta.clarityGainPct > 0}
                    />
                    <DeltaCell
                      label="Bend accuracy"
                      value={`${signed(delta.bendAccuracyGainPct)}%`}
                      sub={`${delta.day1.pitchBendAccuracyPct}% → ${delta.day7.pitchBendAccuracyPct}%`}
                      good={delta.bendAccuracyGainPct > 0}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <EmptyPhase message="Record or upload a take in Phase 1 to generate your 7-Day Plan." onGo={() => setPhase(1)} />
        )
      )}

      {/* ============================ PHASE 5 ============================== */}
      {phase === 5 && (
        audit ? (
          <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-editorial text-lg text-[#f4f4f6]">Phase 5 — Visual Lesson Overlay Stage</h3>
                <div className="font-mono text-[11px] text-[#9ca3af] tabular-nums">
                  {takeName || audit.title} · {fmtClock(takeTime)} / {fmtClock(takeDuration || audit.durationSec)}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {loopRange && (
                  <span className="rounded-full border border-[#facc15]/50 bg-[#facc15]/10 px-2.5 py-1 font-mono text-[10px] text-[#facc15] tabular-nums">
                    Loop {loopRange.a.toFixed(2)}s – {loopRange.b.toFixed(2)}s
                  </span>
                )}
                {loopRange && (
                  <button
                    type="button"
                    onClick={() => setLoopRange(null)}
                    className="rounded-lg border border-white/[0.07] bg-[#171a23] px-2.5 py-1 text-[11px] text-[#9ca3af] hover:text-[#f4f4f6] cursor-pointer"
                  >
                    Clear loop
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowOverlay((v) => !v)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                    showOverlay
                      ? 'border-[#facc15]/50 bg-[#facc15]/10 text-[#facc15]'
                      : 'border-white/[0.07] bg-[#171a23] text-[#9ca3af]'
                  }`}
                >
                  Lesson HUD: {showOverlay ? 'On' : 'Off'}
                </button>
              </div>
            </div>

            {takeUrl ? (
              <div className="space-y-2.5">
                <div
                  className="relative overflow-hidden rounded-xl border border-white/[0.07] bg-black"
                  style={{ aspectRatio: '16 / 9', maxHeight: 520 }}
                >
                  <video
                    ref={videoRef}
                    src={takeUrl}
                    playsInline
                    className="h-full w-full object-contain bg-black"
                    onPlay={() => setTakePlaying(true)}
                    onPause={() => setTakePlaying(false)}
                    onEnded={() => {
                      setTakePlaying(false);
                      if (loopRange) {
                        const el = videoRef.current;
                        if (el) {
                          try {
                            el.currentTime = loopRange.a;
                            void el.play().catch(() => undefined);
                          } catch {
                            // Ignore seek errors.
                          }
                        }
                      }
                    }}
                  />
                  {showOverlay && (
                    <LessonOverlay
                      getTime={takeGetTime}
                      durationSec={takeDuration || audit.durationSec}
                      notes={auditNotes}
                      pitchTrace={audit.pitchTrace}
                      stringsMidi={audit.stringsMidi}
                      capo={audit.capo}
                      title={audit.title}
                      getVideoEl={takeGetVideoEl}
                    />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleTakePlay}
                    className="flex items-center gap-1.5 rounded-lg bg-[#facc15] px-3.5 py-1.5 text-xs font-semibold text-[#08090c] hover:bg-yellow-300 cursor-pointer"
                  >
                    {takePlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                    {takePlaying ? 'Pause' : 'Play Take'}
                  </button>
                  <input
                    type="range"
                    aria-label="Seek take"
                    min={0}
                    max={Math.max(0.1, takeDuration || audit.durationSec)}
                    step={0.01}
                    value={Math.min(takeTime, Math.max(0.1, takeDuration || audit.durationSec))}
                    onChange={(e) => {
                      const t = Number(e.target.value);
                      const el = videoRef.current;
                      if (el) {
                        try {
                          el.currentTime = t;
                        } catch {
                          // Ignore seek errors.
                        }
                      }
                      setTakeTime(t);
                    }}
                    className="flex-1 min-w-[160px] accent-[#facc15]"
                  />
                  <span className="font-mono text-[11px] text-[#9ca3af] tabular-nums">
                    {fmtClock(takeTime)} / {fmtClock(takeDuration || audit.durationSec)}
                  </span>
                </div>
              </div>
            ) : (
              <EmptyPhase
                message="Upload or record a take (video or audio) in Phase 1 to play it back with the Live Lesson Overlay and export a .webm clip."
                onGo={() => setPhase(1)}
              />
            )}
          </div>
        ) : (
          <EmptyPhase message="Record or upload a take in Phase 1 to open the Lesson Overlay stage." onGo={() => setPhase(1)} />
        )
      )}
    </section>
  );
};

const EmptyPhase: React.FC<{ message: string; onGo: () => void }> = ({ message, onGo }) => (
  <div className="rounded-[14px] border border-white/[0.07] bg-[#101218] p-8 text-center space-y-3">
    <div className="text-xs text-[#9ca3af]">{message}</div>
    <button
      type="button"
      onClick={onGo}
      className="rounded-lg bg-[#facc15] px-3.5 py-1.5 text-xs font-semibold text-[#08090c] hover:bg-yellow-300 cursor-pointer"
    >
      Go to Phase 1 — Setup &amp; Take
    </button>
  </div>
);

const DeltaCell: React.FC<{ label: string; value: string; sub: string; good: boolean }> = ({
  label,
  value,
  sub,
  good,
}) => (
  <div className="rounded-lg border border-white/[0.07] bg-[#08090c] p-2.5">
    <div className="font-mono text-[10px] uppercase tracking-wider text-[#9ca3af]">{label}</div>
    <div className="mt-1 text-base font-bold" style={{ color: good ? YELLOW : '#f4f4f6' }}>
      {value}
    </div>
    <div className="font-mono text-[10px] text-[#64748b]">{sub}</div>
  </div>
);

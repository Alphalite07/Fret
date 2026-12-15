import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileMusic, Guitar, Pause, Play, Repeat, Sparkles, Upload, X } from 'lucide-react';
import type { SongProject, SongSectionType } from '../engine/theory';
import { STRUM_PATTERNS } from '../engine/theory';
import { audioEngine } from '../engine/audioEngine';
import { timeStretchPcmAsync } from '../engine/audioStretch';
import { analyzeTrackPcm, type TrackAnalysis } from '../engine/trackAnalyzer';

interface AudioTranscriberProps {
  /** Live chord sync for Fretboard & Jam (null/false clears the override). */
  onJamAlong: (chord: string | null, active: boolean) => void;
  onSendToJam: (chords: string[], bpm: number, rootPc: number, isMinor: boolean) => void;
  onSendToSong: (song: SongProject) => void;
}

type TranscriberStatus = 'idle' | 'decoding' | 'ready' | 'rendering' | 'analyzing' | 'error';

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const AudioTranscriber: React.FC<AudioTranscriberProps> = ({ onJamAlong, onSendToJam, onSendToSong }) => {
  const [status, setStatus] = useState<TranscriberStatus>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [fileName, setFileName] = useState('');
  const [speed, setSpeed] = useState(1);
  const [pitch, setPitch] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [loopOn, setLoopOn] = useState(false);
  const [analysis, setAnalysis] = useState<TrackAnalysis | null>(null);
  const [renderProgress, setRenderProgress] = useState<number | null>(null);
  const [analyzeProgress, setAnalyzeProgress] = useState<number | null>(null);
  const [jamAlongEnabled, setJamAlongEnabled] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [sourceDuration, setSourceDuration] = useState(0);
  const [playedDuration, setPlayedDuration] = useState(0);

  const sourceBufferRef = useRef<AudioBuffer | null>(null);
  const playedBufferRef = useRef<AudioBuffer | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const startCtxTimeRef = useRef(0);
  const startOffsetRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const renderAbortRef = useRef<AbortController | null>(null);
  const analyzeAbortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const jamAlongActiveRef = useRef(false);
  const lastJamChordRef = useRef<string | null>(null);

  // Latest-props refs (synced post-commit) keep long-lived callbacks stable
  // even when the parent re-renders with fresh inline handler identities.
  const jamRef = useRef(onJamAlong);
  const stateRef = useRef({ speed, pitch, loopA, loopB, loopOn, jamAlongEnabled, analysis });
  useEffect(() => {
    jamRef.current = onJamAlong;
    stateRef.current = { speed, pitch, loopA, loopB, loopOn, jamAlongEnabled, analysis };
  });

  const clearJamAlong = useCallback(() => {
    if (jamAlongActiveRef.current) {
      jamAlongActiveRef.current = false;
      lastJamChordRef.current = null;
      jamRef.current(null, false);
    }
  }, []);

  const stopPlayback = useCallback(() => {
    if (sourceNodeRef.current) {
      const node = sourceNodeRef.current;
      sourceNodeRef.current = null;
      node.onended = null;
      try { node.stop(); } catch { /* already stopped */ }
      node.disconnect();
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  const stopRef = useRef(stopPlayback);
  const clearJamRef = useRef(clearJamAlong);
  useEffect(() => {
    stopRef.current = stopPlayback;
    clearJamRef.current = clearJamAlong;
  });

  // True unmount cleanup only (stable identity — never fires on re-renders).
  useEffect(() => {
    return () => {
      stopRef.current();
      renderAbortRef.current?.abort();
      analyzeAbortRef.current?.abort();
      clearJamRef.current();
    };
  }, []);

  const currentPlayedSec = useCallback((): number => {
    const ctx = audioEngine.ensureContext();
    const { loopA: a, loopB: b, loopOn: on } = stateRef.current;
    const raw = startOffsetRef.current + (ctx.currentTime - startCtxTimeRef.current);
    const dur = playedBufferRef.current?.duration ?? 0;
    if (on && a !== null && b !== null && b > a) {
      if (raw < b) return Math.max(0, raw);
      return a + ((raw - b) % (b - a));
    }
    return Math.min(Math.max(0, raw), dur);
  }, []);

  const startPlaybackAt = useCallback((offsetSec: number) => {
    const buffer = playedBufferRef.current;
    if (!buffer) return;
    const ctx = audioEngine.ensureContext();
    stopRef.current();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = 0.9;
    const { loopA: a, loopB: b, loopOn: on } = stateRef.current;
    const looping = on && a !== null && b !== null && b > a;
    if (looping) {
      src.loop = true;
      src.loopStart = a;
      src.loopEnd = b;
    }
    src.connect(gain);
    gain.connect(ctx.destination);
    sourceNodeRef.current = src;
    src.onended = () => {
      if (sourceNodeRef.current === src) {
        sourceNodeRef.current = null;
        setIsPlaying(false);
        clearJamRef.current();
      }
    };
    const offset = Math.min(Math.max(0, offsetSec), Math.max(0, buffer.duration - 0.05));
    startOffsetRef.current = offset;
    startCtxTimeRef.current = ctx.currentTime;
    src.start(ctx.currentTime, offset);
    setIsPlaying(true);

    let frame = 0;
    const tick = () => {
      const t = currentPlayedSec();
      frame += 1;
      if (frame % 2 === 0) setPlayheadSec(t);
      if (stateRef.current.jamAlongEnabled) {
        const analysisNow = stateRef.current.analysis;
        if (analysisNow) {
          const sourceT = t * stateRef.current.speed;
          const seg = analysisNow.chords.find((c) => sourceT >= c.startSec && sourceT < c.endSec);
          const chordName = seg?.chord ?? null;
          if (chordName !== lastJamChordRef.current) {
            lastJamChordRef.current = chordName;
            jamAlongActiveRef.current = chordName !== null;
            jamRef.current(chordName, chordName !== null);
          }
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [currentPlayedSec]);

  const togglePlay = useCallback(() => {
    if (isPlaying) {
      setPlayheadSec(currentPlayedSec());
      stopRef.current();
      clearJamRef.current();
    } else {
      startPlaybackAt(playheadSec);
    }
  }, [isPlaying, playheadSec, startPlaybackAt, currentPlayedSec]);

  /** Renders the transformed (speed/pitch) buffer from the decoded source. */
  const renderTransformed = useCallback(async (nextSpeed: number, nextPitch: number) => {
    const source = sourceBufferRef.current;
    if (!source) return;
    renderAbortRef.current?.abort();
    const controller = new AbortController();
    renderAbortRef.current = controller;
    stopRef.current();
    clearJamRef.current();
    setStatus('rendering');
    setRenderProgress(0);
    try {
      const channels: Float32Array[] = [];
      for (let c = 0; c < source.numberOfChannels; c++) channels.push(Float32Array.from(source.getChannelData(c)));
      const transformed = await timeStretchPcmAsync(channels, {
        speed: nextSpeed,
        pitchSemitones: nextPitch,
        signal: controller.signal,
        onProgress: (p) => setRenderProgress(p),
      });
      if (controller.signal.aborted) return;
      const ctx = audioEngine.ensureContext();
      const buffer = ctx.createBuffer(transformed.length, transformed[0].length, source.sampleRate);
      transformed.forEach((ch, i) => buffer.copyToChannel(ch, i));
      playedBufferRef.current = buffer;
      setPlayedDuration(buffer.duration);
      setStatus('ready');
      setRenderProgress(null);
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        setStatus(sourceBufferRef.current ? 'ready' : 'idle');
        setRenderProgress(null);
        return;
      }
      setStatus('error');
      setErrorMsg(error instanceof Error ? error.message : 'Could not render the slowed-down track.');
      setRenderProgress(null);
    }
  }, []);

  // Debounced re-render when speed/pitch change (skipped for the initial load).
  const renderFnRef = useRef(renderTransformed);
  useEffect(() => {
    renderFnRef.current = renderTransformed;
  }, [renderTransformed]);
  const renderTimerRef = useRef<number | null>(null);
  const firstRenderRef = useRef(true);
  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    if (!sourceBufferRef.current) return;
    if (renderTimerRef.current !== null) window.clearTimeout(renderTimerRef.current);
    renderTimerRef.current = window.setTimeout(() => {
      void renderFnRef.current(speed, pitch);
    }, 450);
    return () => {
      if (renderTimerRef.current !== null) window.clearTimeout(renderTimerRef.current);
    };
  }, [speed, pitch]);

  const loadFile = useCallback(async (file: File) => {
    stopRef.current();
    clearJamRef.current();
    analyzeAbortRef.current?.abort();
    renderAbortRef.current?.abort();
    setStatus('decoding');
    setErrorMsg('');
    setFileName(file.name);
    setAnalysis(null);
    setLoopA(null);
    setLoopB(null);
    setLoopOn(false);
    setPlayheadSec(0);
    startOffsetRef.current = 0;
    firstRenderRef.current = true;
    try {
      const ctx = audioEngine.ensureContext();
      const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
      sourceBufferRef.current = decoded;
      playedBufferRef.current = decoded;
      setSourceDuration(decoded.duration);
      setPlayedDuration(decoded.duration);
      setStatus('ready');
    } catch {
      sourceBufferRef.current = null;
      playedBufferRef.current = null;
      setSourceDuration(0);
      setPlayedDuration(0);
      setStatus('error');
      setErrorMsg('Could not decode that file. Try MP3, WAV, OGG, or M4A audio.');
    }
  }, []);

  const runAnalysis = useCallback(async () => {
    const source = sourceBufferRef.current;
    if (!source) return;
    analyzeAbortRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortRef.current = controller;
    setStatus('analyzing');
    setAnalyzeProgress(0);
    try {
      const channels: Float32Array[] = [];
      for (let c = 0; c < source.numberOfChannels; c++) channels.push(Float32Array.from(source.getChannelData(c)));
      const result = await analyzeTrackPcm(channels, source.sampleRate, {
        signal: controller.signal,
        onProgress: (p) => setAnalyzeProgress(p),
      });
      if (controller.signal.aborted) return;
      setAnalysis(result);
      setStatus('ready');
      setAnalyzeProgress(null);
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        setStatus('ready');
        setAnalyzeProgress(null);
        return;
      }
      setStatus('error');
      setErrorMsg(error instanceof Error ? error.message : 'Analysis failed for this track.');
      setAnalyzeProgress(null);
    }
  }, []);

  const seekToPlayed = useCallback((playedSec: number) => {
    const dur = playedBufferRef.current?.duration ?? 0;
    const clamped = Math.min(Math.max(0, playedSec), Math.max(0, dur - 0.05));
    startOffsetRef.current = clamped;
    setPlayheadSec(clamped);
    if (isPlaying) startPlaybackAt(clamped);
  }, [isPlaying, startPlaybackAt]);

  const seekToSource = useCallback((sourceSec: number) => {
    seekToPlayed(sourceSec / stateRef.current.speed);
  }, [seekToPlayed]);

  const setLoopPoint = useCallback((which: 'a' | 'b') => {
    const dur = playedBufferRef.current?.duration ?? 0;
    const t = Math.min(Math.max(0, currentPlayedSec()), dur);
    if (which === 'a') {
      setLoopA(t);
      setLoopB((prev) => (prev !== null && prev <= t ? null : prev));
    } else {
      setLoopB(t);
      setLoopA((prev) => (prev !== null && t <= prev ? null : prev));
    }
  }, [currentPlayedSec]);

  // Waveform canvas rendering (peaks + playhead + loop shading).
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = canvasWrapRef.current;
    if (!canvas || !wrap) return;
    const draw = () => {
      const buffer = playedBufferRef.current;
      const width = wrap.clientWidth;
      const height = 120;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.floor(height * dpr);
      const g = canvas.getContext('2d');
      if (!g) return;
      g.scale(dpr, dpr);
      g.clearRect(0, 0, width, height);
      g.fillStyle = 'rgba(255,255,255,0.04)';
      g.fillRect(0, height / 2 - 0.5, width, 1);
      if (!buffer) return;
      const data = buffer.getChannelData(0);
      const dur = buffer.duration;
      const played = playheadSec;
      const step = Math.max(1, Math.floor(data.length / Math.max(1, width)));
      for (let x = 0; x < width; x++) {
        let min = 1;
        let max = -1;
        const startIdx = Math.floor((x / Math.max(1, width)) * data.length);
        for (let i = startIdx; i < Math.min(data.length, startIdx + step); i += Math.max(1, Math.floor(step / 8))) {
          const v = data[i];
          if (v < min) min = v;
          if (v > max) max = v;
        }
        if (max < min) { min = 0; max = 0; }
        const t = (x / Math.max(1, width)) * dur;
        const inLoop = loopOn && loopA !== null && loopB !== null && t >= loopA && t <= loopB;
        g.fillStyle = inLoop ? 'rgba(245,158,11,0.85)' : t <= played ? 'rgba(52,211,153,0.9)' : 'rgba(113,113,122,0.75)';
        const y1 = (1 - max) * (height / 2);
        const y2 = (1 - min) * (height / 2);
        g.fillRect(x, y1, 1, Math.max(1, y2 - y1));
      }
      g.fillStyle = '#fbbf24';
      g.fillRect((played / Math.max(0.01, dur)) * width, 0, 2, height);
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [status, playheadSec, loopA, loopB, loopOn]);

  const dragHandle = (which: 'a' | 'b') => (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const wrap = canvasWrapRef.current;
    const dur = playedBufferRef.current?.duration ?? 0;
    if (!wrap || dur <= 0) return;
    const rect = wrap.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const frac = Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width));
      const t = frac * dur;
      if (which === 'a') {
        setLoopA(t);
        setLoopB((prev) => (prev !== null && prev <= t ? null : prev));
      } else {
        setLoopB(t);
        setLoopA((prev) => (prev !== null && t <= prev ? null : prev));
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const handleCanvasSeek = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const wrap = canvasWrapRef.current;
    const dur = playedBufferRef.current?.duration ?? 0;
    if (!wrap || dur <= 0) return;
    const rect = wrap.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    seekToPlayed(frac * dur);
  };

  const handleJamAlongToggle = () => {
    const next = !jamAlongEnabled;
    setJamAlongEnabled(next);
    if (!next) clearJamAlong();
  };

  const buildSongFromAnalysis = (): SongProject | null => {
    if (!analysis) return null;
    const typeCycle: SongSectionType[] = ['Verse', 'Chorus', 'Verse', 'Bridge', 'Chorus', 'Verse'];
    const sections: SongProject['sections'] = [];
    const chunkSize = 8;
    for (let i = 0; i < analysis.chords.length; i += chunkSize) {
      const type = typeCycle[Math.floor(i / chunkSize) % typeCycle.length];
      sections.push({
        id: `trans-${i}`,
        type,
        label: `${type} ${Math.floor(i / chunkSize) + 1}`,
        chords: analysis.chords.slice(i, i + chunkSize).map((c) => c.chord),
        beatsPerChord: 4,
        repeats: 1,
        energy: 'medium',
        strumPatternId: STRUM_PATTERNS[0].id,
        lyrics: '',
      });
    }
    return {
      id: `transcribed-${Date.now()}`,
      title: fileName.replace(/\.[^.]+$/, '') || 'Transcribed Song',
      keyRootPc: analysis.keyRootPc,
      isMinorKey: analysis.keyIsMinor,
      bpm: analysis.bpm || 120,
      grooveId: 'rock-ballad',
      sections,
    };
  };

  const busy = status === 'rendering' || status === 'analyzing' || status === 'decoding';
  const loopValid = loopA !== null && loopB !== null && loopB > loopA;
  const hasSource = sourceDuration > 0;

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-white/[0.07] bg-[#101218] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
              <FileMusic className="h-4 w-4 text-amber-400" /> Song Slowdowner & Auto-Chord Transcriber
            </h3>
            <p className="text-xs text-zinc-500 mt-1">
              Drop a local MP3, WAV, OGG, or M4A. Slow it down, shift the pitch, loop a riff — then auto-detect
              key, BPM, and the chord timeline, entirely on-device.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".mp3,.wav,.ogg,.m4a,audio/*"
              className="hidden"
              aria-label="Choose audio file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void loadFile(f);
                e.target.value = '';
              }}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" /> Load Track
            </button>
            <button
              onClick={() => void runAnalysis()}
              disabled={!hasSource || busy}
              className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" /> Analyze Key, BPM & Chords
            </button>
          </div>
        </div>

        <div
          className={`rounded-xl border border-dashed p-2 transition ${dragOver ? 'border-amber-400/60 bg-amber-500/5' : 'border-white/[0.07]'}`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void loadFile(f);
          }}
        >
          {analysis && analysis.chords.length > 0 && sourceDuration > 0 && (
            <div className="flex w-full gap-0.5 px-1 pb-1.5" aria-label="Detected chord timeline">
              {analysis.chords.map((seg, i) => {
                const sourceT = playheadSec * speed;
                const active = sourceT >= seg.startSec && sourceT < seg.endSec;
                return (
                  <button
                    key={`${seg.chord}-${i}`}
                    onClick={() => seekToSource(seg.startSec)}
                    title={`${seg.chord} · ${formatTime(seg.startSec)} · ${seg.confidence}%`}
                    style={{ flexGrow: Math.max(0.1, seg.endSec - seg.startSec), flexBasis: 0 }}
                    className={`truncate rounded px-1.5 py-1 text-[10px] font-semibold transition cursor-pointer ${
                      active
                        ? 'bg-emerald-400 text-zinc-950'
                        : 'bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700'
                    }`}
                  >
                    {seg.chord}
                  </button>
                );
              })}
            </div>
          )}

          <div ref={canvasWrapRef} className="relative" style={{ height: 120 }}>
            <canvas
              ref={canvasRef}
              className="h-full w-full cursor-pointer"
              style={{ height: 120 }}
              role="img"
              aria-label={fileName ? `Waveform of ${fileName}. Click to seek.` : 'Audio waveform. Load a track to begin.'}
              onClick={handleCanvasSeek}
            />
            {playedDuration > 0 && loopA !== null && (
              <div
                className="absolute top-0 bottom-0 w-3 -translate-x-1/2 cursor-ew-resize"
                style={{ left: `${(loopA / playedDuration) * 100}%` }}
                onPointerDown={dragHandle('a')}
                title="Drag A loop point"
                role="slider"
                aria-label="Loop A point"
                aria-valuemin={0}
                aria-valuemax={Math.round(playedDuration)}
                aria-valuenow={Math.round(loopA)}
                tabIndex={0}
              >
                <span className="absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 bg-amber-400" />
                <span className="absolute left-1/2 top-0 -translate-x-1/2 rounded bg-amber-500 px-1 text-[9px] font-bold text-zinc-950">A</span>
              </div>
            )}
            {playedDuration > 0 && loopB !== null && (
              <div
                className="absolute top-0 bottom-0 w-3 -translate-x-1/2 cursor-ew-resize"
                style={{ left: `${(loopB / playedDuration) * 100}%` }}
                onPointerDown={dragHandle('b')}
                title="Drag B loop point"
                role="slider"
                aria-label="Loop B point"
                aria-valuemin={0}
                aria-valuemax={Math.round(playedDuration)}
                aria-valuenow={Math.round(loopB)}
                tabIndex={0}
              >
                <span className="absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 bg-amber-400" />
                <span className="absolute left-1/2 top-0 -translate-x-1/2 rounded bg-amber-500 px-1 text-[9px] font-bold text-zinc-950">B</span>
              </div>
            )}
            {!hasSource && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-zinc-500">
                Drop an audio file here, or click Load Track
              </div>
            )}
          </div>

          <div className="flex justify-between px-1 pt-1 font-mono text-[10px] text-zinc-500">
            <span>{formatTime(playheadSec)}</span>
            <span>{fileName || 'No track loaded'}</span>
            <span>{formatTime(playedDuration)}</span>
          </div>
        </div>

        {(status === 'rendering' || status === 'analyzing') && (
          <div className="rounded-xl border border-white/[0.06] bg-zinc-950/80 px-4 py-3">
            <div className="flex items-center justify-between text-xs text-zinc-300">
              <span>{status === 'rendering' ? 'Rendering slowed-down track (WSOLA)…' : 'Analyzing key, BPM & chords…'}</span>
              <button
                onClick={() => {
                  renderAbortRef.current?.abort();
                  analyzeAbortRef.current?.abort();
                }}
                className="flex items-center gap-1 rounded-md border border-white/[0.07] px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-3 w-3" /> Cancel
              </button>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-amber-400 transition-all"
                style={{ width: `${Math.round(((status === 'rendering' ? renderProgress : analyzeProgress) ?? 0) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {status === 'error' && errorMsg && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">{errorMsg}</div>
        )}

        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <button
            onClick={togglePlay}
            disabled={playedDuration === 0}
            aria-label={isPlaying ? 'Pause track' : 'Play track'}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
          >
            {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}
          </button>

          <label className="flex items-center gap-2 text-xs text-zinc-300">
            <span className="font-semibold text-zinc-400">Speed</span>
            <input
              type="range"
              aria-label="Playback speed"
              min={0.5}
              max={1.25}
              step={0.01}
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              className="w-36 accent-amber-400 sm:w-44"
            />
            <span className="w-12 font-mono font-bold text-amber-400">{Math.round(speed * 100)}%</span>
          </label>

          <label className="flex items-center gap-2 text-xs text-zinc-300">
            <span className="font-semibold text-zinc-400">Pitch</span>
            <input
              type="range"
              aria-label="Pitch shift in semitones"
              min={-6}
              max={6}
              step={0.5}
              value={pitch}
              onChange={(e) => setPitch(Number(e.target.value))}
              className="w-36 accent-emerald-400 sm:w-44"
            />
            <span className="w-14 font-mono font-bold text-emerald-300">
              {pitch > 0 ? `+${pitch}` : pitch} st
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setLoopPoint('a')}
              disabled={playedDuration === 0}
              className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-40 cursor-pointer"
            >
              Set A
            </button>
            <button
              onClick={() => setLoopPoint('b')}
              disabled={playedDuration === 0}
              className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-40 cursor-pointer"
            >
              Set B
            </button>
            <button
              onClick={() => setLoopOn((v) => !v)}
              disabled={!loopValid}
              aria-pressed={loopOn}
              className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold disabled:opacity-40 cursor-pointer ${
                loopOn ? 'border-amber-400 bg-amber-500 text-zinc-950' : 'border-white/[0.07] text-zinc-300 hover:bg-zinc-800'
              }`}
            >
              <Repeat className="h-3 w-3" /> A–B Loop
            </button>
            <button
              onClick={() => { setLoopA(null); setLoopB(null); setLoopOn(false); }}
              className="rounded-md border border-white/[0.07] px-2 py-1 text-[11px] text-zinc-400 hover:bg-zinc-800 cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      </div>

      {analysis && (
        <div className="rounded-2xl border border-white/[0.07] bg-[#101218] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h4 className="font-display text-sm font-bold text-white">Auto-Transcription</h4>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={handleJamAlongToggle}
                aria-pressed={jamAlongEnabled}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  jamAlongEnabled ? 'bg-emerald-400 text-zinc-950' : 'bg-zinc-100 text-zinc-950 hover:bg-white'
                }`}
              >
                <Guitar className="h-3.5 w-3.5" />
                {jamAlongEnabled ? 'Jam-Along Live' : 'Jam Along on Fretboard'}
              </button>
              <button
                onClick={() => onSendToJam(analysis.chords.map((c) => c.chord), analysis.bpm || 120, analysis.keyRootPc, analysis.keyIsMinor)}
                disabled={analysis.chords.length === 0}
                className="rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-40 cursor-pointer"
              >
                Send Progression to Jam
              </button>
              <button
                onClick={() => {
                  const song = buildSongFromAnalysis();
                  if (song) onSendToSong(song);
                }}
                disabled={analysis.chords.length === 0}
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-40 cursor-pointer"
              >
                Send to Song Maker
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-white/[0.06] bg-zinc-950/80 p-3 text-center">
              <div className="font-mono text-lg font-bold text-amber-400">{analysis.bpm || '—'}</div>
              <div className="text-[10px] uppercase tracking-wide text-zinc-500">BPM · {analysis.bpmConfidence}% conf</div>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-zinc-950/80 p-3 text-center">
              <div className="font-mono text-lg font-bold text-emerald-300">{analysis.keyName}</div>
              <div className="text-[10px] uppercase tracking-wide text-zinc-500">Key · {analysis.keyConfidence}% conf</div>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-zinc-950/80 p-3 text-center">
              <div className="font-mono text-lg font-bold text-white">{analysis.chords.length}</div>
              <div className="text-[10px] uppercase tracking-wide text-zinc-500">Chord segments</div>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-zinc-950/80 p-3 text-center">
              <div className="font-mono text-lg font-bold text-white">{formatTime(analysis.durationSec)}</div>
              <div className="text-[10px] uppercase tracking-wide text-zinc-500">Duration</div>
            </div>
          </div>

          {jamAlongEnabled && (
            <p className="text-xs text-emerald-300">
              Jam-Along is live: play the track and the Fretboard & Jam neck follows the detected chord in real time.
              Head to Fretboard & Jam while it plays.
            </p>
          )}

          <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
            {analysis.chords.map((seg, i) => (
              <button
                key={`${seg.chord}-${i}`}
                onClick={() => seekToSource(seg.startSec)}
                className="flex w-full items-center justify-between rounded-lg border border-white/[0.05] bg-zinc-950/70 px-3 py-1.5 text-xs text-zinc-300 hover:border-emerald-400/40 cursor-pointer"
              >
                <span className="font-mono font-semibold text-zinc-100">{seg.chord}</span>
                <span className="font-mono text-zinc-500">
                  {formatTime(seg.startSec)} – {formatTime(seg.endSec)}
                </span>
                <span className="font-mono text-emerald-300">{seg.confidence}%</span>
              </button>
            ))}
            {analysis.chords.length === 0 && (
              <p className="text-xs text-zinc-500">No confident chords detected — try a track with clearer harmony, or play it back above.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
};

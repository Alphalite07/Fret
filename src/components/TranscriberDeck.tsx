import React, { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Mic,
  MicOff,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { NOTES_SHARP, mod12, noteName } from '../engine/theory';

function estimateChordFromChroma(chroma: number[]): { chord: string; confidence: number } {
  const maxVal = Math.max(...chroma, 0.0001);
  if (maxVal < 15) return { chord: '—', confidence: 0 };

  const norm = chroma.map((v) => v / maxVal);
  let bestScore = -1;
  let bestChord = '—';

  const templates: { suffix: string; ivs: number[] }[] = [
    { suffix: '', ivs: [0, 4, 7] },
    { suffix: 'm', ivs: [0, 3, 7] },
    { suffix: '7', ivs: [0, 4, 7, 10] },
    { suffix: 'm7', ivs: [0, 3, 7, 10] },
    { suffix: 'maj7', ivs: [0, 4, 7, 11] },
  ];

  for (let root = 0; root < 12; root++) {
    for (const tmpl of templates) {
      let score = 0;
      const inSet = new Set(tmpl.ivs.map((i) => mod12(root + i)));
      for (let pc = 0; pc < 12; pc++) {
        if (inSet.has(pc)) {
          score += pc === root ? norm[pc] * 1.4 : norm[pc];
        } else {
          score -= norm[pc] * 0.55;
        }
      }
      const normalized = score / tmpl.ivs.length;
      if (normalized > bestScore) {
        bestScore = normalized;
        bestChord = `${noteName(root)}${tmpl.suffix}`;
      }
    }
  }

  return {
    chord: bestChord,
    confidence: Math.max(0, Math.min(99, Math.round(bestScore * 95))),
  };
}

export const TranscriberDeck: React.FC = () => {
  const [fileName, setFileName] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [duration, setDuration] = useState<number>(0);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(1.0);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [abLoopActive, setAbLoopActive] = useState<boolean>(false);

  // Live FFT Chromagram
  const [chromaBins, setChromaBins] = useState<number[]>(() => new Array(12).fill(0));
  const [detectedChord, setDetectedChord] = useState<{ chord: string; confidence: number }>({
    chord: '—',
    confidence: 0,
  });
  const [micChromaOn, setMicChromaOn] = useState<boolean>(false);
  const [chromaErr, setChromaErr] = useState<string | null>(null);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const elemCtxRef = useRef<AudioContext | null>(null);
  const elemAnalyserRef = useRef<AnalyserNode | null>(null);
  const elemSourceBoundRef = useRef<boolean>(false);

  const micCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const blobUrlRef = useRef<string | null>(null);

  const stopMicChroma = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (micCtxRef.current) {
      void micCtxRef.current.close();
      micCtxRef.current = null;
    }
    setMicChromaOn(false);
  };

  useEffect(() => {
    return () => {
      stopMicChroma();
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
      if (elemCtxRef.current && elemCtxRef.current.state !== 'closed') {
        void elemCtxRef.current.close();
      }
    };
  }, []);

  const computeChromaFromAnalyser = (analyser: AnalyserNode, sampleRate: number) => {
    const bins = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(bins);
    const chroma = new Array<number>(12).fill(0);
    const binHz = sampleRate / analyser.fftSize;

    for (let i = 1; i < bins.length; i++) {
      const hz = i * binHz;
      if (hz < 75 || hz > 1200) continue;
      const val = bins[i];
      if (val < 20) continue;
      const midi = Math.round(69 + 12 * Math.log2(hz / 440));
      chroma[mod12(midi)] += val;
    }

    setChromaBins(chroma);
    setDetectedChord(estimateChordFromChroma(chroma));
  };

  // Track audio element playback + A-B loop + FFT chroma
  useEffect(() => {
    const el = audioElRef.current;
    if (!el) return;
    el.playbackRate = speed;
    (el as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
  }, [speed]);

  useEffect(() => {
    if (!isPlaying) return;
    let frameId = 0;
    const tick = () => {
      const el = audioElRef.current;
      if (el) {
        setCurrentTime(el.currentTime);
        if (abLoopActive && loopA !== null && loopB !== null && loopB > loopA) {
          if (el.currentTime >= loopB || el.currentTime < loopA) {
            el.currentTime = loopA;
          }
        }
        if (elemAnalyserRef.current && elemCtxRef.current) {
          computeChromaFromAnalyser(elemAnalyserRef.current, elemCtxRef.current.sampleRate);
        }
      }
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [isPlaying, abLoopActive, loopA, loopB]);

  // Draw waveform canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Background
    ctx.fillStyle = '#090a0e';
    ctx.fillRect(0, 0, w, h);

    // A-B Loop Highlight
    if (duration > 0 && loopA !== null && loopB !== null && loopB > loopA) {
      const xA = (loopA / duration) * w;
      const xB = (loopB / duration) * w;
      ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
      ctx.fillRect(xA, 0, xB - xA, h);
    }

    // Waveform bars
    if (peaks.length > 0) {
      const barW = w / peaks.length;
      const progressRatio = duration > 0 ? currentTime / duration : 0;
      peaks.forEach((p, idx) => {
        const barH = Math.max(4, p * (h - 14));
        const x = idx * barW;
        const y = (h - barH) / 2;
        ctx.fillStyle = idx / peaks.length <= progressRatio ? '#fbbf24' : '#3f3f46';
        ctx.fillRect(x, y, Math.max(1.5, barW - 1), barH);
      });
    } else {
      ctx.fillStyle = '#52525b';
      ctx.font = '12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Load an MP3, WAV, or OGG file to view waveform & slow down solos', w / 2, h / 2 + 4);
    }
  }, [peaks, currentTime, duration, loopA, loopB]);

  const handleFileUpload = async (file: File) => {
    if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
    const url = URL.createObjectURL(file);
    blobUrlRef.current = url;
    setAudioUrl(url);
    setFileName(file.name);
    setLoopA(null);
    setLoopB(null);
    setAbLoopActive(false);
    setIsPlaying(false);
    setCurrentTime(0);

    try {
      const arr = await file.arrayBuffer();
      const tempCtx = new AudioContext();
      const decoded = await tempCtx.decodeAudioData(arr);
      setDuration(decoded.duration);
      const raw = decoded.getChannelData(0);
      const numBars = 140;
      const blockSize = Math.max(1, Math.floor(raw.length / numBars));
      const newPeaks: number[] = [];
      for (let i = 0; i < numBars; i++) {
        let max = 0;
        for (let j = 0; j < blockSize; j++) {
          const val = Math.abs(raw[i * blockSize + j] ?? 0);
          if (val > max) max = val;
        }
        newPeaks.push(max);
      }
      setPeaks(newPeaks);
      void tempCtx.close();
    } catch {
      // keep audio playback even if waveform decode fails
    }
  };

  const toggleAudioPlay = async () => {
    const el = audioElRef.current;
    if (!el || !audioUrl) return;
    if (!elemSourceBoundRef.current) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      elemCtxRef.current = ctx;
      const src = ctx.createMediaElementSource(el);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      src.connect(analyser);
      analyser.connect(ctx.destination);
      elemAnalyserRef.current = analyser;
      elemSourceBoundRef.current = true;
    }
    if (elemCtxRef.current?.state === 'suspended') await elemCtxRef.current.resume();

    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
    } else {
      await el.play();
      setIsPlaying(true);
    }
  };

  const toggleMicChroma = async () => {
    setChromaErr(null);
    if (micChromaOn) {
      stopMicChroma();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      micCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      src.connect(analyser);
      setMicChromaOn(true);

      const loop = () => {
        computeChromaFromAnalyser(analyser, ctx.sampleRate);
        rafRef.current = requestAnimationFrame(loop);
      };
      rafRef.current = requestAnimationFrame(loop);
    } catch (err) {
      setChromaErr(err instanceof Error ? err.message : 'Microphone unavailable.');
      stopMicChroma();
    }
  };

  const fmtTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const maxChroma = Math.max(...chromaBins, 1);

  return (
    <div className="space-y-5">
      {/* Top Track Loader & Speed / A-B Loop */}
      <div className="rounded-xl border border-white/[0.07] bg-zinc-950/70 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
              <AudioLines className="h-4 w-4 text-amber-400" />
              Audio Track Transcriber &amp; Slowdown Deck
            </h3>
            <p className="text-xs text-zinc-500">
              Load any MP3/WAV song, slow down solos without changing pitch, and loop A–B sections.
            </p>
          </div>

          <label className="flex items-center gap-1.5 rounded-xl bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-white cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            {fileName ? 'Change Audio' : 'Load MP3 / WAV'}
            <input
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileUpload(file);
              }}
            />
          </label>
        </div>

        {/* Waveform Seek Canvas */}
        <canvas
          ref={canvasRef}
          width={900}
          height={86}
          onClick={(e) => {
            if (!audioElRef.current || duration <= 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            audioElRef.current.currentTime = ratio * duration;
            setCurrentTime(ratio * duration);
          }}
          className="w-full h-22 rounded-xl border border-white/[0.07] cursor-pointer"
        />

        {audioUrl && (
          <audio
            ref={audioElRef}
            src={audioUrl}
            onEnded={() => setIsPlaying(false)}
            onLoadedMetadata={(e) => {
              setDuration(e.currentTarget.duration);
              e.currentTarget.playbackRate = speed;
              (e.currentTarget as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
            }}
          />
        )}

        {/* Controls Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => void toggleAudioPlay()}
              disabled={!audioUrl}
              className="flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-300 disabled:opacity-40 cursor-pointer"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
              {isPlaying ? 'Pause' : 'Play'}
            </button>

            <span className="font-mono text-xs text-zinc-400">
              {fmtTime(currentTime)} / {fmtTime(duration)}
            </span>

            {/* Speed Presets */}
            <div className="flex rounded-lg bg-zinc-900 p-0.5 border border-white/[0.06]">
              {[0.5, 0.75, 0.85, 1.0, 1.25].map((spd) => (
                <button
                  key={spd}
                  onClick={() => setSpeed(spd)}
                  className={`rounded px-2 py-0.5 font-mono text-[11px] cursor-pointer ${
                    speed === spd ? 'bg-zinc-100 text-zinc-950 font-bold' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          {/* A-B Loop */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setLoopA(currentTime)}
              disabled={!audioUrl}
              className="rounded-lg border border-white/[0.07] bg-zinc-900 px-2.5 py-1 font-mono text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
            >
              Set A {loopA !== null ? `(${fmtTime(loopA)})` : ''}
            </button>
            <button
              onClick={() => {
                setLoopB(currentTime);
                if (loopA !== null && currentTime > loopA) setAbLoopActive(true);
              }}
              disabled={!audioUrl}
              className="rounded-lg border border-white/[0.07] bg-zinc-900 px-2.5 py-1 font-mono text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
            >
              Set B {loopB !== null ? `(${fmtTime(loopB)})` : ''}
            </button>
            <button
              onClick={() => setAbLoopActive((v) => !v)}
              disabled={loopA === null || loopB === null}
              className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs cursor-pointer disabled:opacity-40 ${
                abLoopActive
                  ? 'border-amber-400/60 bg-amber-500/15 text-amber-300'
                  : 'border-white/[0.07] text-zinc-400'
              }`}
            >
              <Repeat className="h-3 w-3" /> Loop A–B
            </button>
            {(loopA !== null || loopB !== null) && (
              <button
                onClick={() => {
                  setLoopA(null);
                  setLoopB(null);
                  setAbLoopActive(false);
                }}
                className="rounded-lg border border-white/[0.07] p-1 text-zinc-500 hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Live 12-Bin FFT Chromagram Chord Detector */}
      <div className="rounded-xl border border-white/[0.07] bg-zinc-950/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-display text-sm font-bold text-white">
              Live FFT Chromagram Chord Listener
            </h4>
            <p className="text-xs text-zinc-500">
              Analyzes polyphonic frequency energy across all 12 pitch classes from your audio track or microphone.
            </p>
          </div>
          <button
            onClick={() => void toggleMicChroma()}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              micChromaOn
                ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                : 'border-white/[0.07] bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
            }`}
          >
            {micChromaOn ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            {micChromaOn ? 'Stop Mic Listener' : 'Listen via Mic'}
          </button>
        </div>

        {chromaErr && (
          <div className="text-xs text-amber-300">{chromaErr}</div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          <div className="md:col-span-3 rounded-xl border border-white/[0.07] bg-zinc-900/70 p-4 text-center">
            <div className="text-[10px] font-mono uppercase text-zinc-500">Estimated Chord</div>
            <div className="font-display text-4xl font-bold text-emerald-400 mt-1">
              {detectedChord.chord}
            </div>
            <div className="font-mono text-[10px] text-zinc-500 mt-1">
              {detectedChord.confidence > 0 ? `${detectedChord.confidence}% match` : 'Play track or strum'}
            </div>
          </div>

          <div className="md:col-span-9 grid grid-cols-12 gap-1.5 h-24 items-end rounded-xl border border-white/[0.06] bg-[#08090c] p-3">
            {NOTES_SHARP.map((n, idx) => {
              const pct = Math.min(100, Math.round((chromaBins[idx] / maxChroma) * 100));
              return (
                <div key={n} className="flex flex-col items-center justify-end h-full gap-1">
                  <div className="w-full flex-1 flex items-end">
                    <div
                      className={`w-full rounded-t transition-all duration-75 ${
                        pct > 70 ? 'bg-emerald-400' : pct > 35 ? 'bg-amber-400' : 'bg-zinc-700'
                      }`}
                      style={{ height: `${Math.max(6, pct)}%` }}
                    />
                  </div>
                  <span className="font-mono text-[10px] text-zinc-400">{n}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Minus, Plus, Radio, RotateCcw, Volume2 } from 'lucide-react';
import type { TuningPreset } from '../engine/theory';
import {
  TUNING_PRESETS,
  freqToMidi,
  midiToFreq,
  midiToNoteName,
  mod12,
  noteName,
} from '../engine/theory';
import { audioEngine, detectPitchAutocorrelation } from '../engine/audioEngine';

interface TunerPanelProps {
  selectedTuningId: string;
  stringsMidi: number[];
  capo: number;
  a4ReferenceHz: number;
  onChangeA4ReferenceHz: (frequency: number) => void;
  onSelectTuningPreset: (preset: TuningPreset) => void;
  onChangeCustomStrings: (stringsMidi: number[]) => void;
}

export const TunerPanel: React.FC<TunerPanelProps> = ({
  selectedTuningId,
  stringsMidi,
  capo,
  a4ReferenceHz: a4Freq,
  onChangeA4ReferenceHz: setA4Freq,
  onSelectTuningPreset,
  onChangeCustomStrings,
}) => {
  const [micActive, setMicActive] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [detectedFreq, setDetectedFreq] = useState<number | null>(null);
  const [detectedNote, setDetectedNote] = useState<string>('—');
  const [cents, setCents] = useState<number>(0);
  const [activeRefString, setActiveRefString] = useState<number | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const micGenerationRef = useRef(0);
  const referenceTimeoutsRef = useRef<number[]>([]);

  const needleRef = useRef<HTMLDivElement | null>(null);
  const a4FreqRef = useRef(a4Freq);
  const lastCentsRef = useRef<number>(0);
  const lastNoteRef = useRef<string>('—');
  const lastFreqBucketRef = useRef<number>(0);

  useEffect(() => {
    a4FreqRef.current = a4Freq;
  }, [a4Freq]);

  const stopMic = (updateState = true) => {
    micGenerationRef.current += 1;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    sourceRef.current?.disconnect();
    sourceRef.current = null;
    analyserRef.current?.disconnect();
    analyserRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (ctxRef.current) {
      void ctxRef.current.close();
      ctxRef.current = null;
    }
    if (updateState) setMicActive(false);
  };

  useEffect(() => {
    return () => {
      stopMic(false);
      referenceTimeoutsRef.current.forEach((timeout) => window.clearTimeout(timeout));
      referenceTimeoutsRef.current = [];
    };
  }, []);

  const startMic = async () => {
    setMicError(null);
    stopMic();
    const generation = micGenerationRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          autoGainControl: false,
          noiseSuppression: false,
        },
      });
      if (generation !== micGenerationRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      ctxRef.current = ctx;

      const source = ctx.createMediaStreamSource(stream);
      sourceRef.current = source;
      const analyser = ctx.createAnalyser();
      analyserRef.current = analyser;
      analyser.fftSize = 4096;
      source.connect(analyser);

      const buffer = new Float32Array(analyser.fftSize);
      setMicActive(true);

      const update = () => {
        if (generation !== micGenerationRef.current) return;
        analyser.getFloatTimeDomainData(buffer);
        const freq = detectPitchAutocorrelation(buffer, ctx.sampleRate);
        if (freq > 0) {
          const exactMidi = freqToMidi(freq, a4FreqRef.current);
          const nearestMidi = Math.round(exactMidi);
          const diffCents = (exactMidi - nearestMidi) * 100;
          const nextCents = Math.max(-50, Math.min(50, Math.round(diffCents)));
          const nextNote = midiToNoteName(nearestMidi, false);
          const nextFreqBucket = Math.round(freq * 10);

          if (nextCents !== lastCentsRef.current) {
            lastCentsRef.current = nextCents;
            setCents(nextCents);
          }
          if (nextNote !== lastNoteRef.current) {
            lastNoteRef.current = nextNote;
            setDetectedNote(nextNote);
          }
          if (nextFreqBucket !== lastFreqBucketRef.current) {
            lastFreqBucketRef.current = nextFreqBucket;
            setDetectedFreq(freq);
          }

          const needlePercent = Math.max(0, Math.min(100, 50 + nextCents));
          if (needleRef.current) {
            needleRef.current.style.left = needlePercent + '%';
          }
        }
        rafRef.current = requestAnimationFrame(update);
      };
      rafRef.current = requestAnimationFrame(update);
    } catch (err) {
      if (generation === micGenerationRef.current) {
        setMicError(
          err instanceof Error
            ? `Microphone unavailable (${err.message}). Use the Reference Pitch pegs on the right.`
            : 'Microphone permission denied. Use Reference Pitch pegs on the right.'
        );
        stopMic();
      }
    }
  };

  const scheduleReferenceTimeout = (callback: () => void, delay: number) => {
    const timeout = window.setTimeout(() => {
      referenceTimeoutsRef.current = referenceTimeoutsRef.current.filter((item) => item !== timeout);
      callback();
    }, delay);
    referenceTimeoutsRef.current.push(timeout);
  };

  const handlePlayStringRef = (idx: number, midi: number) => {
    setActiveRefString(idx);
    audioEngine.playReferenceTone(midiToFreq(midi, a4Freq), 2.0);
    scheduleReferenceTimeout(() => {
      setActiveRefString((prev) => (prev === idx ? null : prev));
    }, 1800);
  };

  const handlePlayAllStrings = () => {
    stringsMidi.forEach((m, i) => {
      scheduleReferenceTimeout(() => {
        handlePlayStringRef(i, m + capo);
      }, i * 650);
    });
  };

  const adjustStringSemitone = (idx: number, delta: number) => {
    const next = [...stringsMidi];
    next[idx] = Math.max(24, Math.min(84, next[idx] + delta));
    onChangeCustomStrings(next);
  };

  const closestStringIdx = React.useMemo(() => {
    if (!detectedFreq || !micActive) return -1;
    const exactMidi = freqToMidi(detectedFreq, a4Freq);
    let bestIdx = -1;
    let bestDist = Infinity;
    stringsMidi.forEach((m, idx) => {
      const dist = Math.abs(exactMidi - (m + capo));
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = idx;
      }
    });
    return bestDist < 2.5 ? bestIdx : -1;
  }, [detectedFreq, micActive, stringsMidi, capo, a4Freq]);

  const inTune = micActive && detectedFreq !== null && Math.abs(cents) <= 0.5;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Left: Precision Chromatic Meter */}
      <div className="lg:col-span-6 rounded-2xl border border-white/[0.08] bg-[#111115] p-5 flex flex-col justify-between gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Radio className="h-4 w-4 text-amber-400" />
              Precision Chromatic Tuner
            </h2>
            <p className="text-xs text-zinc-500">
              Real-time microphone pitch detection + pure sine reference tones
            </p>
          </div>
          <button
            onClick={() => (micActive ? stopMic() : void startMic())}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              micActive
                ? 'bg-rose-500 text-white hover:bg-rose-600'
                : 'bg-zinc-100 text-zinc-950 hover:bg-white'
            }`}
          >
            {micActive ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            {micActive ? 'Stop Mic' : 'Enable Mic'}
          </button>
        </div>

        {micError && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {micError}
          </div>
        )}

        <div className="rounded-2xl border border-white/[0.07] bg-zinc-950/90 p-7 flex flex-col items-center gap-5">
          <div className="flex items-baseline gap-3">
            <span
              className={`font-display text-6xl font-bold tracking-tight transition ${
                inTune ? 'text-emerald-400' : 'text-zinc-100'
              }`}
            >
              {micActive ? detectedNote : '—'}
            </span>
            {micActive && detectedFreq && (
              <span className="font-mono text-sm text-zinc-500">{detectedFreq.toFixed(1)} Hz</span>
            )}
          </div>

          <div className="w-full max-w-md space-y-2">
            <div className="flex justify-between font-mono text-[10px] text-zinc-500">
              <span>-50¢</span>
              <span className={inTune ? 'text-emerald-400 font-bold' : 'text-zinc-300'}>
                {micActive && detectedFreq
                  ? inTune
                    ? 'IN TUNE'
                    : `${cents > 0 ? '+' : ''}${cents.toFixed(1)}¢`
                  : 'Play a string'}
              </span>
              <span>+50¢</span>
            </div>

            <div className="relative h-4 rounded-full bg-zinc-900 border border-white/[0.07] overflow-hidden">
              <div className="absolute left-[49.5%] right-[49.5%] top-0 bottom-0 bg-emerald-500/25 border-x border-emerald-500/55" />
              <div className="absolute left-1/2 top-0 bottom-0 w-px bg-zinc-500/60 -translate-x-1/2" />
              {micActive && detectedFreq && (
                <div
                  ref={needleRef}
                  className={`absolute top-0.5 bottom-0.5 w-2 -translate-x-1/2 rounded-full ${
                    inTune ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
              )}
            </div>
          </div>

          {closestStringIdx !== -1 && (
            <div className="rounded-lg border border-white/[0.08] bg-zinc-900 px-3 py-1 text-xs text-zinc-300">
              String {stringsMidi.length - closestStringIdx} ·{' '}
              <span className="font-mono font-bold text-amber-400">
                {midiToNoteName(stringsMidi[closestStringIdx] + capo)}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-zinc-950/70 px-4 py-2 text-xs">
          <div className="flex items-center gap-2 text-zinc-400">
            <span>A4 Calibration (430–450 Hz)</span>
            <button
              onClick={() => setA4Freq(Math.max(430, Math.round((a4Freq - 0.1) * 10) / 10))}
              className="rounded bg-zinc-900 border border-white/[0.08] p-1 hover:bg-zinc-800 cursor-pointer"
            >
              <Minus className="h-3 w-3" />
            </button>
            <input
              aria-label="Custom A4 reference frequency"
              type="number"
              min={430}
              max={450}
              step={0.1}
              value={a4Freq}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (Number.isFinite(next)) setA4Freq(Math.max(430, Math.min(450, next)));
              }}
              className="w-20 rounded bg-zinc-900 px-1 text-center font-mono font-semibold text-zinc-100 outline-none"
            />
            <button
              onClick={() => setA4Freq(Math.min(450, Math.round((a4Freq + 0.1) * 10) / 10))}
              className="rounded bg-zinc-900 border border-white/[0.08] p-1 hover:bg-zinc-800 cursor-pointer"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
          <div className="flex gap-1">
            {[430, 432, 435, 440, 445, 450].map((hz) => (
              <button
                key={hz}
                onClick={() => setA4Freq(hz)}
                className={`rounded-md px-2 py-0.5 font-mono text-[11px] cursor-pointer ${
                  a4Freq === hz
                    ? 'bg-zinc-200 text-zinc-950 font-bold'
                    : 'bg-zinc-900 text-zinc-500 hover:text-zinc-200'
                }`}
              >
                {hz}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right: All Tunings & Pegs */}
      <div className="lg:col-span-6 rounded-2xl border border-white/[0.08] bg-[#111115] p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-white">Tunings & Reference Pegs</h3>
            <p className="text-xs text-zinc-500">
              Syncs live across the Fretboard, CAGED shapes, and Chord Voicings.
            </p>
          </div>
          <button
            onClick={handlePlayAllStrings}
            className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition cursor-pointer"
          >
            <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
            Arpeggiate
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-1">
          {TUNING_PRESETS.map((preset) => {
            const active = selectedTuningId === preset.id;
            return (
              <button
                key={preset.id}
                onClick={() => onSelectTuningPreset(preset)}
                className={`text-left rounded-xl border px-3 py-2 transition cursor-pointer ${
                  active
                    ? 'border-amber-400/60 bg-amber-500/10 text-amber-200'
                    : 'border-white/[0.06] bg-zinc-950/70 text-zinc-300 hover:border-white/[0.15]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium truncate">{preset.name}</span>
                  <span className="text-[10px] font-mono text-zinc-600 shrink-0">
                    {preset.stringsMidi.length}s
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="space-y-2 rounded-xl border border-white/[0.06] bg-zinc-950/70 p-3">
          <div className="flex items-center justify-between text-[11px] text-zinc-500 mb-1">
            <span>            Click peg to hear its capo-adjusted reference tone</span>
            <button
              onClick={() => onSelectTuningPreset(TUNING_PRESETS[0])}
              className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" /> Standard
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {stringsMidi.map((midi, idx) => {
              const stringNum = stringsMidi.length - idx;
              const soundingMidi = midi + capo;
              const freq = midiToFreq(soundingMidi, a4Freq);
              const isHearing = activeRefString === idx;
              const isMicMatched = closestStringIdx === idx;
              return (
                <div
                  key={idx}
                  className={`flex items-center justify-between rounded-xl border px-2.5 py-2 transition ${
                    isHearing || isMicMatched
                      ? 'border-emerald-400/60 bg-emerald-500/10'
                      : 'border-white/[0.06] bg-zinc-900/70'
                  }`}
                >
                  <button
                    onClick={() => handlePlayStringRef(idx, soundingMidi)}
                    className="flex flex-col text-left cursor-pointer group"
                  >
                    <span className="text-[10px] text-zinc-500">Str {stringNum}</span>
                    <span className="font-mono text-sm font-bold text-zinc-100 group-hover:text-amber-300">
                      {noteName(mod12(soundingMidi))}
                      <sub className="text-[10px] text-zinc-500 ml-0.5">{Math.floor(soundingMidi / 12) - 1}</sub>
                    </span>
                    <span className="font-mono text-[10px] text-zinc-600">{freq.toFixed(1)} Hz</span>
                  </button>

                  <div className="flex flex-col gap-1">
                    <button
                      onClick={() => adjustStringSemitone(idx, 1)}
                      className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-700 cursor-pointer"
                    >
                      +
                    </button>
                    <button
                      onClick={() => adjustStringSemitone(idx, -1)}
                      className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-700 cursor-pointer"
                    >
                      -
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

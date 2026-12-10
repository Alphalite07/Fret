import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Circle,
  Layers,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Sliders,
  Timer,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { findChordVoicings } from '../engine/theory';
import { audioEngine } from '../engine/audioEngine';
import type { PedalboardState } from '../engine/audioEngine';

interface PracticeLooperProps {
  bpm: number;
  onChangeBpm: (bpm: number) => void;
  stringsMidi: number[];
}

interface LoopLayer {
  id: string;
  label: string;
  buffer: AudioBuffer;
  muted: boolean;
}

const CHORD_DRILL_PACKS = [
  { id: 'open', name: 'Open Chords', chords: ['G', 'C', 'D', 'Em', 'Am', 'C', 'G', 'D'] },
  { id: 'barre', name: 'CAGED Barre Mix', chords: ['F', 'Bb', 'C', 'Dm', 'Gm', 'C7', 'F', 'A'] },
  { id: 'jazz', name: 'Jazz ii–V–I–VI', chords: ['Dm7', 'G7', 'Cmaj7', 'A7', 'Dm7', 'G7', 'Em7', 'A7'] },
  { id: 'rock', name: 'Power & Slash Rock', chords: ['E5', 'G', 'D/F#', 'A5', 'C', 'D', 'E5', 'B7'] },
];

export const PracticeLooper: React.FC<PracticeLooperProps> = ({
  bpm,
  onChangeBpm,
  stringsMidi,
}) => {
  // 1. Pedalboard FX State
  const [fx, setFx] = useState<PedalboardState>(() => audioEngine.getPedalboardFX());

  const updateFx = (patch: Partial<PedalboardState>) => {
    setFx((prev) => {
      const next = { ...prev, ...patch };
      audioEngine.setPedalboardFX(next);
      return next;
    });
  };

  // 2. Audio Loop Station State
  const [loopBars, setLoopBars] = useState<1 | 2 | 4>(2);
  const [layers, setLayers] = useState<LoopLayer[]>([]);
  const [isLooperPlaying, setIsLooperPlaying] = useState(false);
  const [isRecordingLayer, setIsRecordingLayer] = useState(false);
  const [loopProgress, setLoopProgress] = useState(0); // 0..1
  const [looperMetronome, setLooperMetronome] = useState(true);
  const [looperError, setLooperError] = useState<string | null>(null);

  const layersRef = useRef(layers);
  const looperMetRef = useRef(looperMetronome);
  const bpmRef = useRef(bpm);
  useEffect(() => {
    layersRef.current = layers;
  }, [layers]);
  useEffect(() => {
    looperMetRef.current = looperMetronome;
  }, [looperMetronome]);
  useEffect(() => {
    bpmRef.current = bpm;
  }, [bpm]);

  // 3. Chord-Change Sight-Reading Trainer State
  const [drillPackId, setDrillPackId] = useState('open');
  const [drillRunning, setDrillRunning] = useState(false);
  const [drillIdx, setDrillIdx] = useState(0);
  const [drillBeat, setDrillBeat] = useState(0);
  const [drillAutoRamp, setDrillAutoRamp] = useState(true);

  const loopDurationMs = ((60 / bpm) * 4 * loopBars) * 1000;

  // Looper Playback & Metronome Engine
  useEffect(() => {
    if (!isLooperPlaying) {
      return;
    }

    const ctx = audioEngine.ensureContext();
    let cycleStart = performance.now();
    let lastBeatTriggered = -1;
    let firstCycleTriggered = false;

    const triggerLayers = () => {
      layersRef.current.forEach((l) => {
        if (!l.muted) audioEngine.playAudioBuffer(l.buffer, 0.9, ctx.currentTime + 0.02);
      });
    };

    triggerLayers();
    firstCycleTriggered = true;

    const id = window.setInterval(() => {
      const totalMs = ((60 / bpmRef.current) * 4 * loopBars) * 1000;
      const elapsed = performance.now() - cycleStart;
      if (elapsed >= totalMs) {
        cycleStart = performance.now();
        lastBeatTriggered = -1;
        triggerLayers();
      }
      const prog = Math.min(1, (performance.now() - cycleStart) / totalMs);
      setLoopProgress(prog);

      const totalBeats = 4 * loopBars;
      const currentBeat = Math.floor(prog * totalBeats);
      if (currentBeat !== lastBeatTriggered && firstCycleTriggered) {
        lastBeatTriggered = currentBeat;
        if (looperMetRef.current) {
          audioEngine.playMetronomeClick(currentBeat % 4 === 0, 0.45);
        }
      }
    }, 30);

    return () => window.clearInterval(id);
  }, [isLooperPlaying, loopBars]);

  const handleRecordLayer = async () => {
    if (isRecordingLayer) return;
    setLooperError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = audioEngine.ensureContext();
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setIsRecordingLayer(false);
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          const arrBuf = await blob.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arrBuf);
          const layerNum = layersRef.current.length + 1;
          setLayers((prev) => [
            ...prev,
            { id: `layer-${Date.now()}`, label: `Layer ${layerNum}`, buffer: decoded, muted: false },
          ]);
          setIsLooperPlaying(true);
        } catch (decodeErr) {
          setLooperError(
            decodeErr instanceof Error
              ? `Could not decode recorded audio (${decodeErr.message}).`
              : 'Could not decode recorded audio.'
          );
        }
      };

      setIsLooperPlaying(true);
      setIsRecordingLayer(true);
      recorder.start();
      window.setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop();
      }, loopDurationMs);
    } catch (err) {
      setIsRecordingLayer(false);
      setLooperError(
        err instanceof Error
          ? `Mic permission needed for audio looping (${err.message}).`
          : 'Mic permission needed for audio looping.'
      );
    }
  };

  // Chord-Change Sight-Reading Trainer Timer
  const activePack = CHORD_DRILL_PACKS.find((p) => p.id === drillPackId) ?? CHORD_DRILL_PACKS[0];
  useEffect(() => {
    if (!drillRunning) return;
    const beatMs = (60 / bpm) * 1000;
    let beat = 0;
    let idx = drillIdx;
    audioEngine.playChordComp(activePack.chords[idx % activePack.chords.length], (60 / bpm) * 3.6, 0.5, 'strum');
    audioEngine.playMetronomeClick(true, 0.5);

    const timer = window.setInterval(() => {
      beat = (beat + 1) % 4;
      setDrillBeat(beat);
      if (beat === 0) {
        idx = (idx + 1) % activePack.chords.length;
        setDrillIdx(idx);
        audioEngine.playChordComp(activePack.chords[idx], (60 / bpm) * 3.6, 0.5, 'strum');
        audioEngine.playMetronomeClick(true, 0.5);
        if (drillAutoRamp && idx % 4 === 0) {
          onChangeBpm(Math.min(180, bpm + 3));
        }
      } else {
        audioEngine.playMetronomeClick(false, 0.35);
      }
    }, beatMs);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drillRunning, drillPackId, bpm, drillAutoRamp]);

  const currDrillChord = activePack.chords[drillIdx % activePack.chords.length];
  const nextDrillChord = activePack.chords[(drillIdx + 1) % activePack.chords.length];
  const currVoicing = useMemo(
    () => findChordVoicings(currDrillChord, stringsMidi)[0] ?? null,
    [currDrillChord, stringsMidi]
  );

  return (
    <div className="space-y-5">
      {/* 1. Pedalboard FX Rack */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#0f1014] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
          <div>
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Sliders className="h-4 w-4 text-amber-400" />
              Studio Pedalboard FX Chain
            </h2>
            <p className="text-xs text-zinc-500">
              Shapes all fretboard notes, lick playback, riff tracks, and looper layers in real time.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { label: 'Studio Clean', patch: { drive: 0, chorus: 0.1, delayMix: 0.1, reverbMix: 0.2 } },
                { label: '80s Chorus', patch: { drive: 0.05, chorus: 0.65, delayMix: 0.25, reverbMix: 0.35 } },
                { label: 'Blues Edge', patch: { drive: 0.35, chorus: 0, delayMix: 0.15, reverbMix: 0.25 } },
                { label: 'Ambient Lead', patch: { drive: 0.6, chorus: 0.25, delayMix: 0.5, reverbMix: 0.65 } },
              ] as const
            ).map((preset) => (
              <button
                key={preset.label}
                onClick={() => updateFx(preset.patch)}
                className="rounded-lg border border-white/[0.07] bg-zinc-950 px-2.5 py-1 text-xs text-zinc-300 hover:border-amber-400/50 hover:text-white cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
            <button
              onClick={() => audioEngine.playGuitarChord([40, 47, 52, 56, 59, 64], 1.5, 0.3, 0.03)}
              className="flex items-center gap-1 rounded-lg bg-zinc-100 text-zinc-950 px-3 py-1 text-xs font-semibold hover:bg-white cursor-pointer"
            >
              <Volume2 className="h-3.5 w-3.5" /> Test Tone
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { name: 'Overdrive', color: 'border-rose-500/30', accent: 'accent-rose-400', val: fx.drive, key: 'drive' as const },
            { name: 'Analog Chorus', color: 'border-sky-500/30', accent: 'accent-sky-400', val: fx.chorus, key: 'chorus' as const },
            { name: 'Stereo Delay', color: 'border-emerald-500/30', accent: 'accent-emerald-400', val: fx.delayMix, key: 'delayMix' as const },
            { name: 'Hall Reverb', color: 'border-violet-500/30', accent: 'accent-violet-400', val: fx.reverbMix, key: 'reverbMix' as const },
          ].map((pedal) => (
            <div key={pedal.name} className={`rounded-xl border ${pedal.color} bg-zinc-950/80 p-3.5 space-y-2`}>
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-bold text-zinc-100">{pedal.name}</span>
                <span className="font-mono text-xs text-zinc-400">{Math.round(pedal.val * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={pedal.val}
                onChange={(e) => updateFx({ [pedal.key]: Number(e.target.value) })}
                className={`w-full ${pedal.accent}`}
              />
            </div>
          ))}
        </div>
      </section>

      {/* 2. Split Row: Audio Looper (6 cols) + Chord-Change Sight Trainer (6 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Quantized Audio Looper */}
        <section className="lg:col-span-6 rounded-2xl border border-white/[0.08] bg-[#0f1014] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
            <div>
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Layers className="h-4 w-4 text-emerald-400" />
                Live Guitar Audio Looper
              </h3>
              <p className="text-xs text-zinc-500">
                Record &amp; overdub real guitar/mic layers quantized to {bpm} BPM.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {([1, 2, 4] as const).map((b) => (
                <button
                  key={b}
                  onClick={() => setLoopBars(b)}
                  className={`rounded-md px-2 py-1 font-mono text-xs cursor-pointer ${
                    loopBars === b ? 'bg-zinc-100 text-zinc-950 font-bold' : 'bg-zinc-950 text-zinc-400 border border-white/[0.06]'
                  }`}
                >
                  {b}B
                </button>
              ))}
            </div>
          </div>

          {looperError && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              {looperError}
            </div>
          )}

          {/* Transport + Progress */}
          <div className="space-y-3 rounded-xl border border-white/[0.06] bg-zinc-950/80 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => void handleRecordLayer()}
                disabled={isRecordingLayer}
                className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                  isRecordingLayer
                    ? 'bg-rose-500 text-white animate-pulse'
                    : 'bg-rose-500/15 border border-rose-500/40 text-rose-300 hover:bg-rose-500/25'
                }`}
              >
                {isRecordingLayer ? <Mic className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5 fill-current" />}
                {isRecordingLayer ? 'Recording Layer...' : layers.length === 0 ? 'Record Loop' : 'Overdub Layer'}
              </button>

              <button
                onClick={() => setIsLooperPlaying((p) => !p)}
                disabled={layers.length === 0 && !isLooperPlaying}
                className="flex items-center gap-1.5 rounded-xl bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-40 cursor-pointer"
              >
                {isLooperPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                {isLooperPlaying ? 'Stop' : 'Play'}
              </button>

              <button
                onClick={() => setLooperMetronome((v) => !v)}
                className={`rounded-lg border px-2.5 py-2 text-xs cursor-pointer ${
                  looperMetronome ? 'border-amber-400/50 bg-amber-500/10 text-amber-300' : 'border-white/[0.06] text-zinc-500'
                }`}
              >
                Click
              </button>

              {layers.length > 0 && (
                <>
                  <button
                    onClick={() => setLayers((prev) => prev.slice(0, -1))}
                    className="rounded-lg border border-white/[0.08] px-2.5 py-2 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                    title="Undo last overdub"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      setIsLooperPlaying(false);
                      setLayers([]);
                    }}
                    className="rounded-lg border border-white/[0.08] px-2.5 py-2 text-xs text-rose-400 hover:bg-zinc-800 cursor-pointer"
                    title="Clear all layers"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>

            <div className="h-2 rounded-full bg-zinc-900 overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-all duration-75"
                style={{ width: `${Math.round((isLooperPlaying ? loopProgress : 0) * 100)}%` }}
              />
            </div>

            {layers.length > 0 ? (
              <div className="space-y-1.5 pt-1">
                {layers.map((layer) => (
                  <div
                    key={layer.id}
                    className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-zinc-900/80 px-3 py-1.5 text-xs"
                  >
                    <span className="font-mono text-zinc-200">{layer.label}</span>
                    <button
                      onClick={() =>
                        setLayers((prev) =>
                          prev.map((x) => (x.id === layer.id ? { ...x, muted: !x.muted } : x))
                        )
                      }
                      className="text-zinc-400 hover:text-white cursor-pointer"
                    >
                      {layer.muted ? <VolumeX className="h-3.5 w-3.5 text-rose-400" /> : <Volume2 className="h-3.5 w-3.5 text-emerald-400" />}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-zinc-500">
                No layers recorded yet. Click &ldquo;Record Loop&rdquo; and play a {loopBars}-bar progression into your mic or audio interface.
              </p>
            )}
          </div>
        </section>

        {/* Chord-Change Sight-Reading & Rhythm Trainer */}
        <section className="lg:col-span-6 rounded-2xl border border-white/[0.08] bg-[#0f1014] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
            <div>
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Timer className="h-4 w-4 text-sky-400" />
                Chord-Change Sight Trainer
              </h3>
              <p className="text-xs text-zinc-500">
                Build fast chord transitions with live beat countdown &amp; speed ramp.
              </p>
            </div>
            <select
              value={drillPackId}
              onChange={(e) => {
                setDrillPackId(e.target.value);
                setDrillIdx(0);
              }}
              className="rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200"
            >
              {CHORD_DRILL_PACKS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-xl border border-white/[0.06] bg-zinc-950/80 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setDrillRunning((r) => !r)}
                  className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer ${
                    drillRunning ? 'bg-rose-500 text-white' : 'bg-zinc-100 text-zinc-950'
                  }`}
                >
                  {drillRunning ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                  {drillRunning ? 'Stop Drill' : 'Start Drill'}
                </button>
                <span className="font-mono text-xs text-amber-400 font-bold">{bpm} BPM</span>
              </div>

              <button
                onClick={() => setDrillAutoRamp((v) => !v)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer ${
                  drillAutoRamp ? 'border-emerald-400/50 bg-emerald-500/10 text-emerald-300' : 'border-white/[0.06] text-zinc-500'
                }`}
              >
                Auto-Ramp (+3 BPM)
              </button>
            </div>

            {/* Active vs Next Chord Display */}
            <div className="grid grid-cols-2 gap-3 items-center">
              <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-4 text-center">
                <div className="text-[10px] font-mono uppercase text-amber-300/80">Play Now</div>
                <div className="font-display text-4xl font-bold text-white mt-1">{currDrillChord}</div>
                {currVoicing && (
                  <div className="font-mono text-[11px] text-amber-200/80 mt-1">
                    {currVoicing.frets.map((f) => (f === null ? 'x' : f)).join(' ')}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-white/[0.07] bg-zinc-900/70 p-4 text-center">
                <div className="text-[10px] font-mono uppercase text-zinc-500">Up Next ({4 - drillBeat}b)</div>
                <div className="font-display text-3xl font-bold text-zinc-300 mt-1">{nextDrillChord}</div>
                <div className="flex justify-center gap-1.5 mt-3">
                  {[0, 1, 2, 3].map((b) => (
                    <span
                      key={b}
                      className={`h-2.5 w-2.5 rounded-full ${
                        drillRunning && drillBeat === b
                          ? b === 0
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                          : 'bg-zinc-800'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

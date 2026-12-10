import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Circle,
  Disc3,
  Layers,
  Mic,
  MicOff,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Sliders,
  Timer,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { NOTES_SHARP, findChordVoicings } from '../engine/theory';
import { audioEngine } from '../engine/audioEngine';
import type { AmpEQState, CabinetType, PedalboardState } from '../engine/audioEngine';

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

type PracticeSubTab = 'amp' | 'looper' | 'rhythm' | 'mastery';

const CHORD_DRILL_PACKS = [
  { id: 'open', name: 'Open Chords', chords: ['G', 'C', 'D', 'Em', 'Am', 'C', 'G', 'D'] },
  { id: 'barre', name: 'CAGED Barre Mix', chords: ['F', 'Bb', 'C', 'Dm', 'Gm', 'C7', 'F', 'A'] },
  { id: 'jazz', name: 'Jazz ii–V–I–VI', chords: ['Dm7', 'G7', 'Cmaj7', 'A7', 'Dm7', 'G7', 'Em7', 'A7'] },
  { id: 'rock', name: 'Power & Slash Rock', chords: ['E5', 'G', 'D/F#', 'A5', 'C', 'D', 'E5', 'B7'] },
];

const ROUTINE_PLANS: Record<string, { title: string; blocks: { mins: number; task: string }[] }> = {
  blues: {
    title: 'Blues & Expressive Soloing (20m)',
    blocks: [
      { mins: 5, task: 'Warmup: E Minor Pentatonic Box 1 + Blues b5 bends' },
      { mins: 5, task: 'CAGED Bridge slides between E-Shape & D-Shape' },
      { mins: 10, task: 'Trading 4s jam over 12-Bar Blues in A @ 96 BPM' },
    ],
  },
  shred: {
    title: 'Speed & 3NPS Technique (25m)',
    blocks: [
      { mins: 5, task: 'Ghost Metronome 16th-note alternate picking warmup' },
      { mins: 10, task: '3-Notes-Per-String Legato & Pedal-Tone Shred with Speed Ramp' },
      { mins: 10, task: 'String-Skipping & Two-Hand Tapping arpeggios in TAB Studio' },
    ],
  },
  neosoul: {
    title: 'Neo-Soul & R&B Chords (20m)',
    blocks: [
      { mins: 7, task: 'Shell (1-3-7) & Drop-2 voicings across CAGED shapes' },
      { mins: 6, task: 'Hendrix Double-Stops & Funk Chuck strumming over Am9–Dm7' },
      { mins: 7, task: 'Improvise in A Dorian with Modal Drone active' },
    ],
  },
  songwriter: {
    title: 'Songwriting Session (30m)',
    blocks: [
      { mins: 10, task: 'Draft Verse + Chorus in Song Maker using Smart Chord Suggester' },
      { mins: 10, task: 'Record 8-step Guitar Riff + write lyrics with Syllable Counter' },
      { mins: 10, task: 'Export multi-track .MID & .WAV demo' },
    ],
  },
};

export const PracticeLooper: React.FC<PracticeLooperProps> = ({
  bpm,
  onChangeBpm,
  stringsMidi,
}) => {
  const [subTab, setSubTab] = useState<PracticeSubTab>('amp');

  // 1. Pedalboard + Live Amp Sim State
  const [fx, setFx] = useState<PedalboardState>(() => audioEngine.getPedalboardFX());
  const [ampEq, setAmpEq] = useState<AmpEQState>({
    bass: 2,
    mid: 0,
    treble: 3,
    cab: 'clean-twin',
  });
  const [liveAmpOn, setLiveAmpOn] = useState(false);
  const [liveAmpErr, setLiveAmpErr] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      audioEngine.stopLiveAmp();
    };
  }, []);

  const updateFx = (patch: Partial<PedalboardState>) => {
    setFx((prev) => {
      const next = { ...prev, ...patch };
      audioEngine.setPedalboardFX(next);
      return next;
    });
  };

  const updateEq = (patch: Partial<AmpEQState>) => {
    setAmpEq((prev) => {
      const next = { ...prev, ...patch };
      audioEngine.setLiveAmpEQ(next);
      return next;
    });
  };

  const toggleLiveAmp = async () => {
    setLiveAmpErr(null);
    if (liveAmpOn) {
      audioEngine.stopLiveAmp();
      setLiveAmpOn(false);
      return;
    }
    try {
      await audioEngine.startLiveAmp(ampEq);
      setLiveAmpOn(true);
    } catch (err) {
      setLiveAmpErr(
        err instanceof Error
          ? `Audio input unavailable (${err.message}). Use Test Tone or connect a mic/interface.`
          : 'Audio input permission denied.'
      );
      setLiveAmpOn(false);
    }
  };

  // 2. Audio Loop Station State
  const [loopBars, setLoopBars] = useState<1 | 2 | 4>(2);
  const [layers, setLayers] = useState<LoopLayer[]>([]);
  const [isLooperPlaying, setIsLooperPlaying] = useState(false);
  const [isRecordingLayer, setIsRecordingLayer] = useState(false);
  const [loopProgress, setLoopProgress] = useState(0);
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

  const loopDurationMs = ((60 / bpm) * 4 * loopBars) * 1000;

  useEffect(() => {
    if (!isLooperPlaying) return;

    const ctx = audioEngine.ensureContext();
    let cycleStart = performance.now();
    let lastBeatTriggered = -1;

    const triggerLayers = () => {
      layersRef.current.forEach((l) => {
        if (!l.muted) audioEngine.playAudioBuffer(l.buffer, 0.9, ctx.currentTime + 0.02);
      });
    };

    triggerLayers();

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
      if (currentBeat !== lastBeatTriggered) {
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
              ? `Could not decode audio (${decodeErr.message}).`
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

  // 3. Ghost Metronome & Subdivision Trainer
  const [ghostRunning, setGhostRunning] = useState(false);
  const [ghostPattern, setGhostPattern] = useState<'none' | '3+1' | '2+2'>('3+1');
  const [subdivision, setSubdivision] = useState<1 | 2 | 3 | 4>(1);
  const [ghostBarNum, setGhostBarNum] = useState(0);
  const [ghostBeatNum, setGhostBeatNum] = useState(0);

  useEffect(() => {
    if (!ghostRunning) return;
    const subMs = (60 / bpm / subdivision) * 1000;
    let tick = 0;

    const id = window.setInterval(() => {
      const totalSubsPerBar = 4 * subdivision;
      const barIdx = Math.floor(tick / totalSubsPerBar);
      const subInBar = tick % totalSubsPerBar;
      const beatInBar = Math.floor(subInBar / subdivision);
      const isBeatBoundary = subInBar % subdivision === 0;

      const cycleLen = 4;
      const posInCycle = barIdx % cycleLen;
      const isMutedBar =
        (ghostPattern === '3+1' && posInCycle === 3) ||
        (ghostPattern === '2+2' && posInCycle >= 2);

      setGhostBarNum(posInCycle + 1);
      setGhostBeatNum(beatInBar);

      if (!isMutedBar) {
        audioEngine.playMetronomeClick(beatInBar === 0 && isBeatBoundary, isBeatBoundary ? 0.65 : 0.28);
      }
      tick++;
    }, subMs);

    return () => window.clearInterval(id);
  }, [ghostRunning, bpm, ghostPattern, subdivision]);

  // 4. Chord-Change Trainer + 12-Key Mastery Tracker
  const [drillPackId, setDrillPackId] = useState('open');
  const [drillRunning, setDrillRunning] = useState(false);
  const [drillIdx, setDrillIdx] = useState(0);
  const [drillBeat, setDrillBeat] = useState(0);
  const [drillAutoRamp, setDrillAutoRamp] = useState(true);
  const [routineKey, setRoutineKey] = useState<string>('blues');
  const [masteredKeys, setMasteredKeys] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('fretlab_mastered_keys');
      return raw ? (JSON.parse(raw) as string[]) : ['A', 'E', 'G'];
    } catch {
      return ['A', 'E', 'G'];
    }
  });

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

  const toggleMasteredKey = (note: string) => {
    setMasteredKeys((prev) => {
      const next = prev.includes(note) ? prev.filter((x) => x !== note) : [...prev, note];
      try {
        localStorage.setItem('fretlab_mastered_keys', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const currDrillChord = activePack.chords[drillIdx % activePack.chords.length];
  const nextDrillChord = activePack.chords[(drillIdx + 1) % activePack.chords.length];
  const currVoicing = useMemo(
    () => findChordVoicings(currDrillChord, stringsMidi)[0] ?? null,
    [currDrillChord, stringsMidi]
  );

  const activeRoutine = ROUTINE_PLANS[routineKey] ?? ROUTINE_PLANS.blues;

  return (
    <div className="space-y-5">
      {/* Spacious Room Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#0f1014] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-950 p-0.5 border border-white/[0.06]">
          {(
            [
              { id: 'amp', label: 'Pedalboard & Live Amp', icon: Sliders },
              { id: 'looper', label: 'Audio Loop Station', icon: Disc3 },
              { id: 'rhythm', label: 'Ghost Metronome', icon: Radio },
              { id: 'mastery', label: 'Chord Drill & Mastery', icon: Award },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id)}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  subTab === t.id
                    ? 'bg-zinc-100 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="font-mono text-xs text-zinc-400">
          Mastered Keys: <strong className="text-emerald-400">{masteredKeys.length}/12</strong>
        </div>
      </div>

      {/* 1. PEDALBOARD & LIVE AMP SIM */}
      {subTab === 'amp' && (
        <div className="space-y-5">
          {/* Live Input Amp & Cab IR */}
          <section className="rounded-2xl border border-white/[0.08] bg-[#0f1014] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Live Guitar Amp Simulator &amp; 3-Band EQ
                </h3>
                <p className="text-xs text-zinc-500">
                  Route your guitar interface or mic live through Cabinet Speaker EQ and the Pedalboard FX chain.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={ampEq.cab}
                  onChange={(e) => updateEq({ cab: e.target.value as CabinetType })}
                  className="rounded-lg border border-white/[0.08] bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200"
                >
                  <option value="clean-twin">Cab: Clean Twin 2x12</option>
                  <option value="vintage-4x12">Cab: Vintage 4x12</option>
                  <option value="acoustic-di">Cab: Acoustic Full-Range</option>
                </select>
                <button
                  onClick={() => void toggleLiveAmp()}
                  className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer ${
                    liveAmpOn ? 'bg-emerald-400 text-zinc-950' : 'bg-zinc-100 text-zinc-950 hover:bg-white'
                  }`}
                >
                  {liveAmpOn ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  {liveAmpOn ? 'Amp Monitor ON' : 'Plug In / Monitor'}
                </button>
              </div>
            </div>

            {liveAmpErr && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                {liveAmpErr}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { label: 'Bass (120Hz)', val: ampEq.bass, key: 'bass' as const },
                { label: 'Mid (780Hz)', val: ampEq.mid, key: 'mid' as const },
                { label: 'Treble (3.2kHz)', val: ampEq.treble, key: 'treble' as const },
              ].map((band) => (
                <div key={band.key} className="rounded-xl border border-white/[0.06] bg-zinc-950/80 p-3.5 space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-zinc-200">{band.label}</span>
                    <span className="font-mono text-amber-400">
                      {band.val > 0 ? `+${band.val}` : band.val} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={1}
                    value={band.val}
                    onChange={(e) => updateEq({ [band.key]: Number(e.target.value) })}
                    className="w-full accent-amber-400"
                  />
                </div>
              ))}
            </div>
          </section>

          {/* Pedalboard FX Stompboxes */}
          <section className="rounded-2xl border border-white/[0.08] bg-[#0f1014] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Sliders className="h-4 w-4 text-amber-400" />
                Pedalboard Effects
              </h3>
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
                    className="rounded-lg border border-white/[0.07] bg-zinc-950 px-2.5 py-1 text-xs text-zinc-300 hover:border-amber-400/50 cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
                <button
                  onClick={() => audioEngine.playGuitarChord([40, 47, 52, 56, 59, 64], 1.5, 0.3, 0.03)}
                  className="flex items-center gap-1 rounded-lg bg-zinc-100 text-zinc-950 px-3 py-1 text-xs font-semibold hover:bg-white cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5" /> Test Chord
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
        </div>
      )}

      {/* 2. AUDIO LOOP STATION */}
      {subTab === 'looper' && (
        <section className="rounded-2xl border border-white/[0.08] bg-[#0f1014] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
            <div>
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Layers className="h-4 w-4 text-emerald-400" />
                Live Guitar Audio Loop Station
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
                  className={`rounded-md px-2.5 py-1 font-mono text-xs cursor-pointer ${
                    loopBars === b ? 'bg-zinc-100 text-zinc-950 font-bold' : 'bg-zinc-950 text-zinc-400 border border-white/[0.06]'
                  }`}
                >
                  {b} Bars
                </button>
              ))}
            </div>
          </div>

          {looperError && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              {looperError}
            </div>
          )}

          <div className="space-y-4 rounded-xl border border-white/[0.06] bg-zinc-950/80 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => void handleRecordLayer()}
                disabled={isRecordingLayer}
                className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer ${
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
                className="flex items-center gap-1.5 rounded-xl bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-40 cursor-pointer"
              >
                {isLooperPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                {isLooperPlaying ? 'Stop' : 'Play'}
              </button>

              <button
                onClick={() => setLooperMetronome((v) => !v)}
                className={`rounded-lg border px-3 py-2 text-xs cursor-pointer ${
                  looperMetronome ? 'border-amber-400/50 bg-amber-500/10 text-amber-300' : 'border-white/[0.06] text-zinc-500'
                }`}
              >
                Click {looperMetronome ? 'ON' : 'OFF'}
              </button>

              {layers.length > 0 && (
                <>
                  <button
                    onClick={() => setLayers((prev) => prev.slice(0, -1))}
                    className="rounded-lg border border-white/[0.08] px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                    title="Undo last layer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      setIsLooperPlaying(false);
                      setLayers([]);
                    }}
                    className="rounded-lg border border-white/[0.08] px-3 py-2 text-xs text-rose-400 hover:bg-zinc-800 cursor-pointer"
                    title="Clear all"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>

            <div className="h-2.5 rounded-full bg-zinc-900 overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-all duration-75"
                style={{ width: `${Math.round((isLooperPlaying ? loopProgress : 0) * 100)}%` }}
              />
            </div>

            {layers.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {layers.map((layer) => (
                  <div
                    key={layer.id}
                    className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-zinc-900/80 px-3 py-2 text-xs"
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
                      {layer.muted ? <VolumeX className="h-4 w-4 text-rose-400" /> : <Volume2 className="h-4 w-4 text-emerald-400" />}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                Click &ldquo;Record Loop&rdquo; and play a {loopBars}-bar riff or chord progression. Recorded layers automatically loop in sync and pass through your Pedalboard FX!
              </p>
            )}
          </div>
        </section>
      )}

      {/* 3. GHOST METRONOME & INTERNAL CLOCK */}
      {subTab === 'rhythm' && (
        <section className="rounded-2xl border border-white/[0.08] bg-[#0f1014] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
            <div>
              <h3 className="font-display text-base font-bold text-white">
                Ghost Metronome &amp; Subdivision Trainer
              </h3>
              <p className="text-xs text-zinc-500">
                Mute bars periodically so you develop rock-solid internal time without relying on the click.
              </p>
            </div>
            <button
              onClick={() => setGhostRunning((r) => !r)}
              className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer ${
                ghostRunning ? 'bg-rose-500 text-white' : 'bg-zinc-100 text-zinc-950'
              }`}
            >
              {ghostRunning ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
              {ghostRunning ? 'Stop Click' : 'Start Trainer'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl border border-white/[0.06] bg-zinc-950/80 p-4 space-y-2">
              <span className="text-xs font-semibold text-zinc-300">Ghost Bars Cycle</span>
              <div className="flex flex-col gap-1.5">
                {(
                  [
                    { id: 'none', label: 'Continuous Click (Every Bar)' },
                    { id: '3+1', label: '3 Bars Click + 1 Bar Silent' },
                    { id: '2+2', label: '2 Bars Click + 2 Bars Silent' },
                  ] as const
                ).map((g) => (
                  <button
                    key={g.id}
                    onClick={() => setGhostPattern(g.id)}
                    className={`rounded-lg border px-3 py-2 text-left text-xs cursor-pointer ${
                      ghostPattern === g.id
                        ? 'border-amber-400/50 bg-amber-500/15 text-amber-200 font-semibold'
                        : 'border-white/[0.06] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-zinc-950/80 p-4 space-y-2">
              <span className="text-xs font-semibold text-zinc-300">Subdivision Click</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { s: 1, label: 'Quarter (1/4)' },
                    { s: 2, label: 'Eighth (1/8)' },
                    { s: 3, label: 'Triplets (3)' },
                    { s: 4, label: '16ths (1/16)' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.s}
                    onClick={() => setSubdivision(item.s)}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-mono cursor-pointer ${
                      subdivision === item.s
                        ? 'border-sky-400/50 bg-sky-500/15 text-sky-200 font-semibold'
                        : 'border-white/[0.06] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-zinc-950/80 p-4 flex flex-col items-center justify-center gap-3">
              <span className="text-[11px] font-mono uppercase text-zinc-500">
                Bar {ghostRunning ? ghostBarNum : '—'} of 4
              </span>
              <div className="flex gap-2">
                {[0, 1, 2, 3].map((b) => (
                  <div
                    key={b}
                    className={`h-4 w-4 rounded-full transition ${
                      ghostRunning && ghostBeatNum === b
                        ? b === 0
                          ? 'bg-amber-400 scale-125'
                          : 'bg-emerald-400'
                        : 'bg-zinc-800'
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={40}
                  max={200}
                  value={bpm}
                  onChange={(e) => onChangeBpm(Number(e.target.value))}
                  className="w-28 accent-zinc-200"
                />
                <span className="font-mono text-sm font-bold text-amber-400">{bpm} BPM</span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 4. CHORD DRILL, 12-KEY MASTERY & ROUTINE GENERATOR */}
      {subTab === 'mastery' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Chord-Change Sight Trainer (6 cols) */}
          <section className="lg:col-span-6 rounded-2xl border border-white/[0.08] bg-[#0f1014] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <Timer className="h-4 w-4 text-sky-400" />
                  Chord-Change Sight Trainer
                </h3>
                <p className="text-xs text-zinc-500">
                  Switch cleanly before beat 1 arrives.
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
                    {drillRunning ? 'Stop' : 'Start Drill'}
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

          {/* Right: 12-Key Mastery & Routine Generator (6 cols) */}
          <section className="lg:col-span-6 rounded-2xl border border-white/[0.08] bg-[#0f1014] p-5 space-y-4">
            <div className="border-b border-white/[0.06] pb-3">
              <h3 className="font-display text-base font-bold text-white">
                12-Key Mastery Tracker &amp; Daily Routine
              </h3>
              <p className="text-xs text-zinc-500">
                Check off keys as you master all 5 CAGED shapes inside them.
              </p>
            </div>

            <div className="grid grid-cols-6 gap-1.5">
              {NOTES_SHARP.map((n) => {
                const done = masteredKeys.includes(n);
                return (
                  <button
                    key={n}
                    onClick={() => toggleMasteredKey(n)}
                    className={`flex items-center justify-center gap-1 rounded-lg border py-2 font-mono text-xs font-bold cursor-pointer transition ${
                      done
                        ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/[0.06] bg-zinc-950 text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    {done && <CheckCircle2 className="h-3 w-3" />}
                    {n}
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-zinc-950/80 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-300">{activeRoutine.title}</span>
                <select
                  value={routineKey}
                  onChange={(e) => setRoutineKey(e.target.value)}
                  className="rounded-md border border-white/[0.08] bg-zinc-900 px-2 py-1 text-xs text-zinc-200"
                >
                  <option value="blues">Focus: Blues Soloing</option>
                  <option value="shred">Focus: Speed &amp; 3NPS</option>
                  <option value="neosoul">Focus: Neo-Soul &amp; R&amp;B</option>
                  <option value="songwriter">Focus: Songwriting</option>
                </select>
              </div>
              <div className="space-y-1.5">
                {activeRoutine.blocks.map((b, i) => (
                  <div key={i} className="flex items-start gap-2.5 text-xs">
                    <span className="rounded bg-zinc-900 border border-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-amber-400 shrink-0">
                      {b.mins}m
                    </span>
                    <span className="text-zinc-300">{b.task}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

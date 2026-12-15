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
import { readStoredArray, writeStoredArray } from '../engine/storage';
import { startLookaheadScheduler } from '../engine/lookaheadScheduler';
import { StudioKnob } from './StudioKnob';

interface PracticeLooperProps {
  bpm: number;
  onChangeBpm: (bpm: number) => void;
  stringsMidi: number[];
  onRegisterLooperControls?: (controls: {
    recordLayer: () => void;
    overdubLayer: () => void;
  }) => void;
}

interface LoopLayer {
  id: string;
  label: string;
  buffer: AudioBuffer;
  muted: boolean;
  volume: number;
}

type PracticeSubTab = 'amp' | 'looper' | 'rhythm' | 'mastery';

function stopRecordingResources(
  streamRef: { current: MediaStream | null },
  recorderRef: { current: MediaRecorder | null },
  timerRef: { current: number | null }
) {
  if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  timerRef.current = null;
  if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
  streamRef.current?.getTracks().forEach((track) => track.stop());
  streamRef.current = null;
}

function advanceGeneration(ref: { current: number }): number {
  ref.current += 1;
  return ref.current;
}

function assignRef<T>(ref: { current: T }, value: T): void {
  ref.current = value;
}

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
  onRegisterLooperControls,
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
  const liveAmpGenerationRef = useRef(0);

  useEffect(() => {
    return () => {
      liveAmpGenerationRef.current += 1;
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
    const generation = ++liveAmpGenerationRef.current;
    try {
      await audioEngine.startLiveAmp(ampEq);
      if (generation !== liveAmpGenerationRef.current || subTab !== 'amp') {
        return;
      }
      setLiveAmpOn(true);
    } catch (err) {
      if (generation === liveAmpGenerationRef.current && mountedRef.current) {
        setLiveAmpErr(
          err instanceof Error
            ? `Audio input unavailable (${err.message}). Use Test Tone or connect a mic/interface.`
            : 'Audio input permission denied.'
        );
        setLiveAmpOn(false);
      }
    }
  };

  const handleSubTabChange = (next: PracticeSubTab) => {
    if (next !== 'amp') {
      liveAmpGenerationRef.current += 1;
      audioEngine.stopLiveAmp();
      if (liveAmpOn) {
        setLiveAmpOn(false);
      }
    }
    if (next !== 'looper') {
      advanceGeneration(recordingGenerationRef);
      if (isRecordingLayer) {
        stopRecordingResources(recordingStreamRef, recorderRef, recordingTimerRef);
        setIsRecordingLayer(false);
      }
    }
    setSubTab(next);
  };

  // 2. Audio Loop Station State
  const [loopBars, setLoopBars] = useState<1 | 2 | 4>(2);
  const [layers, setLayers] = useState<LoopLayer[]>([]);
  const [isLooperPlaying, setIsLooperPlaying] = useState(false);
  const [isRecordingLayer, setIsRecordingLayer] = useState(false);
  const loopProgressRef = useRef<HTMLDivElement | null>(null);
  const [looperMetronome, setLooperMetronome] = useState(true);
  const [looperError, setLooperError] = useState<string | null>(null);
  const [inputLatencyMs, setInputLatencyMs] = useState(0);

  const layersRef = useRef(layers);
  const looperMetRef = useRef(looperMetronome);
  const bpmRef = useRef(bpm);
  const loopSourcesRef = useRef(new Set<AudioBufferSourceNode>());
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingGenerationRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    layersRef.current = layers;
  }, [layers]);
  useEffect(() => {
    looperMetRef.current = looperMetronome;
  }, [looperMetronome]);
  useEffect(() => {
    bpmRef.current = bpm;
  }, [bpm]);

  useEffect(() => {
    mountedRef.current = true;
    const activeLoopSources = loopSourcesRef.current;
    return () => {
      mountedRef.current = false;
      advanceGeneration(recordingGenerationRef);
      activeLoopSources.forEach((source) => {
        try { source.stop(); } catch { /* source may have ended */ }
      });
      activeLoopSources.clear();
      stopRecordingResources(recordingStreamRef, recorderRef, recordingTimerRef);
      audioEngine.stopLiveAmp();
    };
  }, []);

  const loopDurationMs = ((60 / bpm) * 4 * loopBars) * 1000;

  useEffect(() => {
    if (!isLooperPlaying) return;

    const ctx = audioEngine.ensureContext();
    const activeLoopSources = loopSourcesRef.current;
    const latencySec = inputLatencyMs / 1000;
    const cycleStart = ctx.currentTime + 0.05 + latencySec;
    let nextCycleAt = cycleStart;
    let nextBeatAt = cycleStart - latencySec;
    let beatInLoop = 0;
    const stopScheduler = startLookaheadScheduler(ctx, (horizon) => {
      const currentCycleDur = (60 / bpmRef.current) * 4 * loopBars;
      while (nextCycleAt - latencySec < horizon) {
        layersRef.current.forEach((layer) => {
          if (!layer.muted) {
            const source = audioEngine.playAudioBuffer(layer.buffer, 0.9 * layer.volume, nextCycleAt - latencySec);
            if (source) {
              loopSourcesRef.current.add(source);
              source.addEventListener('ended', () => loopSourcesRef.current.delete(source), { once: true });
            }
          }
        });
        nextCycleAt += currentCycleDur;
      }
      const beatSec = 60 / bpmRef.current;
      while (nextBeatAt < horizon) {
        if (looperMetRef.current) {
          audioEngine.playMetronomeClick(beatInLoop % 4 === 0, 0.45, nextBeatAt);
        }
        nextBeatAt += beatSec;
        beatInLoop = (beatInLoop + 1) % (4 * loopBars);
      }
    }, (audioTime) => {
      const elapsed = Math.max(0, audioTime - (cycleStart - latencySec));
      const duration = (60 / bpmRef.current) * 4 * loopBars;
      const progress = (elapsed % duration) / duration;
      if (loopProgressRef.current) {
        loopProgressRef.current.style.width = `${Math.round(progress * 100)}%`;
      }
    });

    return () => {
      stopScheduler();
      activeLoopSources.forEach((source) => {
        try { source.stop(); } catch { /* source may have ended */ }
      });
      activeLoopSources.clear();
    };
  }, [isLooperPlaying, loopBars, inputLatencyMs]);

  const handleRecordLayer = async () => {
    if (isRecordingLayer) return;
    setLooperError(null);
    const generation = advanceGeneration(recordingGenerationRef);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current || generation !== recordingGenerationRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      assignRef(recordingStreamRef, stream);
      const ctx = audioEngine.ensureContext();
      const recorder = new MediaRecorder(stream);
      assignRef(recorderRef, recorder);
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = async () => {
        stopRecordingResources(recordingStreamRef, recorderRef, recordingTimerRef);
        if (!mountedRef.current || generation !== recordingGenerationRef.current) return;
        setIsRecordingLayer(false);
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          const arrBuf = await blob.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arrBuf);
          if (!mountedRef.current || generation !== recordingGenerationRef.current) return;
          const layerNum = layersRef.current.length + 1;
          setLayers((prev) => [
            ...prev,
            { id: `layer-${Date.now()}`, label: `Layer ${layerNum}`, buffer: decoded, muted: false, volume: 1 },
          ]);
          setIsLooperPlaying(true);
        } catch (decodeErr) {
          if (!mountedRef.current || generation !== recordingGenerationRef.current) return;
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
      assignRef(recordingTimerRef, window.setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop();
      }, loopDurationMs));
    } catch (err) {
      stopRecordingResources(recordingStreamRef, recorderRef, recordingTimerRef);
      if (mountedRef.current && generation === recordingGenerationRef.current) {
        setIsRecordingLayer(false);
        setLooperError(
          err instanceof Error
            ? `Mic permission needed for audio looping (${err.message}).`
            : 'Mic permission needed for audio looping.'
        );
      }
    }
  };

  // Ref mirror of handleRecordLayer for external MIDI action dispatch
  const handleRecordLayerRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    handleRecordLayerRef.current = () => {
      void handleRecordLayer();
    };
  });

  useEffect(() => {
    if (!onRegisterLooperControls) return;
    onRegisterLooperControls({
      recordLayer: () => {
        void handleRecordLayerRef.current?.();
      },
      overdubLayer: () => {
        void handleRecordLayerRef.current?.();
      },
    });
  }, [onRegisterLooperControls]);

  // 3. Ghost Metronome & Subdivision Trainer
  const [ghostRunning, setGhostRunning] = useState(false);
  const [ghostPattern, setGhostPattern] = useState<'none' | '3+1' | '2+2'>('3+1');
  const [subdivision, setSubdivision] = useState<1 | 2 | 3 | 4>(1);
  const [ghostBarNum, setGhostBarNum] = useState(0);
  const [ghostBeatNum, setGhostBeatNum] = useState(0);

  useEffect(() => {
    if (!ghostRunning) return;
    const ctx = audioEngine.ensureContext();
    let tick = 0;
    let nextTime = ctx.currentTime + 0.03;
    const visuals: { at: number; bar: number; beat: number }[] = [];
    const stopScheduler = startLookaheadScheduler(ctx, (horizon) => {
      const totalSubsPerBar = 4 * subdivision;
      while (nextTime < horizon) {
        const subSec = 60 / bpmRef.current / subdivision;
        const barIdx = Math.floor(tick / totalSubsPerBar);
        const subInBar = tick % totalSubsPerBar;
        const beatInBar = Math.floor(subInBar / subdivision);
        const isBeatBoundary = subInBar % subdivision === 0;
        const posInCycle = barIdx % 4;
        const isMutedBar =
          (ghostPattern === '3+1' && posInCycle === 3) ||
          (ghostPattern === '2+2' && posInCycle >= 2);
        visuals.push({ at: nextTime, bar: posInCycle + 1, beat: beatInBar });
        if (!isMutedBar) {
          audioEngine.playMetronomeClick(
            beatInBar === 0 && isBeatBoundary,
            isBeatBoundary ? 0.65 : 0.28,
            nextTime
          );
        }
        nextTime += subSec;
        tick++;
      }
    }, () => {
      const current = ctx.currentTime;
      while (visuals.length && visuals[0].at <= current + 0.015) {
        const visual = visuals.shift()!;
        setGhostBarNum(visual.bar);
        setGhostBeatNum(visual.beat);
      }
    });

    return stopScheduler;
  }, [ghostRunning, ghostPattern, subdivision]);

  // 4. Chord-Change Trainer + 12-Key Mastery Tracker
  const [drillPackId, setDrillPackId] = useState('open');
  const [drillRunning, setDrillRunning] = useState(false);
  const [drillIdx, setDrillIdx] = useState(0);
  const [drillBeat, setDrillBeat] = useState(0);
  const [drillAutoRamp, setDrillAutoRamp] = useState(true);
  const [routineKey, setRoutineKey] = useState<string>('blues');
  const [masteredKeys, setMasteredKeys] = useState<string[]>(() =>
    readStoredArray('fretlab_mastered_keys', (value): value is string => typeof value === 'string', ['A', 'E', 'G'])
  );

  const activePack = CHORD_DRILL_PACKS.find((p) => p.id === drillPackId) ?? CHORD_DRILL_PACKS[0];
  const drillIdxRef = useRef(drillIdx);
  const onChangeBpmRef = useRef(onChangeBpm);
  useEffect(() => {
    drillIdxRef.current = drillIdx;
    onChangeBpmRef.current = onChangeBpm;
  }, [drillIdx, onChangeBpm]);
  useEffect(() => {
    if (!drillRunning) return;
    const ctx = audioEngine.ensureContext();
    let beat = 0;
    let idx = drillIdxRef.current;
    let nextTime = ctx.currentTime + 0.03;
    let beatCount = 0;
    const visuals: { at: number; beat: number; idx: number; ramp: boolean }[] = [];
    const stopScheduler = startLookaheadScheduler(ctx, (horizon) => {
      while (nextTime < horizon) {
        const beatSec = 60 / bpmRef.current;
        if (beat === 0) {
          audioEngine.playChordComp(activePack.chords[idx % activePack.chords.length], beatSec * 3.6, 0.5, 'strum', nextTime);
        }
        audioEngine.playMetronomeClick(beat === 0, beat === 0 ? 0.5 : 0.35, nextTime);
        visuals.push({ at: nextTime, beat, idx, ramp: beat === 0 && beatCount > 0 && beatCount % 16 === 0 });
        nextTime += beatSec;
        beat = (beat + 1) % 4;
        beatCount += 1;
        if (beat === 0) {
          idx = (idx + 1) % activePack.chords.length;
        }
      }
    }, (audioTime) => {
      while (visuals.length && visuals[0].at <= audioTime + 0.015) {
        const visual = visuals.shift()!;
        setDrillBeat(visual.beat);
        setDrillIdx(visual.idx);
        drillIdxRef.current = visual.idx;
        if (drillAutoRamp && visual.ramp) onChangeBpmRef.current(Math.min(180, bpmRef.current + 3));
      }
    });

    return stopScheduler;
  }, [drillRunning, drillPackId, drillAutoRamp, activePack, onChangeBpm]);

  const toggleMasteredKey = (note: string) => {
    setMasteredKeys((prev) => {
      const next = prev.includes(note) ? prev.filter((x) => x !== note) : [...prev, note];
      try {
        writeStoredArray('fretlab_mastered_keys', next);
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-[#101218] px-4 py-2.5">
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
                onClick={() => handleSubTabChange(t.id)}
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
          <section className="rounded-2xl border border-white/[0.07] bg-[#101218] p-5 space-y-4">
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
                  className="rounded-lg border border-white/[0.07] bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200"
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
                  <div className="flex justify-center pt-1">
                    <StudioKnob
                      label={band.label}
                      value={band.val}
                      min={-12}
                      max={12}
                      step={1}
                      defaultValue={0}
                      formatValue={(v) => `${v > 0 ? `+${v}` : v} dB`}
                      onChange={(v) => updateEq({ [band.key]: v })}
                      size={54}
                      showLabel={false}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Pedalboard FX Stompboxes */}
          <section className="rounded-2xl border border-white/[0.07] bg-[#101218] p-5 space-y-4">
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
                { name: 'Overdrive', color: 'border-rose-500/30', hex: '#fb7185', val: fx.drive, key: 'drive' as const },
                { name: 'Analog Chorus', color: 'border-sky-500/30', hex: '#38bdf8', val: fx.chorus, key: 'chorus' as const },
                { name: 'Stereo Delay', color: 'border-emerald-500/30', hex: '#34d399', val: fx.delayMix, key: 'delayMix' as const },
                { name: 'Hall Reverb', color: 'border-violet-500/30', hex: '#a78bfa', val: fx.reverbMix, key: 'reverbMix' as const },
              ].map((pedal) => (
                <div key={pedal.name} className={`rounded-xl border ${pedal.color} bg-zinc-950/80 p-3.5 space-y-2`}>
                  <div className="flex items-center justify-between">
                    <span className="font-display text-xs font-bold text-zinc-100">{pedal.name}</span>
                    <span className="font-mono text-xs text-zinc-400">{Math.round(pedal.val * 100)}%</span>
                  </div>
                  <div className="flex justify-center pt-1">
                    <StudioKnob
                      label={pedal.name}
                      value={pedal.val}
                      min={0}
                      max={1}
                      step={0.02}
                      defaultValue={0}
                      accent={pedal.hex}
                      formatValue={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => updateFx({ [pedal.key]: v })}
                      size={54}
                      showLabel={false}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* 2. AUDIO LOOP STATION */}
      {subTab === 'looper' && (
        <section className="rounded-2xl border border-white/[0.07] bg-[#101218] p-5 space-y-4">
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

          <label className="flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.06] bg-zinc-950/70 px-4 py-3 text-xs">
            <span className="font-semibold text-zinc-300">Input latency calibration</span>
            <input
              type="range"
              min={0}
              max={250}
              step={5}
              value={inputLatencyMs}
              onChange={(event) => setInputLatencyMs(Number(event.target.value))}
              className="w-40 accent-emerald-400"
            />
            <span className="font-mono text-emerald-300">{inputLatencyMs} ms</span>
            <span className="text-zinc-500">Advances loop playback to align overdubs.</span>
          </label>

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
                    className="rounded-lg border border-white/[0.07] px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                    title="Undo Last Overdub"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      setIsLooperPlaying(false);
                      setLayers([]);
                    }}
                    className="rounded-lg border border-white/[0.07] px-3 py-2 text-xs text-rose-400 hover:bg-zinc-800 cursor-pointer"
                    title="Clear all"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>

            <div className="h-2.5 rounded-full bg-zinc-900 overflow-hidden">
              <div
                ref={loopProgressRef}
                className="h-full bg-emerald-400"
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
                    <div className="flex items-center gap-2">
                      <StudioKnob
                        label={`${layer.label} volume`}
                        value={layer.volume}
                        min={0}
                        max={1}
                        step={0.05}
                        defaultValue={1}
                        accent="#34d399"
                        formatValue={(v) => `${Math.round(v * 100)}%`}
                        onChange={(v) => setLayers((prev) => prev.map((item) =>
                          item.id === layer.id ? { ...item, volume: v } : item
                        ))}
                        size={38}
                        showLabel={false}
                      />
                      <button
                        onClick={() =>
                          setLayers((prev) =>
                            prev.map((x) => (x.id === layer.id ? { ...x, muted: !x.muted } : x))
                          )
                        }
                        className="text-zinc-400 hover:text-white cursor-pointer"
                        title={layer.muted ? 'Unmute layer' : 'Mute layer'}
                      >
                        {layer.muted ? <VolumeX className="h-4 w-4 text-rose-400" /> : <Volume2 className="h-4 w-4 text-emerald-400" />}
                      </button>
                    </div>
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
        <section className="rounded-2xl border border-white/[0.07] bg-[#101218] p-5 space-y-4">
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
          <section className="lg:col-span-6 rounded-2xl border border-white/[0.07] bg-[#101218] p-5 space-y-4">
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
                className="rounded-lg border border-white/[0.07] bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200"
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
          <section className="lg:col-span-6 rounded-2xl border border-white/[0.07] bg-[#101218] p-5 space-y-4">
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
                  className="rounded-md border border-white/[0.07] bg-zinc-900 px-2 py-1 text-xs text-zinc-200"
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
                    <span className="rounded bg-zinc-900 border border-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] text-amber-400 shrink-0">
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

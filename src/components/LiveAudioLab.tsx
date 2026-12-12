import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AudioLines,
  Award,
  Check,
  Copy,
  Drum,
  Guitar,
  Layers,
  Mic,
  MicOff,
  Music4,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { ScaleDefinition } from '../engine/theory';
import {
  analyzeProgressionForScales,
  midiToFreq,
  midiToNoteName,
  mod12,
  noteName,
  shouldUseFlats,
} from '../engine/theory';
import { audioEngine } from '../engine/audioEngine';
import { requestAudioInput } from '../engine/media';
import { ChordStabilityVoter, median, PitchStabilizer } from '../engine/audioDsp';

export interface LiveAudioLabProps {
  stringsMidi: number[];
  capo: number;
  rootPc: number;
  scale: ScaleDefinition;
  bpm: number;
  onChangeBpm: (bpm: number) => void;
  onSendChordsToJam: (chords: string[], rootPc: number, scaleId: string) => void;
  onSendChordsToFinder: (chordsQuery: string) => void;
  onSendRiffToTabStudio: (cells: { stringIndex: number; fret: number }[]) => void;
}

type LiveSubTab = 'detector' | 'riff' | 'tempo' | 'interactive';
type DetectMode = 'auto' | 'chord' | 'note';
type HarmonyIntervalMode = 'octave' | 'third' | 'fifth' | 'triad';

interface ChordMatchResult {
  chord: string;
  rootPc: number;
  bassPc: number;
  intervals: number[];
  confidence: number;
  activePcs: number[];
}

interface CapturedRiffNote {
  midi: number;
  stringIndex: number;
  fret: number;
}

const CHORD_TEMPLATES: { suffix: string; ivs: number[]; bias: number }[] = [
  { suffix: '', ivs: [0, 4, 7], bias: 1.05 },
  { suffix: 'm', ivs: [0, 3, 7], bias: 1.05 },
  { suffix: '5', ivs: [0, 7], bias: 0.9 },
  { suffix: '7', ivs: [0, 4, 7, 10], bias: 1.0 },
  { suffix: 'm7', ivs: [0, 3, 7, 10], bias: 1.0 },
  { suffix: 'maj7', ivs: [0, 4, 7, 11], bias: 1.0 },
  { suffix: 'sus2', ivs: [0, 2, 7], bias: 0.94 },
  { suffix: 'sus4', ivs: [0, 5, 7], bias: 0.94 },
  { suffix: 'add9', ivs: [0, 2, 4, 7], bias: 0.95 },
  { suffix: 'm9', ivs: [0, 2, 3, 7, 10], bias: 0.95 },
  { suffix: '6', ivs: [0, 4, 7, 9], bias: 0.92 },
  { suffix: 'm7b5', ivs: [0, 3, 6, 10], bias: 0.96 },
  { suffix: 'dim', ivs: [0, 3, 6], bias: 0.93 },
  { suffix: 'aug', ivs: [0, 4, 8], bias: 0.92 },
];

/** McLeod Pitch Method (Normalized Square Difference Function) for octave-accurate pitch detection */
// oxlint-disable-next-line react/only-export-components
export function detectPitchNsdf(
  buffer: Float32Array,
  sampleRate: number,
  rmsThreshold: number
): { freq: number; clarity: number; rms: number } | null {
  const n = buffer.length;
  if (n < 64 || !Number.isFinite(sampleRate) || sampleRate <= 0) return null;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(buffer[i])) return null;
    sumSq += buffer[i] * buffer[i];
  }
  const rms = Math.sqrt(sumSq / n);
  if (rms < rmsThreshold) return null;

  // Limit window for low-latency computation (~1024 samples)
  const wSize = Math.min(1400, n);
  const minLag = Math.max(16, Math.floor(sampleRate / 1350)); // ~1350 Hz top
  const maxLag = Math.min(wSize - 32, Math.floor(sampleRate / 48)); // ~48 Hz bottom
  if (maxLag <= minLag) return null;

  const nsdf = new Float32Array(maxLag + 1);
  for (let tau = minLag; tau <= maxLag; tau++) {
    let acf = 0;
    let m = 0;
    const limit = wSize - tau;
    for (let i = 0; i < limit; i++) {
      const a = buffer[i];
      const b = buffer[i + tau];
      acf += a * b;
      m += a * a + b * b;
    }
    nsdf[tau] = m > 1e-9 ? (2 * acf) / m : 0;
  }

  // Key maxima picking: collect positive peaks
  const peaks: { tau: number; val: number }[] = [];
  let maxVal = 0;
  let inPositive = false;
  let bestLocalTau = minLag;
  let bestLocalVal = -1;

  for (let tau = minLag; tau <= maxLag; tau++) {
    const v = nsdf[tau];
    if (v > 0) {
      if (!inPositive) {
        inPositive = true;
        bestLocalTau = tau;
        bestLocalVal = v;
      } else if (v > bestLocalVal) {
        bestLocalTau = tau;
        bestLocalVal = v;
      }
    } else if (inPositive) {
      peaks.push({ tau: bestLocalTau, val: bestLocalVal });
      if (bestLocalVal > maxVal) maxVal = bestLocalVal;
      inPositive = false;
    }
  }
  if (inPositive && bestLocalVal > 0) {
    peaks.push({ tau: bestLocalTau, val: bestLocalVal });
    if (bestLocalVal > maxVal) maxVal = bestLocalVal;
  }

  if (peaks.length === 0 || maxVal < 0.45) return null;

  // Pick first key maximum >= 0.85 * maxVal to prevent octave sub-harmonic errors
  const chosen = peaks.find((p) => p.val >= maxVal * 0.85) ?? peaks[0];
  const t = chosen.tau;
  if (t <= minLag || t >= maxLag) {
    return { freq: sampleRate / t, clarity: chosen.val, rms };
  }

  // Parabolic interpolation
  const x1 = nsdf[t - 1];
  const x2 = nsdf[t];
  const x3 = nsdf[t + 1];
  const denom = 2 * (2 * x2 - x1 - x3);
  const shift = Math.abs(denom) > 1e-9 ? (x1 - x3) / denom : 0;
  const refinedTau = t + Math.max(-0.5, Math.min(0.5, shift));

  return {
    freq: sampleRate / refinedTau,
    clarity: chosen.val,
    rms,
  };
}

/** Polyphonic FFT 12-Bin Chromagram + Chord + Slash-Bass estimator */
// oxlint-disable-next-line react/only-export-components
export function analyzeChromagram(
  bins: Uint8Array,
  sampleRate: number,
  fftSize: number,
  smoothed: number[],
  preferFlats: boolean
): { nextChroma: number[]; match: ChordMatchResult | null; polyCount: number } {
  const raw = new Array<number>(12).fill(0);
  const bassRaw = new Array<number>(12).fill(0);
  const binHz = sampleRate / fftSize;

  for (let i = 1; i < bins.length; i++) {
    const hz = i * binHz;
    if (hz < 65 || hz > 1800) continue;
    const val = bins[i];
    if (val < 18) continue;

    const midi = Math.round(69 + 12 * Math.log2(hz / 440));
    const pc = mod12(midi);
    const weight = hz < 260 ? 1.3 : hz < 720 ? 1.0 : 0.72;
    raw[pc] += val * weight;
    if (hz <= 250) bassRaw[pc] += val;
  }

  const nextChroma = smoothed.map((prev, idx) => prev * 0.62 + raw[idx] * 0.38);
  const peakEnergy = Math.max(...nextChroma, 0.001);
  if (peakEnergy < 22) {
    return { nextChroma, match: null, polyCount: 0 };
  }

  const norm = nextChroma.map((v) => v / peakEnergy);
  const activePcs: number[] = [];
  for (let pc = 0; pc < 12; pc++) {
    if (norm[pc] >= 0.36) activePcs.push(pc);
  }

  // Lowest/strongest bass note candidate
  let bassPc = 0;
  let bestBassVal = -1;
  for (let pc = 0; pc < 12; pc++) {
    if (bassRaw[pc] > bestBassVal) {
      bestBassVal = bassRaw[pc];
      bassPc = pc;
    }
  }

  let bestScore = -99;
  let bestRoot = 0;
  let bestTmpl = CHORD_TEMPLATES[0];

  for (let root = 0; root < 12; root++) {
    for (const tmpl of CHORD_TEMPLATES) {
      const inSet = new Set(tmpl.ivs.map((iv) => mod12(root + iv)));
      let score = 0;
      for (let pc = 0; pc < 12; pc++) {
        if (inSet.has(pc)) {
          score += pc === root ? norm[pc] * 1.45 : norm[pc];
        } else {
          score -= norm[pc] * 0.62;
        }
      }
      const bassBonus = bassPc === root && bestBassVal > 35 ? 0.18 : 0;
      const weighted = (score / Math.max(2, tmpl.ivs.length)) * tmpl.bias + bassBonus;
      if (weighted > bestScore) {
        bestScore = weighted;
        bestRoot = root;
        bestTmpl = tmpl;
      }
    }
  }

  const chordPcs = new Set(bestTmpl.ivs.map((iv) => mod12(bestRoot + iv)));
  const useSlash =
    bestBassVal > 55 &&
    bassPc !== bestRoot &&
    norm[bassPc] >= 0.45 &&
    !chordPcs.has(bassPc) &&
    bestTmpl.ivs.length >= 3;

  const baseName = `${noteName(bestRoot, preferFlats)}${bestTmpl.suffix}`;
  const symbol = useSlash ? `${baseName}/${noteName(bassPc, preferFlats)}` : baseName;

  return {
    nextChroma,
    polyCount: activePcs.length,
    match: {
      chord: symbol,
      rootPc: bestRoot,
      bassPc: useSlash ? bassPc : bestRoot,
      intervals: bestTmpl.ivs,
      confidence: Math.max(10, Math.min(99, Math.round(bestScore * 92))),
      activePcs,
    },
  };
}

function mapMidiToBestFret(
  midi: number,
  stringsMidi: number[],
  preferred: { fret: number; stringIndex: number }
): CapturedRiffNote | null {
  let best: CapturedRiffNote | null = null;
  let bestCost = 9999;

  stringsMidi.forEach((openMidi, sIdx) => {
    const fret = midi - openMidi;
    if (fret >= 0 && fret <= 15) {
      const fretPenalty = fret > 12 ? 8 : 0;
      const dist = Math.abs(fret - preferred.fret) * 1.8 +
        Math.abs(sIdx - preferred.stringIndex) * 0.45 + fretPenalty;
      if (dist < bestCost) {
        bestCost = dist;
        best = { midi, stringIndex: sIdx, fret };
      }
    }
  });
  return best;
}

export const LiveAudioLab: React.FC<LiveAudioLabProps> = ({
  stringsMidi,
  capo,
  rootPc,
  scale,
  bpm,
  onChangeBpm,
  onSendChordsToJam,
  onSendChordsToFinder,
  onSendRiffToTabStudio,
}) => {
  const preferFlats = shouldUseFlats(rootPc, scale.isMinorFeel);

  const [subTab, setSubTab] = useState<LiveSubTab>('detector');
  const [micActive, setMicActive] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [rawInstrumentAudio, setRawInstrumentAudio] = useState(true);
  const [detectMode, setDetectMode] = useState<DetectMode>('auto');
  const [noiseGate, setNoiseGate] = useState(0.012);
  const [calibratingNoiseGate, setCalibratingNoiseGate] = useState(false);
  const [inputLevelPct, setInputLevelPct] = useState(0);

  // Live Pitch & Chord state
  const [liveNote, setLiveNote] = useState<{
    midi: number;
    name: string;
    freq: number;
    cents: number;
    clarity: number;
  } | null>(null);
  const [liveChord, setLiveChord] = useState<ChordMatchResult | null>(null);
  const [chromaBins, setChromaBins] = useState<number[]>(() => new Array(12).fill(0));
  const [polyCount, setPolyCount] = useState(0);
  const [recentHistory, setRecentHistory] = useState<string[]>([]);

  // Captured chord progression
  const [autoCaptureChords, setAutoCaptureChords] = useState(true);
  const [capturedChords, setCapturedChords] = useState<string[]>([]);

  // Sound/Hum -> TAB state
  const [riffListenArmed, setRiffListenArmed] = useState(true);
  const [capturedRiff, setCapturedRiff] = useState<CapturedRiffNote[]>([]);
  const [copiedRiffTab, setCopiedRiffTab] = useState(false);

  // Clap/Audio -> BPM state
  const [detectedBpm, setDetectedBpm] = useState<number | null>(null);
  const [bpmStability, setBpmStability] = useState<number>(0);
  const [tapTimestamps, setTapTimestamps] = useState<number[]>([]);
  const [beatFlash, setBeatFlash] = useState(false);

  // Interactive Echo & Pitch Match state
  const [echoEnabled, setEchoEnabled] = useState(false);
  const [harmonyMode, setHarmonyMode] = useState<HarmonyIntervalMode>('third');
  const [targetQuizMidi, setTargetQuizMidi] = useState<number>(() => 48 + rootPc);
  const [targetHitFeedback, setTargetHitFeedback] = useState<{ ok: boolean; msg: string } | null>(
    null
  );
  const [matchStreak, setMatchStreak] = useState<{ hit: number; total: number }>({
    hit: 0,
    total: 0,
  });

  // Web Audio & Loop Refs (only mutated in effects/RAF/handlers)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chromaSmoothRef = useRef<number[]>(new Array(12).fill(0));
  const chordVoterRef = useRef(new ChordStabilityVoter<string>());
  const pitchStabilizerRef = useRef(new PitchStabilizer());
  const audioSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const micGenerationRef = useRef(0);
  const calibrationRef = useRef<{ active: boolean; started: number; samples: number[] }>({
    active: false,
    started: 0,
    samples: [],
  });

  // Debounce & state trackers in RAF
  const subTabRef = useRef<LiveSubTab>(subTab);
  const gateRef = useRef<number>(noiseGate);
  const modeRef = useRef<DetectMode>(detectMode);
  const autoCaptureRef = useRef<boolean>(autoCaptureChords);
  const riffArmedRef = useRef<boolean>(riffListenArmed);
  const echoEnabledRef = useRef<boolean>(echoEnabled);
  const harmonyModeRef = useRef<HarmonyIntervalMode>(harmonyMode);
  const targetQuizRef = useRef<number>(targetQuizMidi);
  const stringsRef = useRef<number[]>(stringsMidi.map((midi) => midi + capo));
  const scaleRef = useRef<ScaleDefinition>(scale);
  const rootRef = useRef<number>(rootPc);
  const flatsRef = useRef<boolean>(preferFlats);

  const levelBarRef = useRef<HTMLDivElement | null>(null);
  const levelRef = useRef<number>(0);
  const lastLevelClassRef = useRef<string>('');

  const stableChordCandidateRef = useRef<{ sym: string; since: number }>({ sym: '', since: 0 });
  const lastCommittedChordRef = useRef<string>('');
  const stableNoteCandidateRef = useRef<{ midi: number; count: number; lastEmitAt: number }>({
    midi: -1,
    count: 0,
    lastEmitAt: 0,
  });
  const lastHandPositionRef = useRef<{ fret: number; stringIndex: number }>({ fret: 5, stringIndex: 2 });
  const prevOnsetEnergyRef = useRef<number>(0);
  const lastClapAtRef = useRef<number>(0);
  const tapTimesRef = useRef<number[]>([]);
  const echoMuteUntilRef = useRef<number>(0);
  const lastEchoedMidiRef = useRef<{ midi: number; at: number }>({ midi: -1, at: 0 });
  const quizLockedAtRef = useRef<number>(0);

  // Sync reactive props/states into refs safely via effect
  useEffect(() => {
    subTabRef.current = subTab;
    gateRef.current = noiseGate;
    modeRef.current = detectMode;
    autoCaptureRef.current = autoCaptureChords;
    riffArmedRef.current = riffListenArmed;
    echoEnabledRef.current = echoEnabled;
    harmonyModeRef.current = harmonyMode;
    targetQuizRef.current = targetQuizMidi;
    stringsRef.current = stringsMidi.map((midi) => midi + capo);
    scaleRef.current = scale;
    rootRef.current = rootPc;
    flatsRef.current = preferFlats;
  }, [
    subTab,
    noiseGate,
    detectMode,
    autoCaptureChords,
    riffListenArmed,
    echoEnabled,
    harmonyMode,
    targetQuizMidi,
    stringsMidi,
    capo,
    scale,
    rootPc,
    preferFlats,
  ]);

  const stopMic = (updateState = true) => {
    micGenerationRef.current += 1;
    calibrationRef.current.active = false;
    pitchStabilizerRef.current.reset();
    chordVoterRef.current.reset();
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    audioSourceRef.current?.disconnect();
    audioSourceRef.current = null;
    analyserRef.current?.disconnect();
    analyserRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    if (updateState) {
      setMicActive(false);
      setInputLevelPct(0);
      setCalibratingNoiseGate(false);
    }
  };

  useEffect(() => {
    return () => {
      micGenerationRef.current += 1;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      audioSourceRef.current?.disconnect();
      analyserRef.current?.disconnect();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close();
      }
    };
  }, []);

  const triggerHarmonyEcho = (detectedMidi: number) => {
    const now = performance.now();
    if (now - lastEchoedMidiRef.current.at < 1100 && lastEchoedMidiRef.current.midi === detectedMidi) {
      return;
    }
    lastEchoedMidiRef.current = { midi: detectedMidi, at: now };
    echoMuteUntilRef.current = now + 950;

    const sc = scaleRef.current;
    const rPc = rootRef.current;
    const hMode = harmonyModeRef.current;
    const scaleMidis: number[] = [];
    for (let m = detectedMidi - 12; m <= detectedMidi + 14; m++) {
      if (sc.intervals.some((iv) => mod12(rPc + iv) === mod12(m))) scaleMidis.push(m);
    }

    const closestIdx = scaleMidis.findIndex((m) => m >= detectedMidi);
    const notesToPlay: number[] = [detectedMidi];
    if (hMode === 'octave') {
      notesToPlay.push(detectedMidi + 12);
    } else if (hMode === 'fifth') {
      notesToPlay.push(detectedMidi + 7);
    } else if (hMode === 'third' && closestIdx >= 0 && closestIdx + 2 < scaleMidis.length) {
      notesToPlay.push(scaleMidis[closestIdx + 2]);
    } else if (hMode === 'triad' && closestIdx >= 0 && closestIdx + 4 < scaleMidis.length) {
      notesToPlay.push(scaleMidis[closestIdx + 2], scaleMidis[closestIdx + 4]);
    }

    const playAt = audioEngine.ensureContext().currentTime + 0.18;
    audioEngine.playGuitarChord(notesToPlay, 1.1, 0.28, 0.045, playAt);
  };

  const startMic = async () => {
    setMicError(null);
    stopMic();
    const generation = micGenerationRef.current;
    try {
      const { stream, rawConstraintsApplied } = await requestAudioInput(rawInstrumentAudio);
      if (generation !== micGenerationRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      setMicNotice(rawInstrumentAudio && !rawConstraintsApplied
        ? 'This device rejected raw input settings; using its standard microphone processing.'
        : null);
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;

      const src = ctx.createMediaStreamSource(stream);
      audioSourceRef.current = src;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 8192;
      analyser.smoothingTimeConstant = 0.25;
      src.connect(analyser);
      analyserRef.current = analyser;

      const timeBuf = new Float32Array(2048);
      const freqBins = new Uint8Array(analyser.frequencyBinCount);
      setMicActive(true);

      const tick = () => {
        const now = performance.now();
        analyser.getFloatTimeDomainData(timeBuf);
        analyser.getByteFrequencyData(freqBins);

        // RMS meter calculation
        let sumSq = 0;
        for (let i = 0; i < timeBuf.length; i++) sumSq += timeBuf[i] * timeBuf[i];
        const rms = Math.sqrt(sumSq / timeBuf.length);
        const calibration = calibrationRef.current;
        if (calibration.active) {
          calibration.samples.push(rms);
          if (now - calibration.started >= 2000) {
            const ambient = median(calibration.samples);
            setNoiseGate(Math.max(0.004, Math.min(0.05, ambient * 3)));
            calibration.active = false;
            setCalibratingNoiseGate(false);
          }
        }
        const lvl = Math.min(100, Math.round((rms / 0.18) * 100));
        levelRef.current = lvl;
        if (levelBarRef.current) {
          levelBarRef.current.style.width = lvl + '%';
        }
        const levelClass = lvl > 75 ? 'bg-rose-400' : lvl > 25 ? 'bg-emerald-400' : 'bg-amber-400';
        if (levelClass !== lastLevelClassRef.current) {
          lastLevelClassRef.current = levelClass;
          setInputLevelPct(lvl);
        }

        // Draw crisp oscilloscope if visible
        const canvas = scopeCanvasRef.current;
        if (canvas) {
          const g = canvas.getContext('2d');
          if (g) {
            const w = canvas.width;
            const h = canvas.height;
            g.fillStyle = '#08090d';
            g.fillRect(0, 0, w, h);

            g.strokeStyle = 'rgba(255,255,255,0.06)';
            g.lineWidth = 1;
            g.beginPath();
            g.moveTo(0, h / 2);
            g.lineTo(w, h / 2);
            g.stroke();

            g.strokeStyle = rms >= gateRef.current ? '#34d399' : '#52525b';
            g.lineWidth = 1.6;
            g.beginPath();
            const step = Math.max(1, Math.floor(timeBuf.length / 260));
            for (let i = 0; i < timeBuf.length; i += step) {
              const x = (i / timeBuf.length) * w;
              const y = h / 2 - timeBuf[i] * h * 1.45;
              if (i === 0) g.moveTo(x, y);
              else g.lineTo(x, y);
            }
            g.stroke();
          }
        }

        const echoMuting = now < echoMuteUntilRef.current;

        // 1) Clap / Percussive Onset Detector for BPM tab or ambient onset
        const clapThreshold = Math.max(0.05, gateRef.current * 4.2);
        const energyJump = rms - prevOnsetEnergyRef.current;
        prevOnsetEnergyRef.current = prevOnsetEnergyRef.current * 0.72 + rms * 0.28;

        if (
          subTabRef.current === 'tempo' &&
          !echoMuting &&
          rms > clapThreshold &&
          energyJump > clapThreshold * 0.55 &&
          now - lastClapAtRef.current > 280
        ) {
          lastClapAtRef.current = now;
          const nextTaps = [...tapTimesRef.current.filter((t) => now - t < 6000), now].slice(-10);
          tapTimesRef.current = nextTaps;
          setTapTimestamps(nextTaps);
          setBeatFlash(true);
          window.setTimeout(() => setBeatFlash(false), 110);

          if (nextTaps.length >= 2) {
            const deltas: number[] = [];
            for (let i = 1; i < nextTaps.length; i++) {
              deltas.push(nextTaps[i] - nextTaps[i - 1]);
            }
            deltas.sort((a, b) => a - b);
            const center = median(deltas);
            const trimmed = deltas.filter((delta) => delta >= center * 0.7 && delta <= center * 1.3);
            const med = median(trimmed);
            if (med > 200 && med < 1600) {
              const estBpm = Math.max(40, Math.min(240, Math.round(60000 / med)));
              setDetectedBpm(estBpm);
              const avgDev = trimmed.reduce((acc, d) => acc + Math.abs(d - med), 0) / Math.max(1, trimmed.length);
              setBpmStability(Math.max(15, Math.min(99, Math.round(100 - (avgDev / med) * 140))));
            }
          }
        }

        if (!echoMuting && rms >= gateRef.current) {
          // 2) Polyphonic Chromagram + Chord Detection
          const { nextChroma, match, polyCount: pCount } = analyzeChromagram(
            freqBins,
            ctx.sampleRate,
            analyser.fftSize,
            chromaSmoothRef.current,
            flatsRef.current
          );
          chromaSmoothRef.current = nextChroma;
          setChromaBins(nextChroma);
          setPolyCount(pCount);

          if (match) {
            const stableChord = chordVoterRef.current.push(match.chord);
            const shownMatch = stableChord === match.chord ? match : null;
            if (shownMatch) setLiveChord(shownMatch);
            if (shownMatch && shownMatch.confidence >= 48) {
              setRecentHistory((prev) =>
                prev[prev.length - 1] === shownMatch.chord ? prev : [...prev.slice(-7), shownMatch.chord]
              );
            }

            // Auto-capture chord progression when steady >= 450ms
            if (autoCaptureRef.current && shownMatch && shownMatch.confidence >= 50) {
              if (stableChordCandidateRef.current.sym === shownMatch.chord) {
                if (
                  now - stableChordCandidateRef.current.since >= 450 &&
                  lastCommittedChordRef.current !== shownMatch.chord
                ) {
                  lastCommittedChordRef.current = shownMatch.chord;
                  setCapturedChords((prev) => [...prev.slice(-15), shownMatch.chord]);
                }
              } else {
                stableChordCandidateRef.current = { sym: shownMatch.chord, since: now };
              }
            }
          } else {
            chordVoterRef.current.reset();
          }

          // 3) Monophonic Pitch Detection (NSDF)
          const pitch = detectPitchNsdf(timeBuf, ctx.sampleRate, gateRef.current);
          const smoothedFrequency = pitch && pitch.clarity >= 0.65
            ? pitchStabilizerRef.current.push(pitch.freq)
            : null;
          if (pitch && smoothedFrequency && pitch.clarity >= 0.65) {
            const floatMidi = 69 + 12 * Math.log2(smoothedFrequency / 440);
            const midi = Math.round(floatMidi);
            const cents = Math.round((floatMidi - midi) * 100);
            const name = midiToNoteName(midi, flatsRef.current);
            setLiveNote({ midi, name, freq: smoothedFrequency, cents, clarity: pitch.clarity });

            // Sound -> TAB capture when stable (~6 consecutive steady frames & >= 220ms cooldown)
            const prevNote = stableNoteCandidateRef.current;
            if (prevNote.midi === midi) {
              prevNote.count += 1;
              if (
                subTabRef.current === 'riff' &&
                riffArmedRef.current &&
                prevNote.count === 6 &&
                now - prevNote.lastEmitAt > 240
              ) {
                prevNote.lastEmitAt = now;
                const mapped = mapMidiToBestFret(midi, stringsRef.current, lastHandPositionRef.current);
                if (mapped) {
                  lastHandPositionRef.current = { fret: mapped.fret, stringIndex: mapped.stringIndex };
                  setCapturedRiff((prev) => [...prev.slice(-31), mapped]);
                }
              }

              // Call & Harmony Echo
              if (
                subTabRef.current === 'interactive' &&
                echoEnabledRef.current &&
                prevNote.count === 12
              ) {
                triggerHarmonyEcho(midi);
              }

              // Interactive Target Pitch Match Challenge
              if (subTabRef.current === 'interactive' && prevNote.count >= 5) {
                const targetM = targetQuizRef.current;
                if (midi === targetM && Math.abs(cents) <= 20 && now - quizLockedAtRef.current > 1200) {
                  quizLockedAtRef.current = now;
                  setMatchStreak((prev) => ({ hit: prev.hit + 1, total: prev.total + 1 }));
                  setTargetHitFeedback({
                    ok: true,
                    msg: `Spot on! ${midiToNoteName(targetM, flatsRef.current)} (${cents >= 0 ? `+${cents}` : cents}¢)`,
                  });
                } else if (midi !== targetM && now - quizLockedAtRef.current > 1200) {
                  setTargetHitFeedback({
                    ok: false,
                    msg: `Hearing ${name} (${midi < targetM ? 'go higher ↑' : 'go lower ↓'})`,
                  });
                }
              }
            } else {
              stableNoteCandidateRef.current = {
                midi,
                count: 1,
                lastEmitAt: prevNote.lastEmitAt,
              };
            }
          } else {
            setLiveNote(null);
            stableNoteCandidateRef.current.count = 0;
            pitchStabilizerRef.current.reset();
          }
        } else {
          // Decay slowly in silence
          setLiveNote(null);
          pitchStabilizerRef.current.reset();
          chordVoterRef.current.reset();
        }

        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      setMicError(
        err instanceof Error
          ? err.message
          : 'Microphone access denied or unavailable in this environment.'
      );
      stopMic();
    }
  };

  // Determine active display mode based on user toggle or signal complexity
  const isPolyDisplay =
    detectMode === 'chord' ||
    (detectMode === 'auto' && (!liveNote || (polyCount >= 2 && (liveChord?.confidence ?? 0) >= 42)));

  // Active pitch classes & root to highlight on the Live Neck
  const highlightedPcs = useMemo(() => {
    if (isPolyDisplay && liveChord) {
      return new Set(liveChord.intervals.map((iv) => mod12(liveChord.rootPc + iv)));
    }
    if (liveNote) {
      return new Set([mod12(liveNote.midi)]);
    }
    return new Set<number>();
  }, [isPolyDisplay, liveChord, liveNote]);

  const highlightedRootPc = isPolyDisplay && liveChord ? liveChord.rootPc : liveNote ? mod12(liveNote.midi) : -1;

  // Best-fit key / scale suggestion from recent captured chords or detected chroma
  const inferredScaleMatches = useMemo(() => {
    const sourceChords =
      capturedChords.length > 0 ? capturedChords : liveChord ? [liveChord.chord] : [];
    if (sourceChords.length === 0) return [];
    return analyzeProgressionForScales(sourceChords).slice(0, 3);
  }, [capturedChords, liveChord]);

  const maxChroma = Math.max(...chromaBins, 1);

  const asciiRiffTab = useMemo(() => {
    if (capturedRiff.length === 0) return '';
    const lines = stringsMidi.map((midi) => midi + capo)
      .reverse()
      .map((openMidi, revIdx) => {
        const sIdx = stringsMidi.length - 1 - revIdx;
        const label = midiToNoteName(openMidi, preferFlats).replace(/\d/, '').padEnd(2, ' ');
        const body = capturedRiff
          .map((n) => (n.stringIndex === sIdx ? String(n.fret).padEnd(3, '-') : '---'))
          .join('-');
        return `${label}|-${body}-|`;
      })
      .join('\n');
    return `Capo ${capo} · Frets are relative to capo\n${lines}`;
  }, [capturedRiff, stringsMidi, capo, preferFlats]);

  const pickNextQuizTarget = () => {
    const scaleNotes: number[] = [];
    for (let m = 45; m <= 67; m++) {
      if (scale.intervals.some((iv) => mod12(rootPc + iv) === mod12(m))) {
        scaleNotes.push(m);
      }
    }
    const pool = scaleNotes.length > 0 ? scaleNotes : [52, 55, 57, 59, 60];
    let next = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1 && next === targetQuizMidi) {
      next = pool[(pool.indexOf(next) + 1) % pool.length];
    }
    setTargetQuizMidi(next);
    setTargetHitFeedback(null);
    audioEngine.playGuitarNote(next, 1.0, 0.36);
  };

  return (
    <div className="space-y-4">
      {/* Studio Mic & Signal Calibration Header */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#111115] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => (micActive ? stopMic() : void startMic())}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
                micActive
                  ? 'bg-rose-500 text-white hover:bg-rose-400 shadow-sm'
                  : 'bg-amber-400 text-zinc-950 hover:bg-amber-300 shadow-sm'
              }`}
            >
              {micActive ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              {micActive ? 'Stop Mic AI' : 'Start Sound Detection'}
            </button>

            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  micActive
                    ? inputLevelPct > 12
                      ? 'bg-emerald-400 animate-pulse'
                      : 'bg-amber-400'
                    : 'bg-zinc-600'
                }`}
              />
              <span className="text-xs text-zinc-300 font-medium">
                {micActive ? 'Listening Live (Guitar / Voice / Audio)' : 'Mic Idle'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mode Toggle */}
            <div className="flex rounded-lg border border-white/[0.08] bg-zinc-950 p-0.5 text-[11px]">
              {(
                [
                  { id: 'auto', label: 'Auto Note/Chord' },
                  { id: 'chord', label: 'Chord Focus' },
                  { id: 'note', label: 'Single Note' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => setDetectMode(m.id)}
                  className={`rounded-md px-2.5 py-1 font-medium transition cursor-pointer ${
                    detectMode === m.id
                      ? 'bg-zinc-100 text-zinc-950 font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              disabled={micActive}
              onClick={() => setRawInstrumentAudio((v) => !v)}
              title="Disable browser noise suppression for full guitar sustain & harmonics"
              className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium cursor-pointer transition ${
                rawInstrumentAudio
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/[0.08] bg-zinc-950 text-zinc-400'
              }`}
            >
              {rawInstrumentAudio ? 'Raw Instrument DSP' : 'Voice Filter'}
            </button>
          </div>
        </div>

        {/* Input Level Meter + Gate Slider + Sub-Tab Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/[0.06]">
          <div className="flex flex-wrap items-center gap-4">
             <div className="flex items-center gap-2">
               <span className="text-[11px] font-mono text-zinc-500">LEVEL</span>
               <div className="w-28 h-2 rounded-full bg-zinc-900 overflow-hidden border border-white/[0.06]">
                 <div
                   ref={levelBarRef}
                   className={`h-full ${
                     inputLevelPct > 75
                       ? 'bg-rose-400'
                       : inputLevelPct > 25
                       ? 'bg-emerald-400'
                       : 'bg-amber-400'
                   }`}
                 />
               </div>
             </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono text-zinc-500">GATE</span>
              <input
                type="range"
                min={0.004}
                max={0.05}
                step={0.002}
                value={noiseGate}
                onChange={(e) => setNoiseGate(Number(e.target.value))}
                className="w-24 accent-amber-400"
              />
              <span className="font-mono text-[10px] text-zinc-400 w-10">
                {Math.round(noiseGate * 1000)}m
              </span>
              <button
                type="button"
                disabled={!micActive || calibratingNoiseGate}
                onClick={() => {
                  calibrationRef.current = { active: true, started: performance.now(), samples: [] };
                  setCalibratingNoiseGate(true);
                }}
                className="rounded-md border border-white/[0.08] px-2 py-1 text-[10px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
              >
                {calibratingNoiseGate ? 'Listening…' : 'Auto-Calibrate Room Noise'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'detector', label: 'Note & Chord AI', icon: AudioLines },
                { id: 'riff', label: 'Sound / Hum → TAB', icon: Music4 },
                { id: 'tempo', label: 'Clap / Tap → BPM', icon: Drum },
                { id: 'interactive', label: 'Harmony Echo & Match', icon: Sparkles },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setSubTab(t.id)}
                  className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer transition ${
                    active
                      ? 'border-amber-400/50 bg-amber-500/15 text-amber-300 font-semibold'
                      : 'border-white/[0.07] bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {micError && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {micError}
          </div>
        )}
        {micNotice && (
          <div role="status" className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {micNotice}
          </div>
        )}
      </div>

      {/* TAB 1: LIVE NOTE & CHORD DETECTOR + LIVE NECK + PROGRESSION CAPTURER */}
      {subTab === 'detector' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left: Main Pitch & Chord Readout */}
            <div className="lg:col-span-5 rounded-2xl border border-white/[0.08] bg-[#111115] p-5 flex flex-col justify-between space-y-4">
              <div className="flex items-center justify-between">
                <span className="rounded-md border border-white/[0.08] bg-zinc-950 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  {isPolyDisplay ? 'Chord / Strum Detection' : 'Single Note / Pitch'}
                </span>
                <div className="flex items-center gap-1.5">
                  {(liveChord || liveNote) && (
                    <button
                      onClick={() => {
                        if (isPolyDisplay && liveChord) {
                          const base = 48 + liveChord.rootPc;
                          audioEngine.playGuitarChord(
                            liveChord.intervals.map((iv) => base + iv),
                            1.4,
                            0.3,
                            0.03
                          );
                        } else if (liveNote) {
                          audioEngine.playGuitarNote(liveNote.midi, 1.1, 0.38);
                        }
                      }}
                      className="flex items-center gap-1 rounded-md border border-white/[0.08] bg-zinc-950 px-2 py-0.5 text-[11px] text-emerald-300 hover:bg-zinc-800 cursor-pointer"
                    >
                      <Volume2 className="h-3 w-3" /> Audition
                    </button>
                  )}
                </div>
              </div>

              <div className="text-center py-2">
                {isPolyDisplay ? (
                  liveChord ? (
                    <>
                      <div className="font-display text-5xl font-bold text-amber-300 tracking-tight">
                        {liveChord.chord}
                      </div>
                      <div className="mt-2 flex flex-wrap justify-center gap-1.5 text-xs">
                        <span className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-zinc-300">
                          {liveChord.confidence}% Match
                        </span>
                        <span className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-emerald-300">
                          Notes:{' '}
                          {liveChord.intervals
                            .map((iv) => noteName(liveChord.rootPc + iv, preferFlats))
                            .join(' · ')}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="py-4 text-zinc-600 font-display text-3xl font-bold">
                      Strum or Play...
                    </div>
                  )
                ) : liveNote ? (
                  <>
                    <div className="font-display text-5xl font-bold text-emerald-300 tracking-tight">
                      {liveNote.name}
                    </div>
                    <div className="mt-2 font-mono text-xs text-zinc-400">
                      {liveNote.freq.toFixed(1)} Hz ·{' '}
                      <span
                        className={
                          Math.abs(liveNote.cents) <= 8 ? 'text-emerald-400 font-bold' : 'text-amber-300'
                        }
                      >
                        {liveNote.cents >= 0 ? `+${liveNote.cents}` : liveNote.cents}¢
                      </span>{' '}
                      · Clarity {Math.round(liveNote.clarity * 100)}%
                    </div>
                    {/* Precision Cents Bar */}
                    <div className="mt-3 mx-auto w-56 h-2 rounded-full bg-zinc-900 border border-white/[0.08] relative">
                      <div className="absolute left-1/2 top-0 bottom-0 w-0.5 bg-zinc-500 -translate-x-1/2" />
                      <div
                        className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3 w-2 rounded-sm ${
                          Math.abs(liveNote.cents) <= 8 ? 'bg-emerald-400' : 'bg-amber-400'
                        }`}
                        style={{
                          left: `${Math.max(4, Math.min(96, 50 + (liveNote.cents / 50) * 46))}%`,
                        }}
                      />
                    </div>
                  </>
                ) : (
                  <div className="py-4 text-zinc-600 font-display text-3xl font-bold">
                    Play or Hum a Note...
                  </div>
                )}
              </div>

              {/* Dual Sync Footer: Secondary Detector + History */}
              <div className="space-y-2 pt-2 border-t border-white/[0.06]">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-zinc-500">
                    {isPolyDisplay
                      ? `Pitch Peek: ${liveNote ? `${liveNote.name} (${liveNote.freq.toFixed(0)} Hz)` : '—'}`
                      : `Harmonic Chord: ${liveChord ? `${liveChord.chord} (${liveChord.confidence}%)` : '—'}`}
                  </span>
                  {liveChord && (
                    <button
                      onClick={() =>
                        setCapturedChords((prev) => [...prev.slice(-15), liveChord.chord])
                      }
                      className="flex items-center gap-0.5 font-medium text-amber-300 hover:text-amber-200 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" /> Lock Chord
                    </button>
                  )}
                </div>

                {recentHistory.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {recentHistory.map((h, i) => (
                      <span
                        key={`${h}-${i}`}
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] border ${
                          i === recentHistory.length - 1
                            ? 'border-amber-400/50 bg-amber-500/15 text-amber-300 font-bold'
                            : 'border-white/[0.06] bg-zinc-950 text-zinc-400'
                        }`}
                      >
                        {h}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Live Oscilloscope + 12-Bin Harmonic Chromagram */}
            <div className="lg:col-span-7 rounded-2xl border border-white/[0.08] bg-[#111115] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <Activity className="h-4 w-4 text-emerald-400" />
                  Live Waveform &amp; 12-Tone Chromagram
                </span>
                <span className="font-mono text-[10px] text-zinc-500">
                  8192-pt FFT · 65 Hz – 1.8 kHz
                </span>
              </div>

              <canvas
                ref={scopeCanvasRef}
                width={720}
                height={92}
                className="w-full h-24 rounded-xl border border-white/[0.07]"
              />

              <div className="grid grid-cols-12 gap-1.5 h-24 items-end rounded-xl border border-white/[0.06] bg-[#08090d] p-3">
                {Array.from({ length: 12 }, (_, pc) => {
                  const pct = Math.min(100, Math.round((chromaBins[pc] / maxChroma) * 100));
                  const inChord = highlightedPcs.has(pc);
                  const isRoot = pc === highlightedRootPc;
                  return (
                    <div key={pc} className="flex flex-col items-center justify-end h-full gap-1">
                      <div className="w-full flex-1 flex items-end">
                        <div
                          className={`w-full rounded-t ${
                            isRoot
                              ? 'bg-amber-400'
                              : inChord
                              ? 'bg-emerald-400'
                              : pct > 35
                              ? 'bg-zinc-500'
                              : 'bg-zinc-800'
                          }`}
                          style={{ height: `${Math.max(6, pct)}%` }}
                        />
                      </div>
                      <span
                        className={`font-mono text-[10px] ${
                          isRoot
                            ? 'text-amber-300 font-bold'
                            : inChord
                              ? 'text-emerald-300 font-semibold'
                              : 'text-zinc-500'
                        }`}
                      >
                        {noteName(pc, preferFlats)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Live Fretboard Tone Mapper */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#111115] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <Guitar className="h-4 w-4 text-amber-400" />
                Live Detected Fingerboard Map (Frets 0–15)
              </span>
              <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Root / Exact Note
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Harmony Tones
                </span>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-white/[0.07] bg-zinc-950 p-2.5">
              <div className="min-w-[700px] space-y-1">
                <div
                  className="grid gap-1 pb-1 border-b border-white/[0.06]"
                  style={{ gridTemplateColumns: '56px repeat(16, minmax(0, 1fr))' }}
                >
                  <div className="font-mono text-[10px] text-zinc-500">Str</div>
                  {Array.from({ length: 16 }, (_, f) => (
                    <div
                      key={f}
                      className={`text-center font-mono text-[10px] ${
                        [0, 3, 5, 7, 9, 12, 15].includes(f)
                          ? 'text-amber-300 font-bold'
                          : 'text-zinc-600'
                      }`}
                    >
                      {f}
                    </div>
                  ))}
                </div>
                {stringsMidi
                  .map((openMidi, sIdx) => ({ openMidi, sIdx }))
                  .reverse()
                  .map(({ openMidi, sIdx }) => (
                    <div
                      key={sIdx}
                      className="grid gap-1 items-center"
                      style={{ gridTemplateColumns: '56px repeat(16, minmax(0, 1fr))' }}
                    >
                      <div className="font-mono text-[11px] font-bold text-zinc-400">
                        {stringsMidi.length - sIdx} ({noteName(openMidi, preferFlats)})
                      </div>
                      {Array.from({ length: 16 }, (_, fret) => {
                        const midi = openMidi + fret;
                        const pc = mod12(midi);
                        const isExact = liveNote?.midi === midi;
                        const isRoot = pc === highlightedRootPc;
                        const isMember = highlightedPcs.has(pc);
                        return (
                          <button
                            key={fret}
                            onClick={() => audioEngine.playGuitarNote(midi, 0.9, 0.38)}
                            className={`h-6 rounded font-mono text-[10px] transition cursor-pointer ${
                              isExact
                                ? 'bg-amber-400 text-zinc-950 font-bold ring-2 ring-amber-200'
                                : isRoot
                                  ? 'bg-amber-500/80 text-zinc-950 font-bold'
                                  : isMember
                                    ? 'bg-emerald-500/75 text-zinc-950 font-semibold'
                                    : 'bg-[#111115] text-zinc-700 hover:text-zinc-300'
                            }`}
                          >
                            {isExact || isRoot || isMember ? noteName(pc, preferFlats) : '·'}
                          </button>
                        );
                      })}
                    </div>
                  ))}
              </div>
            </div>
          </div>

          {/* Sound-to-Progression Auto-Capturer & Scale Matcher */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#111115] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-display text-sm font-bold text-white flex items-center gap-1.5">
                  <Radio className="h-4 w-4 text-amber-400" />
                  Sound-to-Progression Auto-Capturer
                </h4>
                <p className="text-xs text-zinc-500">
                  Strum chords continuously — FretLab locks each steady chord change and identifies your soloing scales.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  onClick={() => setAutoCaptureChords((v) => !v)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    autoCaptureChords
                      ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-white/[0.08] bg-zinc-950 text-zinc-400'
                  }`}
                >
                  {autoCaptureChords ? 'Auto-Capture: ON' : 'Auto-Capture: OFF'}
                </button>
                <button
                  onClick={() => {
                    setCapturedChords([]);
                    lastCommittedChordRef.current = '';
                  }}
                  className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1 text-xs text-zinc-400 hover:text-white cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 min-h-11 rounded-xl border border-white/[0.06] bg-zinc-950 p-2.5">
              {capturedChords.length === 0 ? (
                <span className="text-xs text-zinc-500 px-1">
                  No chords captured yet. Start the mic and hold each strummed chord for ~0.5s...
                </span>
              ) : (
                capturedChords.map((c, idx) => (
                  <button
                    key={`${c}-${idx}`}
                    onClick={() => setCapturedChords((prev) => prev.filter((_, i) => i !== idx))}
                    title="Click to remove chord"
                    className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-1 font-display text-sm font-bold text-amber-200 hover:bg-rose-500/20 hover:border-rose-400/40 cursor-pointer"
                  >
                    {c}
                  </button>
                ))
              )}
            </div>

            {capturedChords.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-zinc-500">Matching Scales:</span>
                  {inferredScaleMatches.map((m) => (
                    <button
                      key={`${m.rootPc}-${m.scale.id}`}
                      onClick={() => onSendChordsToJam(capturedChords, m.rootPc, m.scale.id)}
                      className="rounded-md border border-emerald-400/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                    >
                      {noteName(m.rootPc, shouldUseFlats(m.rootPc, m.scale.isMinorFeel))} {m.scale.name} ({m.score}%)
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => onSendChordsToFinder(capturedChords.join(' - '))}
                    className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                  >
                    <Search className="h-3.5 w-3.5 text-sky-400" /> Open in Scale Finder
                  </button>
                  <button
                    onClick={() => {
                      const top = inferredScaleMatches[0];
                      onSendChordsToJam(
                        capturedChords,
                        top ? top.rootPc : rootPc,
                        top ? top.scale.id : scale.id
                      );
                    }}
                    className="flex items-center gap-1 rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-300 cursor-pointer"
                  >
                    <Layers className="h-3.5 w-3.5" /> Load into Jam &amp; Backing
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SOUND / HUM -> GUITAR TAB */}
      {subTab === 'riff' && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#111115] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Music4 className="h-4 w-4 text-amber-400" />
                Sound / Hum → Live Guitar TAB Transcriber
              </h3>
              <p className="text-xs text-zinc-400">
                Play single notes on guitar or hum/whistle a melody. Steady notes automatically quantize into ergonomic fretboard TAB.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => setRiffListenArmed((v) => !v)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                  riffListenArmed
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-white/[0.08] bg-zinc-950 text-zinc-400'
                }`}
              >
                {riffListenArmed ? 'Capture: ARMED' : 'Capture: PAUSED'}
              </button>
              <button
                onClick={() => setCapturedRiff((prev) => prev.slice(0, -1))}
                disabled={capturedRiff.length === 0}
                className="rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
              >
                Undo
              </button>
              <button
                onClick={() => setCapturedRiff([])}
                disabled={capturedRiff.length === 0}
                className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-400 hover:text-white disabled:opacity-40 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Clear
              </button>
              <button
                onClick={() => {
                  const stepMs = (60 / bpm / 2) * 1000;
                  capturedRiff.forEach((n, idx) => {
                    window.setTimeout(() => {
                      audioEngine.playGuitarNote(n.midi, 0.55, 0.38);
                    }, idx * stepMs);
                  });
                }}
                disabled={capturedRiff.length === 0}
                className="flex items-center gap-1 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-40 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" /> Play TAB
              </button>
              <button
                onClick={() => {
                  if (!asciiRiffTab) return;
                  void navigator.clipboard?.writeText(asciiRiffTab);
                  setCopiedRiffTab(true);
                  window.setTimeout(() => setCopiedRiffTab(false), 1500);
                }}
                disabled={capturedRiff.length === 0}
                className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
              >
                {copiedRiffTab ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedRiffTab ? 'Copied' : 'Copy'}
              </button>
              <button
                onClick={() =>
                  onSendRiffToTabStudio(
                    capturedRiff.map((n) => ({ stringIndex: n.stringIndex, fret: n.fret }))
                  )
                }
                disabled={capturedRiff.length === 0}
                className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40 cursor-pointer"
              >
                Send to TAB Studio
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-zinc-950 px-3.5 py-2 text-xs">
            <span className="text-zinc-400">
              Live Pitch Cursor:{' '}
              <strong className="font-mono text-emerald-300">
                {liveNote ? `${liveNote.name} (${liveNote.freq.toFixed(1)} Hz)` : '—'}
              </strong>
            </span>
            <span className="font-mono text-zinc-500">{capturedRiff.length} / 32 Notes Captured</span>
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-zinc-950 p-4 font-mono text-xs overflow-x-auto">
            {capturedRiff.length === 0 ? (
              <div className="py-8 text-center text-zinc-500">
                Start the microphone and pluck/hum notes cleanly — captured TAB lines will scroll here automatically.
              </div>
            ) : (
              <pre className="text-zinc-200 leading-6 whitespace-pre">{asciiRiffTab}</pre>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: CLAP / TAP / AUDIO -> TEMPO BPM */}
      {subTab === 'tempo' && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#111115] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Drum className="h-4 w-4 text-amber-400" />
                Clap, Body-Tap or Strum → Instant Tempo Detector
              </h3>
              <p className="text-xs text-zinc-400">
                Clap your hands, tap your guitar body, or mute-strum quarter notes — FretLab measures beat transients and syncs your Studio BPM.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  tapTimesRef.current = [];
                  setTapTimestamps([]);
                  setDetectedBpm(null);
                  setBpmStability(0);
                }}
                className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset Buffer
              </button>
              <button
                disabled={!detectedBpm}
                onClick={() => {
                  if (detectedBpm) onChangeBpm(detectedBpm);
                }}
                className="rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40 cursor-pointer"
              >
                Sync Studio BPM ({detectedBpm ?? bpm})
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
            <div className="rounded-xl border border-white/[0.08] bg-zinc-950 p-5 text-center space-y-2">
              <div className="flex items-center justify-center gap-2">
                <span
                  className={`h-3 w-3 rounded-full transition-transform ${
                    beatFlash ? 'bg-amber-400 scale-125' : 'bg-zinc-700'
                  }`}
                />
                <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                  Detected Groove BPM
                </span>
              </div>
              <div className="font-display text-5xl font-bold text-amber-300">
                {detectedBpm ?? '—'}
              </div>
              <div className="font-mono text-xs text-zinc-500">
                {detectedBpm ? `Stability ${bpmStability}%` : 'Clap steady 4 beats...'}
              </div>
            </div>

            <div className="md:col-span-2 rounded-xl border border-white/[0.08] bg-zinc-950 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-300">Transient Onset Beats ({tapTimestamps.length})</span>
                <span className="font-mono text-zinc-500">Current Studio: {bpm} BPM</span>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {tapTimestamps.length === 0 ? (
                  <span className="text-xs text-zinc-600">
                    Waiting for percussive claps or taps... (Make sure Noise Gate is below your clap peak!)
                  </span>
                ) : (
                  tapTimestamps.slice(1).map((t, i) => {
                    const deltaMs = t - tapTimestamps[i];
                    const instBpm = Math.round(60000 / Math.max(200, deltaMs));
                    return (
                      <div
                        key={t}
                        className="rounded-lg border border-white/[0.07] bg-[#111115] px-2.5 py-1.5 text-center"
                      >
                        <div className="font-mono text-xs font-bold text-emerald-300">{instBpm} BPM</div>
                        <div className="font-mono text-[10px] text-zinc-500">{Math.round(deltaMs)} ms</div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: HARMONY ECHO & PITCH-MATCH CHALLENGE */}
      {subTab === 'interactive' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Card A: AI Harmony Echo */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#111115] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-violet-400" />
                  Call &amp; Harmony Echo
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Hold a note on guitar or voice — FretLab answers back with harmonized {scale.name} intervals.
                </p>
              </div>
              <button
                onClick={() => setEchoEnabled((v) => !v)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  echoEnabled
                    ? 'border-violet-400/60 bg-violet-500/20 text-violet-200'
                    : 'border-white/[0.08] bg-zinc-950 text-zinc-400'
                }`}
              >
                {echoEnabled ? 'Echo: ACTIVE' : 'Echo: OFF'}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  { id: 'octave', label: '+Octave' },
                  { id: 'third', label: 'Diatonic 3rd' },
                  { id: 'fifth', label: 'Power 5th' },
                  { id: 'triad', label: 'Full Triad' },
                ] as const
              ).map((hm) => (
                <button
                  key={hm.id}
                  onClick={() => setHarmonyMode(hm.id)}
                  className={`rounded-lg border px-2.5 py-2 text-xs font-medium cursor-pointer transition ${
                    harmonyMode === hm.id
                      ? 'border-amber-400/50 bg-amber-500/15 text-amber-300 font-semibold'
                      : 'border-white/[0.07] bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {hm.label}
                </button>
              ))}
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-zinc-950 p-3 text-xs text-zinc-400">
              Active Scale Lock:{' '}
              <strong className="text-zinc-200">
                {noteName(rootPc, preferFlats)} {scale.name}
              </strong>{' '}
              · Live Input:{' '}
              <strong className="font-mono text-emerald-300">{liveNote ? liveNote.name : '—'}</strong>
            </div>
          </div>

          {/* Card B: Play & Match Target Note */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#111115] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <Award className="h-4 w-4 text-emerald-400" />
                  Hit the Target Pitch (Mic Trainer)
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Play or sing the target note within ±20¢ to score a streak.
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1 font-mono text-xs text-amber-300">
                Streak {matchStreak.hit}/{matchStreak.total}
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.07] bg-zinc-950 p-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-[10px] font-mono uppercase text-zinc-500">Target Note</div>
                <div className="font-display text-3xl font-bold text-white">
                  {midiToNoteName(targetQuizMidi, preferFlats)}{' '}
                  <span className="font-mono text-xs text-zinc-500 font-normal">
                    ({midiToFreq(targetQuizMidi).toFixed(1)} Hz)
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => audioEngine.playGuitarNote(targetQuizMidi, 1.0, 0.38)}
                  className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5 text-emerald-400" /> Hear
                </button>
                <button
                  onClick={pickNextQuizTarget}
                  className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-300 cursor-pointer"
                >
                  Next Note
                </button>
              </div>
            </div>

            {targetHitFeedback && (
              <div
                className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                  targetHitFeedback.ok
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-amber-400/40 bg-amber-500/10 text-amber-200'
                }`}
              >
                {targetHitFeedback.msg}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

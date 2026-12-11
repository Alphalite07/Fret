import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Compass,
  Ear,
  Grid,
  Music,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type {
  ChordVoicing,
  ScaleDefinition,
} from '../engine/theory';
import {
  CAGED_ORDER,
  CIRCLE_OF_FIFTHS_ORDER,
  INTERVAL_FULL_NAMES,
  INTERVAL_NAMES,
  MODE_BRIGHTNESS_SPECTRUM,
  findChordVoicings,
  getCagedWindows,
  getDiatonicChords,
  midiToNoteName,
  mod12,
  noteName,
  shouldUseFlats,
  transposeChordSymbol,
} from '../engine/theory';
import { audioEngine } from '../engine/audioEngine';

interface TheoryLabProps {
  rootPc: number;
  scale: ScaleDefinition;
  stringsMidi: number[];
  capo: number;
  leftHanded: boolean;
  stringOrientationFlip: boolean;
  onSelectRootAndScale: (rootPc: number, scaleId: string) => void;
  onJumpToCagedShape: (windowIdx: number, bridgeMode: boolean) => void;
  droneActive: boolean;
  onToggleDrone: () => void;
}

const ChordDiagramCard: React.FC<{
  symbol: string;
  voicing: ChordVoicing;
  stringsMidi: number[];
  capo: number;
  leftHanded: boolean;
  stringOrientationFlip: boolean;
}> = ({ symbol, voicing, stringsMidi, capo, leftHanded, stringOrientationFlip }) => {
  const nonZero = voicing.frets.filter((f): f is number => f !== null && f > 0);
  const minFret = nonZero.length > 0 ? Math.min(...nonZero) : 1;
  const startFret = minFret <= 3 ? 1 : minFret;
  const numStrings = voicing.frets.length;

  const handleStrum = () => {
    const midis: number[] = [];
    voicing.frets.forEach((f, sIdx) => {
      if (f !== null) midis.push(stringsMidi[sIdx] + capo + f);
    });
    audioEngine.playGuitarChord(midis, 1.4, 0.3, 0.032);
  };

  return (
    <button
      onClick={handleStrum}
      className="group rounded-xl border border-white/[0.07] bg-zinc-950/70 p-3 text-left hover:border-amber-400/50 transition cursor-pointer"
    >
      <div className="flex items-center justify-between mb-2">
        <span className="font-display text-sm font-bold text-zinc-100 group-hover:text-amber-300">
          {capo > 0 ? `${transposeChordSymbol(symbol, -capo)} shape` : symbol}
        </span>
        <span className="text-[10px] font-mono text-zinc-500">
          {startFret === 1 ? 'Open' : `${startFret}fr`}
        </span>
      </div>
      {capo > 0 && <div className="mb-1 text-[9px] text-zinc-500">Sounds {symbol} · Capo {capo}</div>}

      <svg viewBox="0 0 100 92" className="w-full h-24">
        <line
          x1="14"
          y1="16"
          x2="86"
          y2="16"
          stroke={startFret === 1 ? '#e4e4e7' : '#52525b'}
          strokeWidth={startFret === 1 ? 3 : 1.2}
        />
        {[1, 2, 3, 4].map((row) => (
          <line
            key={row}
            x1="14"
            y1={16 + row * 17}
            x2="86"
            y2={16 + row * 17}
            stroke="#27272a"
            strokeWidth="1"
          />
        ))}
        {voicing.frets.map((_, i) => {
          const mirror = leftHanded !== stringOrientationFlip;
          const displayIndex = mirror ? numStrings - 1 - i : i;
          const x = 14 + (displayIndex * 72) / Math.max(1, numStrings - 1);
          return <line key={i} x1={x} y1="16" x2={x} y2="84" stroke="#52525b" strokeWidth="1.1" />;
        })}

        {startFret > 1 && (
          <text x="2" y="29" fill="#f59e0b" fontSize="9" fontFamily="monospace" fontWeight="bold">
            {startFret}
          </text>
        )}

        {voicing.frets.map((fret, i) => {
          const mirror = leftHanded !== stringOrientationFlip;
          const displayIndex = mirror ? numStrings - 1 - i : i;
          const x = 14 + (displayIndex * 72) / Math.max(1, numStrings - 1);
          if (fret === null) {
            return (
              <text key={i} x={x} y="10" textAnchor="middle" fill="#52525b" fontSize="9" fontFamily="monospace">
                ×
              </text>
            );
          }
          if (fret === 0) {
            return <circle key={i} cx={x} cy="7" r="3" fill="none" stroke="#34d399" strokeWidth="1.4" />;
          }
          const relFret = fret - startFret + 1;
          if (relFret < 1 || relFret > 4) return null;
          const cy = 16 + (relFret - 0.5) * 17;
          const finger = voicing.fingers[i];
          return (
            <g key={i}>
              <circle cx={x} cy={cy} r="5.6" fill="#f59e0b" stroke="#09090b" strokeWidth="1" />
              {finger !== null && (
                <text x={x} y={cy + 2.5} textAnchor="middle" fill="#09090b" fontSize="7" fontFamily="monospace" fontWeight="bold">
                  {finger}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-zinc-500">
        <span className="truncate text-amber-300/80 font-medium">{voicing.voicingType}</span>
        <Volume2 className="h-3 w-3 text-emerald-400 opacity-70 group-hover:opacity-100 shrink-0" />
      </div>
    </button>
  );
};

export const TheoryLab: React.FC<TheoryLabProps> = ({
  rootPc,
  scale,
  stringsMidi,
  capo,
  leftHanded,
  stringOrientationFlip,
  onSelectRootAndScale,
  onJumpToCagedShape,
  droneActive,
  onToggleDrone,
}) => {
  const [subTab, setSubTab] = useState<
    'chords' | 'circle' | 'modes' | 'caged' | 'piano' | 'sight' | 'trainer'
  >('chords');
  const [sightTargetMidi, setSightTargetMidi] = useState<number>(52);
  const [sightAccidentals, setSightAccidentals] = useState<boolean>(false);
  const [sightShowLabels, setSightShowLabels] = useState<boolean>(false);
  const [sightStreak, setSightStreak] = useState<{ hit: number; total: number }>({
    hit: 0,
    total: 0,
  });
  const [sightFeedback, setSightFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [customChordQuery, setCustomChordQuery] = useState('');
  const [selectedChordIdx, setSelectedChordIdx] = useState(0);

  const [trainerMode, setTrainerMode] = useState<'ear' | 'fretboard'>('ear');
  const [streak, setStreak] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [earChallenge, setEarChallenge] = useState<{ rootMidi: number; interval: number }>(() => ({
    rootMidi: 57,
    interval: 7,
  }));
  const [fretChallenge, setFretChallenge] = useState<{ stringIdx: number; fret: number; pc: number }>(() => ({
    stringIdx: 0,
    fret: 5,
    pc: mod12((stringsMidi[0] ?? 40) + capo + 5),
  }));

  const preferFlats = shouldUseFlats(rootPc, scale.isMinorFeel);
  const diatonicChords = useMemo(() => getDiatonicChords(rootPc, scale), [rootPc, scale]);
  const cagedWindows = useMemo(
    () => getCagedWindows(rootPc, stringsMidi.map((midi) => midi + capo), Math.max(0, 22 - capo), scale.isMinorFeel),
    [rootPc, stringsMidi, capo, scale.isMinorFeel]
  );

  const activeChordSymbol =
    customChordQuery.trim() || diatonicChords[selectedChordIdx % diatonicChords.length]?.symbol || 'Am';

  const chordVoicings = useMemo(
    () => findChordVoicings(transposeChordSymbol(activeChordSymbol, -capo), stringsMidi),
    [activeChordSymbol, stringsMidi, capo]
  );
  const sightFretOrder = useMemo(
    () => {
      const frets = Array.from({ length: 13 }, (_, fret) => fret);
      return leftHanded ? frets.reverse() : frets;
    },
    [leftHanded]
  );
  const sightStringOrder = useMemo(
    () => {
      const indices = stringsMidi.map((_, index) => index);
      return stringOrientationFlip ? indices : indices.reverse();
    },
    [stringsMidi, stringOrientationFlip]
  );

  const playEarPrompt = (challenge = earChallenge) => {
    audioEngine.playGuitarNote(challenge.rootMidi, 0.9, 0.4);
    window.setTimeout(() => {
      audioEngine.playGuitarNote(challenge.rootMidi + challenge.interval, 1.1, 0.42);
    }, 450);
  };

  const nextEarQuestion = () => {
    const allowed = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    const iv = allowed[Math.floor(Math.random() * allowed.length)];
    const rootMidi = 50 + Math.floor(Math.random() * 12);
    const next = { rootMidi, interval: iv };
    setEarChallenge(next);
    setFeedback(null);
    playEarPrompt(next);
  };

  const nextSightQuestion = () => {
    const soundingStrings = stringsMidi.map((midi) => midi + capo);
    const lowMidi = Math.min(...soundingStrings);
    const highMidi = Math.max(...soundingStrings) + 12;
    const diatonicPcs = new Set([0, 2, 4, 5, 7, 9, 11]);
    const candidates: number[] = [];
    for (let m = lowMidi; m <= highMidi; m++) {
      if (sightAccidentals || diatonicPcs.has(mod12(m))) {
        candidates.push(m);
      }
    }
    const pool = candidates.length > 0 ? candidates : [52];
    let picked = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1 && picked === sightTargetMidi) {
      picked = pool[(pool.indexOf(picked) + 1) % pool.length];
    }
    setSightTargetMidi(picked);
    setSightFeedback(null);
    audioEngine.playGuitarNote(picked, 1.0, 0.36);
  };

  const handleSightFretClick = (sIdx: number, fret: number) => {
    const clickedMidi = stringsMidi[sIdx] + capo + fret;
    audioEngine.playGuitarNote(clickedMidi, 0.9, 0.42);
    const ok = clickedMidi === sightTargetMidi;
    setSightStreak((prev) => ({ hit: prev.hit + (ok ? 1 : 0), total: prev.total + 1 }));
    if (ok) {
      setSightFeedback({
        ok: true,
        msg: `Exact pitch! Written ${midiToNoteName(sightTargetMidi + 12, preferFlats)} (sounds ${midiToNoteName(sightTargetMidi, preferFlats)}) — String ${stringsMidi.length - sIdx}, Fret ${fret} above capo.`,
      });
    } else {
      const dir = clickedMidi < sightTargetMidi ? 'higher pitch' : 'lower pitch';
      setSightFeedback({
        ok: false,
        msg: `Clicked ${midiToNoteName(clickedMidi, preferFlats)} (written ${midiToNoteName(clickedMidi + 12, preferFlats)}). Target is ${dir}.`,
      });
    }
  };

  const nextFretQuestion = () => {
    const sIdx = Math.floor(Math.random() * stringsMidi.length);
    const fret = Math.floor(Math.random() * 13);
    setFretChallenge({
      stringIdx: sIdx,
      fret,
      pc: mod12(stringsMidi[sIdx] + capo + fret),
    });
    setFeedback(null);
    audioEngine.playGuitarNote(stringsMidi[sIdx] + capo + fret, 1.0, 0.38);
  };

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#111115] overflow-hidden">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-950/90 p-0.5 border border-white/[0.06]">
          {(
            [
              { id: 'chords', label: 'Chords & Voicings', icon: Grid },
              { id: 'circle', label: 'Circle of Fifths', icon: Compass },
              { id: 'modes', label: 'Modes Spectrum', icon: Sparkles },
              { id: 'caged', label: 'CAGED Atlas', icon: BookOpen },
              { id: 'piano', label: 'Piano Sync', icon: Grid },
              { id: 'sight', label: 'Sight Reading', icon: Music },
              { id: 'trainer', label: 'Ear & Neck Quiz', icon: Ear },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setSubTab(tab.id)}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                  subTab === tab.id
                    ? 'bg-zinc-100 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <span className="font-mono text-xs text-zinc-400">
          <strong className="text-amber-400">{noteName(rootPc, preferFlats)}</strong> {scale.name}
        </span>
      </div>

      <div className="p-5">
        {/* 1. Diatonic Chords & Voicings */}
        {subTab === 'chords' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-white">
                  Diatonic Chords & Playable Fretboard Shapes
                </h3>
                <p className="text-xs text-zinc-500">
                  Click any harmonized chord in {noteName(rootPc, preferFlats)} {scale.name} to hear and inspect voicings.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Lookup chord (e.g. Bm7b5)"
                  value={customChordQuery}
                  onChange={(e) => setCustomChordQuery(e.target.value)}
                  className="w-48 rounded-lg border border-white/[0.08] bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
                />
                {customChordQuery && (
                  <button
                    onClick={() => setCustomChordQuery('')}
                    className="rounded-lg border border-white/[0.08] px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {diatonicChords.map((ch, idx) => {
                const isSelected = !customChordQuery && idx === selectedChordIdx;
                return (
                  <button
                    key={ch.roman + idx}
                    onClick={() => {
                      setCustomChordQuery('');
                      setSelectedChordIdx(idx);
                      audioEngine.playChordComp(ch.symbol, 1.3, 0.55, 'strum');
                    }}
                    className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                      isSelected
                        ? 'border-amber-400/60 bg-amber-500/10'
                        : 'border-white/[0.06] bg-zinc-950/70 hover:border-white/[0.15]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-amber-400">{ch.roman}</span>
                      <span className="text-[10px] text-zinc-600">#{ch.degree}</span>
                    </div>
                    <div className="mt-1 font-display text-base font-bold text-zinc-100">{ch.symbol}</div>
                    <div className="text-[10px] text-zinc-500 mt-0.5">{ch.modeName}</div>
                  </button>
                );
              })}
            </div>

            <div>
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
                Voicings for <span className="text-zinc-200">{activeChordSymbol}</span>
              </h4>
              {chordVoicings.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  {chordVoicings.map((v, i) => (
                    <ChordDiagramCard
                      key={`${v.name}-${i}`}
                      symbol={activeChordSymbol}
                      voicing={v}
                      stringsMidi={stringsMidi}
                      capo={capo}
                      leftHanded={leftHanded}
                      stringOrientationFlip={stringOrientationFlip}
                    />
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-white/[0.06] bg-zinc-950/60 p-4 text-xs text-zinc-400">
                  No standard 4-fret voicings found for "{activeChordSymbol}" in this tuning.
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2. Interactive Circle of Fifths */}
        {subTab === 'circle' && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            <div className="md:col-span-6 flex justify-center">
              <svg viewBox="-160 -160 320 320" className="w-full max-w-[340px] select-none">
                {CIRCLE_OF_FIFTHS_ORDER.map((item, idx) => {
                  const angleDeg = idx * 30 - 90;
                  const rad = (angleDeg * Math.PI) / 180;
                  const ox = Math.cos(rad) * 122;
                  const oy = Math.sin(rad) * 122;
                  const ix = Math.cos(rad) * 76;
                  const iy = Math.sin(rad) * 76;

                  const isMajorActive = mod12(rootPc) === item.major && !scale.isMinorFeel;
                  const isMinorActive = mod12(rootPc) === item.minor && scale.isMinorFeel;

                  return (
                    <g key={item.label}>
                      <g onClick={() => onSelectRootAndScale(item.major, 'major')} className="cursor-pointer">
                        <circle
                          cx={ox}
                          cy={oy}
                          r={21}
                          fill={isMajorActive ? '#f59e0b' : '#18181b'}
                          stroke={isMajorActive ? '#fde68a' : '#27272a'}
                          strokeWidth={isMajorActive ? 2 : 1}
                        />
                        <text
                          x={ox}
                          y={oy + 1}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fontSize="11"
                          fontWeight="bold"
                          fill={isMajorActive ? '#09090b' : '#f4f4f5'}
                        >
                          {item.label}
                        </text>
                        <text
                          x={ox}
                          y={oy + 11.5}
                          textAnchor="middle"
                          fontSize="6.5"
                          fill={isMajorActive ? '#451a03' : '#71717a'}
                        >
                          {item.accidentals}
                        </text>
                      </g>

                      <g onClick={() => onSelectRootAndScale(item.minor, 'natural-minor')} className="cursor-pointer">
                        <circle
                          cx={ix}
                          cy={iy}
                          r={15}
                          fill={isMinorActive ? '#34d399' : '#111115'}
                          stroke={isMinorActive ? '#a7f3d0' : '#27272a'}
                          strokeWidth={isMinorActive ? 2 : 1}
                        />
                        <text
                          x={ix}
                          y={iy + 0.5}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fontSize="8.5"
                          fontWeight="600"
                          fill={isMinorActive ? '#09090b' : '#a1a1aa'}
                        >
                          {item.minorLabel}
                        </text>
                      </g>
                    </g>
                  );
                })}
                <text x="0" y="-5" textAnchor="middle" fill="#71717a" fontSize="9" fontWeight="600">
                  CIRCLE OF
                </text>
                <text x="0" y="9" textAnchor="middle" fill="#f59e0b" fontSize="11" fontWeight="bold">
                  FIFTHS
                </text>
              </svg>
            </div>

            <div className="md:col-span-6 space-y-2.5 text-xs">
              <h3 className="font-display text-base font-bold text-white">Circle of Fifths Navigation</h3>
              <p className="text-zinc-400">
                Click any outer Major or inner Relative Minor slice to transpose your entire fretboard immediately.
              </p>
              <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-3">
                <span className="font-semibold text-amber-400">I – IV – V Neighbors: </span>
                <span className="text-zinc-400">
                  Counter-clockwise neighbor is your IV chord; clockwise neighbor is your V chord.
                </span>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-3">
                <span className="font-semibold text-emerald-400">Relative Twins: </span>
                <span className="text-zinc-400">
                  Outer Major & inner Minor share identical notes and CAGED shapes (e.g. C Major = A Minor).
                </span>
              </div>
            </div>
          </div>
        )}

        {/* 3. Modes Brightness Spectrum */}
        {subTab === 'modes' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-white">
                  Modal Brightness Spectrum (Brightest → Darkest over {noteName(rootPc, preferFlats)})
                </h3>
                <p className="text-xs text-zinc-500">
                  Turn on the Root+5th Drone and click through modes to hear each characteristic interval!
                </p>
              </div>
              <button
                onClick={onToggleDrone}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  droneActive
                    ? 'border-amber-400/60 bg-amber-500/15 text-amber-300'
                    : 'border-white/[0.08] bg-zinc-950 text-zinc-300 hover:bg-zinc-900'
                }`}
              >
                <Volume2 className="h-3.5 w-3.5" />
                {droneActive ? `Drone ON (${noteName(rootPc, preferFlats)})` : 'Start Modal Drone'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {MODE_BRIGHTNESS_SPECTRUM.map((m) => {
                const isSelected = scale.id === m.id;
                return (
                  <button
                    key={m.id}
                    onClick={() => onSelectRootAndScale(rootPc, m.id)}
                    className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                      isSelected
                        ? 'border-amber-400/60 bg-amber-500/10'
                        : 'border-white/[0.06] bg-zinc-950/70 hover:border-white/[0.15]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display text-sm font-bold text-zinc-100">{m.name}</span>
                      <span className="rounded bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] text-violet-300">
                        {m.charInterval}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-1">{m.mood}</p>
                    <div className="mt-2 h-1 rounded-full bg-zinc-900 overflow-hidden">
                      <div
                        className="h-full bg-amber-400"
                        style={{ width: `${(m.brightness / 7) * 100}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 4. CAGED Switching Atlas */}
        {subTab === 'caged' && (
          <div className="space-y-4">
            <div>
              <h3 className="font-display text-sm font-bold text-white">
                CAGED Sequence & Shape Switching ({noteName(rootPc, preferFlats)})
              </h3>
              <p className="text-xs text-zinc-500">
                Shapes always repeat in order <span className="text-zinc-200 font-mono">{CAGED_ORDER.join(' → ')}</span>.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {cagedWindows.map((win, idx) => (
                <div
                  key={`${win.shape}-${win.minFret}`}
                  className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-3.5 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-amber-400">
                        {win.shape}-Shape · Box {win.pentatonicBox}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-500">
                        f{win.minFret}–{win.maxFret}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-zinc-400 leading-relaxed">{win.tip}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => onJumpToCagedShape(idx, false)}
                      className="flex-1 rounded-lg border border-white/[0.08] bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                    >
                      Solo Box
                    </button>
                    <button
                      onClick={() => onJumpToCagedShape(idx, true)}
                      className="flex items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-500/10 px-2.5 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                    >
                      Bridge <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5. Ear & Fretboard Trainer */}
        {subTab === 'trainer' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 rounded-lg bg-zinc-950 p-0.5 border border-white/[0.06]">
                <button
                  onClick={() => {
                    setTrainerMode('ear');
                    setFeedback(null);
                  }}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition cursor-pointer ${
                    trainerMode === 'ear' ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-400'
                  }`}
                >
                  Interval Ear Trainer
                </button>
                <button
                  onClick={() => {
                    setTrainerMode('fretboard');
                    setFeedback(null);
                  }}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition cursor-pointer ${
                    trainerMode === 'fretboard' ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-400'
                  }`}
                >
                  Fretboard Note Quiz
                </button>
              </div>
              <div className="flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-mono text-amber-300">
                <Award className="h-3.5 w-3.5" />
                Streak: {streak}
              </div>
            </div>

            {trainerMode === 'ear' ? (
              <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="font-display text-sm font-bold text-white">Identify Interval by Ear</h4>
                    <p className="text-xs text-zinc-500">Hear two notes and identify the interval distance.</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => playEarPrompt()}
                      className="flex items-center gap-1.5 rounded-lg bg-zinc-100 text-zinc-950 px-3 py-1.5 text-xs font-semibold hover:bg-white cursor-pointer"
                    >
                      <Volume2 className="h-3.5 w-3.5" /> Play
                    </button>
                    <button
                      onClick={nextEarQuestion}
                      className="rounded-lg border border-white/[0.08] px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((iv) => (
                    <button
                      key={iv}
                      onClick={() => {
                        if (iv === earChallenge.interval) {
                          setStreak((s) => s + 1);
                          setFeedback(`Correct — ${INTERVAL_FULL_NAMES[iv]} (${INTERVAL_NAMES[iv]})`);
                          window.setTimeout(nextEarQuestion, 850);
                        } else {
                          setStreak(0);
                          setFeedback(`Not ${INTERVAL_NAMES[iv]} — listen again!`);
                        }
                      }}
                      className="rounded-lg border border-white/[0.06] bg-zinc-900/80 px-3 py-2 text-xs hover:border-amber-400/50 transition cursor-pointer"
                    >
                      <div className="font-mono font-bold text-amber-400">{INTERVAL_NAMES[iv]}</div>
                      <div className="text-[10px] text-zinc-500">{INTERVAL_FULL_NAMES[iv]}</div>
                    </button>
                  ))}
                </div>
                {feedback && <div className="text-xs text-emerald-400 font-medium">{feedback}</div>}
              </div>
            ) : (
              <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="font-display text-sm font-bold text-white">Fretboard Note Quiz</h4>
                    <p className="text-xs text-zinc-400">
                      Identify:{' '}
                      <strong className="text-amber-300 font-mono">
                        String {stringsMidi.length - fretChallenge.stringIdx} (Open{' '}
                        {noteName(mod12(stringsMidi[fretChallenge.stringIdx] + capo))}) · Fret {fretChallenge.fret} above capo
                      </strong>
                    </p>
                  </div>
                  <button
                    onClick={nextFretQuestion}
                    className="rounded-lg border border-white/[0.08] px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                  >
                    Next Fret
                  </button>
                </div>

                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                  {Array.from({ length: 12 }, (_, pc) => (
                    <button
                      key={pc}
                      onClick={() => {
                        if (pc === fretChallenge.pc) {
                          setStreak((s) => s + 1);
                          setFeedback(`Spot on — ${noteName(pc)}.`);
                          window.setTimeout(nextFretQuestion, 750);
                        } else {
                          setStreak(0);
                          setFeedback(`Not ${noteName(pc)}. Count semitones up from the open string.`);
                        }
                      }}
                      className="rounded-lg border border-white/[0.06] bg-zinc-900/80 py-2 font-mono text-xs font-bold text-zinc-200 hover:border-amber-400/50 cursor-pointer"
                    >
                      {noteName(pc)}
                    </button>
                  ))}
                </div>
                {feedback && <div className="text-xs text-emerald-400 font-medium">{feedback}</div>}
              </div>
            )}
          </div>
        )}

        {/* 6. Interactive Piano Keys Sync */}
        {subTab === 'piano' && (
          <div className="space-y-4">
            <div>
              <h3 className="font-display text-sm font-bold text-white">
                Piano Keyboard Sync — {noteName(rootPc, preferFlats)} {scale.name}
              </h3>
              <p className="text-xs text-zinc-500">
                Visualize linear intervals on a 2-octave keyboard and click any key to audition.
              </p>
            </div>
            <div className="overflow-x-auto pb-2">
              <div className="relative flex h-36 min-w-[680px] select-none rounded-xl border border-white/[0.08] bg-zinc-950 p-2">
                {Array.from({ length: 24 }, (_, offset) => {
                  const midi = 48 + offset; // C3..B4
                  const pc = mod12(midi);
                  const isBlack = [1, 3, 6, 8, 10].includes(pc);
                  const inScale = scale.intervals.some((iv) => mod12(rootPc + iv) === pc);
                  const isRoot = pc === mod12(rootPc);
                  const ivName = INTERVAL_NAMES[mod12(pc - rootPc)];
                  if (isBlack) return null;
                  return (
                    <button
                      key={midi}
                      onClick={() => audioEngine.playGuitarNote(midi, 1.0, 0.4)}
                      className={`relative flex-1 mx-[1px] rounded-b-lg border border-zinc-800 flex flex-col items-center justify-end pb-2 transition cursor-pointer ${
                        isRoot
                          ? 'bg-amber-400 text-zinc-950 font-bold'
                          : inScale
                            ? 'bg-zinc-200 text-zinc-900 font-semibold hover:bg-white'
                            : 'bg-zinc-800/80 text-zinc-500 hover:bg-zinc-700'
                      }`}
                    >
                      <span className="font-mono text-[10px]">{noteName(pc, preferFlats)}</span>
                      {inScale && <span className="font-mono text-[9px] opacity-70">{ivName}</span>}
                    </button>
                  );
                })}
                {/* Black keys overlay */}
                <div className="pointer-events-none absolute inset-x-2 top-2 h-20 flex">
                  {Array.from({ length: 24 }, (_, offset) => {
                    const midi = 48 + offset;
                    const pc = mod12(midi);
                    const isBlack = [1, 3, 6, 8, 10].includes(pc);
                    const inScale = scale.intervals.some((iv) => mod12(rootPc + iv) === pc);
                    const isRoot = pc === mod12(rootPc);
                    if (!isBlack) {
                      return <div key={midi} className="flex-1" />;
                    }
                    return (
                      <button
                        key={midi}
                        onClick={() => audioEngine.playGuitarNote(midi, 1.0, 0.4)}
                        className={`pointer-events-auto -mx-2.5 z-10 w-5 h-full rounded-b-md border border-black flex flex-col items-center justify-end pb-1.5 cursor-pointer transition ${
                          isRoot
                            ? 'bg-amber-500 text-zinc-950 font-bold'
                            : inScale
                              ? 'bg-emerald-400 text-zinc-950 font-bold'
                              : 'bg-zinc-950 text-zinc-600 hover:bg-zinc-900'
                        }`}
                      >
                        <span className="font-mono text-[8px]">{noteName(pc, preferFlats)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: TREBLE-CLEF SIGHT-READING TRAINER */}
        {subTab === 'sight' && (() => {
          const writtenMidi = sightTargetMidi + 12;
          const oct = Math.floor(writtenMidi / 12) - 1;
          const pc = mod12(writtenMidi);
          const sharpMap: Record<number, [number, string | null]> = {
            0: [0, null], 1: [0, '#'], 2: [1, null], 3: [1, '#'], 4: [2, null], 5: [3, null],
            6: [3, '#'], 7: [4, null], 8: [4, '#'], 9: [5, null], 10: [5, '#'], 11: [6, null],
          };
          const flatMap: Record<number, [number, string | null]> = {
            0: [0, null], 1: [1, 'b'], 2: [1, null], 3: [2, 'b'], 4: [2, null], 5: [3, null],
            6: [4, 'b'], 7: [4, null], 8: [5, 'b'], 9: [5, null], 10: [6, 'b'], 11: [6, null],
          };
          const [letterIdx, accidental] = (preferFlats ? flatMap : sharpMap)[pc];
          const absStep = oct * 7 + letterIdx;
          // E4 (octave 4, E=2 -> 30) sits on bottom staff line (y = 100)
          const stepPx = 6;
          const yE4 = 100;
          const noteY = yE4 - (absStep - 30) * stepPx;
          const ledgerLines: number[] = [];
          for (let s = 28; s >= absStep; s -= 2) {
            ledgerLines.push(yE4 - (s - 30) * stepPx);
          }
          for (let s = 40; s <= absStep; s += 2) {
            ledgerLines.push(yE4 - (s - 30) * stepPx);
          }
          const stemUp = absStep < 34;

          return (
            <div className="space-y-4">
              <div className="rounded-2xl border border-white/[0.08] bg-[#111115] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                      <Music className="h-4 w-4 text-amber-400" />
                      Treble-Clef Sight Reading (8vb Guitar Notation)
                    </h3>
                    <p className="text-xs text-zinc-400">
                      Read the staff note and click the matching exact pitch on the 12-fret guitar neck (Capo {capo}). Guitar notation is written one octave higher than it sounds.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => setSightAccidentals((v) => !v)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer transition ${
                        sightAccidentals
                          ? 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                          : 'border-white/[0.08] bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {sightAccidentals ? 'Chromatic (# / b)' : 'Natural Notes Only'}
                    </button>
                    <button
                      onClick={() => setSightShowLabels((v) => !v)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer transition ${
                        sightShowLabels
                          ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                          : 'border-white/[0.08] bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {sightShowLabels ? 'Hints: On' : 'Hints: Off'}
                    </button>
                    <button
                      onClick={() => audioEngine.playGuitarNote(sightTargetMidi, 1.0, 0.4)}
                      className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                    >
                      <Volume2 className="h-3.5 w-3.5 text-emerald-400" /> Hear
                    </button>
                    <button
                      onClick={nextSightQuestion}
                      className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-300 cursor-pointer"
                    >
                      Next Note
                    </button>
                    <div className="rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1 font-mono text-xs text-amber-300">
                      {sightStreak.hit}/{sightStreak.total}
                    </div>
                  </div>
                </div>

                {/* Grand-clean SVG Treble Staff + Notehead */}
                <div className="rounded-xl border border-white/[0.07] bg-zinc-950/90 p-4 flex flex-col sm:flex-row items-center gap-5">
                  <svg viewBox="0 0 360 156" className="w-full max-w-[380px] h-40 shrink-0">
                    {/* 5 treble staff lines: F5(48), D5(60), B4(72), G4(84), E4(96..100) -> use yE4=100 */}
                    {[0, 1, 2, 3, 4].map((lineIdx) => {
                      const ly = yE4 - lineIdx * (stepPx * 2);
                      return (
                        <line
                          key={lineIdx}
                          x1="20"
                          y1={ly}
                          x2="340"
                          y2={ly}
                          stroke="rgba(255,255,255,0.22)"
                          strokeWidth="1.2"
                        />
                      );
                    })}

                    {/* Vector Treble Clef (G clef curling on G4 line y = 88) */}
                    <g fill="none" stroke="#a1a1aa" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M 56 112 C 62 118, 70 112, 68 104 L 60 44 C 58 30, 68 24, 72 34 C 76 44, 52 62, 48 80 C 45 94, 58 102, 70 96 C 78 92, 78 80, 68 78 C 59 76, 56 85, 62 90" />
                    </g>
                    <text x="58" y="128" fill="#71717a" fontSize="9" fontFamily="monospace" fontWeight="bold">
                      8vb
                    </text>

                    {/* Ledger lines when outside staff */}
                    {ledgerLines.map((ly, idx) => (
                      <line
                        key={idx}
                        x1="168"
                        y1={ly}
                        x2="212"
                        y2={ly}
                        stroke="#e4e4e7"
                        strokeWidth="1.4"
                      />
                    ))}

                    {/* Accidental */}
                    {accidental && (
                      <text
                        x="164"
                        y={noteY + 5}
                        fill="#fbbf24"
                        fontSize="16"
                        fontFamily="serif"
                        fontWeight="bold"
                      >
                        {accidental === '#' ? '♯' : '♭'}
                      </text>
                    )}

                    {/* Note stem & oval head */}
                    <ellipse
                      cx="190"
                      cy={noteY}
                      rx="7.5"
                      ry="5.2"
                      transform={`rotate(-18 190 ${noteY})`}
                      fill="#f59e0b"
                      stroke="#fef3c7"
                      strokeWidth="0.9"
                    />
                    <line
                      x1={stemUp ? 196.5 : 183.5}
                      y1={noteY}
                      x2={stemUp ? 196.5 : 183.5}
                      y2={stemUp ? noteY - 34 : noteY + 34}
                      stroke="#fbbf24"
                      strokeWidth="1.8"
                    />

                    {/* Guide label when hints enabled or answered */}
                    {(sightShowLabels || sightFeedback?.ok) && (
                      <text
                        x="232"
                        y={noteY + 4}
                        fill="#34d399"
                        fontSize="12"
                        fontFamily="monospace"
                        fontWeight="bold"
                      >
                        Written {midiToNoteName(writtenMidi, preferFlats)} (Sounds {midiToNoteName(sightTargetMidi, preferFlats)})
                      </text>
                    )}
                  </svg>

                  <div className="flex-1 space-y-2 w-full">
                    <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                      Staff Reference
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg border border-white/[0.06] bg-[#111115] px-3 py-2">
                        <div className="text-zinc-500 text-[10px]">Lines (Bottom → Top)</div>
                        <div className="font-mono font-semibold text-zinc-200">E4 · G4 · B4 · D5 · F5</div>
                      </div>
                      <div className="rounded-lg border border-white/[0.06] bg-[#111115] px-3 py-2">
                        <div className="text-zinc-500 text-[10px]">Spaces (Bottom → Top)</div>
                        <div className="font-mono font-semibold text-zinc-200">F4 · A4 · C5 · E5</div>
                      </div>
                    </div>
                    {sightFeedback && (
                      <div
                        className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                          sightFeedback.ok
                            ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                            : 'border-rose-400/40 bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {sightFeedback.msg}
                      </div>
                    )}
                  </div>
                </div>

                {/* Clickable 12-Fret Guitar Neck */}
                <div className="overflow-x-auto rounded-xl border border-white/[0.07] bg-zinc-950 p-3">
                  <div className="min-w-[640px] space-y-1">
                    <div
                      className="grid gap-1 pb-1 border-b border-white/[0.06]"
                      style={{ gridTemplateColumns: '76px repeat(13, minmax(0, 1fr))' }}
                    >
                      <div className="text-[10px] font-mono text-zinc-500 px-1">Str</div>
                      {sightFretOrder.map((fret) => (
                        <div
                          key={fret}
                          className={`text-center font-mono text-[10px] ${
                            [0, 3, 5, 7, 9, 12].includes(fret) ? 'text-amber-300 font-bold' : 'text-zinc-500'
                          }`}
                        >
                          {fret}
                        </div>
                      ))}
                    </div>
                    {sightStringOrder
                      .map((sIdx) => ({ openMidi: stringsMidi[sIdx] + capo, sIdx }))
                      .map(({ openMidi, sIdx }) => (
                        <div
                          key={sIdx}
                          className="grid gap-1 items-center"
                          style={{ gridTemplateColumns: '76px repeat(13, minmax(0, 1fr))' }}
                        >
                          <div className="font-mono text-[11px] font-bold text-zinc-400 px-1">
                            {stringsMidi.length - sIdx} ({noteName(openMidi, preferFlats)})
                          </div>
                          {sightFretOrder.map((fret) => {
                            const midi = openMidi + fret;
                            const isTarget = midi === sightTargetMidi;
                            return (
                              <button
                                key={fret}
                                onClick={() => handleSightFretClick(sIdx, fret)}
                                className={`h-7 rounded border font-mono text-[10px] transition cursor-pointer ${
                                  sightFeedback?.ok && isTarget
                                    ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200 font-bold'
                                    : fret === 0
                                      ? 'border-white/[0.12] bg-zinc-900 text-zinc-300 hover:border-amber-400/60'
                                      : 'border-white/[0.06] bg-[#111115] text-zinc-400 hover:border-amber-400/60 hover:text-amber-200'
                                }`}
                              >
                                {sightShowLabels ? midiToNoteName(midi, preferFlats) : '•'}
                              </button>
                            );
                          })}
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
};

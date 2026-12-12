import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Check,
  Copy,
  Download,
  FileMusic,
  Layers,
  Pause,
  Play,
  Plus,
  Printer,
  Sparkles,
  Trash2,
  Undo2,
  Redo2,
  Volume2,
} from 'lucide-react';
import type {
  ChordSuggestion,
  ProgressionBar,
  ReharmStyle,
  SectionRiffStep,
  SongProject,
  SongSection,
  SongSectionType,
} from '../engine/theory';
import {
  SCALES,
  SONG_BLUEPRINTS,
  STRUM_PATTERNS,
  analyzeProgressionForScales,
  countSyllablesInLine,
  findRhymesForWord,
  generateLickInWindow,
  getRomanForChord,
  getSmartNextChordSuggestions,
  midiToNoteName,
  mod12,
  noteName,
  parseChordSymbol,
  reharmonizeProgression,
  shouldUseFlats,
  transposeChordSymbol,
} from '../engine/theory';
import { DRUM_GROOVES, audioEngine } from '../engine/audioEngine';
import { buildSongMidiBlob } from '../engine/midiExport';
import { renderSongToWavBlob } from '../engine/wavExport';
import { isSavedSong, readStoredArray, writeStoredArray } from '../engine/storage';
import { startLookaheadScheduler } from '../engine/lookaheadScheduler';
import { useUndoableState } from '../hooks/useUndoableState';
import { SpeedTrainer } from './SpeedTrainer';

interface SongMakerProps {
  bpm: number;
  stringsMidi: number[];
  capo: number;
  onChangeBpm: (bpm: number) => void;
  onSyncLiveChord: (chordSymbol: string | null, nextChordSymbol: string | null, sectionBarIdx: number) => void;
  onSendSectionToJam: (bars: ProgressionBar[], rootPc: number, scaleId: string) => void;
  onApplyScale: (rootPc: number, scaleId: string) => void;
  /** Song handed over from the Slowdowner transcriber (nonce-guarded load). */
  importedSong?: { song: SongProject; nonce: number } | null;
}

const SECTION_TYPES: SongSectionType[] = [
  'Intro',
  'Verse',
  'Pre-Chorus',
  'Chorus',
  'Bridge',
  'Guitar Solo',
  'Outro',
];

const ENERGY_BADGE: Record<SongSection['energy'], string> = {
  low: 'border-sky-400/30 bg-sky-500/10 text-sky-300',
  medium: 'border-amber-400/30 bg-amber-500/10 text-amber-300',
  high: 'border-rose-400/30 bg-rose-500/10 text-rose-300',
};

export const SongMaker: React.FC<SongMakerProps> = ({
  bpm,
  stringsMidi,
  capo,
  onChangeBpm,
  onSyncLiveChord,
  onSendSectionToJam,
  onApplyScale,
  importedSong = null,
}) => {
  const [song, setSong, undoSong, redoSong] = useUndoableState<SongProject>(() => ({
    ...SONG_BLUEPRINTS[0],
    sections: SONG_BLUEPRINTS[0].sections.map((s) => ({ ...s, chords: [...s.chords] })),
  }));
  const [selectedSectionId, setSelectedSectionId] = useState<string>(SONG_BLUEPRINTS[0].sections[0].id);
  const [savedSongs, setSavedSongs] = useState<SongProject[]>(() =>
    readStoredArray('fretlab_saved_songs', isSavedSong)
  );

  const [isPlayingSong, setIsPlayingSong] = useState(false);
  const [playhead, setPlayhead] = useState<{ sectionIdx: number; chordIdx: number; repeat: number }>({
    sectionIdx: 0,
    chordIdx: 0,
    repeat: 0,
  });

  const [customChordInput, setCustomChordInput] = useState('');
  const [suggestionFilter, setSuggestionFilter] = useState<ChordSuggestion['category'] | 'All'>('All');
  const [copiedSheet, setCopiedSheet] = useState(false);
  const [rhymeWord, setRhymeWord] = useState('');
  const [showRhymeBox, setShowRhymeBox] = useState(false);
  const [riffSeed, setRiffSeed] = useState(0);
  const [renderingWav, setRenderingWav] = useState(false);

  const selectedSection =
    song.sections.find((s) => s.id === selectedSectionId) ?? song.sections[0];

  const preferFlats = shouldUseFlats(song.keyRootPc, song.isMinorKey);

  // Flatten song timeline into playable chord steps
  const flattenedSteps = useMemo(() => {
    const list: {
      sectionIdx: number;
      sectionId: string;
      chordIdx: number;
      repeat: number;
      chord: string;
      beats: number;
      energy: SongSection['energy'];
      strumPatternId: string;
      riffSteps?: (SectionRiffStep | null)[];
    }[] = [];
    song.sections.forEach((sec, sIdx) => {
      for (let rep = 0; rep < Math.max(1, sec.repeats); rep++) {
        sec.chords.forEach((ch, cIdx) => {
          list.push({
            sectionIdx: sIdx,
            sectionId: sec.id,
            chordIdx: cIdx,
            repeat: rep,
            chord: ch,
            beats: sec.beatsPerChord,
            energy: sec.energy,
            strumPatternId: sec.strumPatternId,
            riffSteps: sec.riffSteps,
          });
        });
      }
    });
    return list;
  }, [song.sections]);

  const songRef = useRef({ song, bpm, flattenedSteps, stringsMidi, capo });
  const syncChordRef = useRef(onSyncLiveChord);

  useEffect(() => {
    songRef.current = { song, bpm, flattenedSteps, stringsMidi, capo };
  }, [song, bpm, flattenedSteps, stringsMidi, capo]);

  useEffect(() => {
    syncChordRef.current = onSyncLiveChord;
  }, [onSyncLiveChord]);

  // Full Song Web Audio Scheduler
  useEffect(() => {
    if (!isPlayingSong) {
      syncChordRef.current(null, null, 0);
      return;
    }

    const ctx = audioEngine.ensureContext();
    let flatIdx = 0;
    let stepInBar = 0;
    let nextTime = ctx.currentTime + 0.05;

    const pendingVisuals: { at: number; sectionIdx: number; chordIdx: number; repeat: number; chord: string; nextChord: string; barIdx: number }[] = [];
    const stopScheduler = startLookaheadScheduler(ctx, (horizon) => {
      const {
        song: curSong,
        bpm: curBpm,
        flattenedSteps: steps,
        stringsMidi: curStrings,
        capo: curCapo,
      } = songRef.current;
      if (steps.length === 0) return;

      const groove = DRUM_GROOVES.find((g) => g.id === curSong.grooveId) ?? DRUM_GROOVES[0];
      const stepsPerBeat = groove.stepsPerBar / 4;
      const stepDur = 60 / curBpm / stepsPerBeat;

      while (nextTime < horizon) {
        const current = steps[flatIdx % steps.length];
        const nextItem = steps[(flatIdx + 1) % steps.length];
        const totalSteps = Math.max(1, Math.round(current.beats * stepsPerBeat));
        const gIdx = stepInBar % groove.stepsPerBar;

        const energyGain = current.energy === 'low' ? 0.45 : current.energy === 'medium' ? 0.72 : 0.95;

        // Drums
        if (current.energy !== 'low') {
          if (groove.kick[gIdx] > 0) audioEngine.playDrumHit('kick', groove.kick[gIdx], energyGain * 0.7, nextTime);
          if (groove.snare[gIdx] > 0) audioEngine.playDrumHit('snare', groove.snare[gIdx], energyGain * 0.7, nextTime);
        }
        if (groove.hat[gIdx] > 0) audioEngine.playDrumHit('hat', groove.hat[gIdx], energyGain * 0.55, nextTime);

        // Authentic Strumming / Picking Pattern DSP on 8th-note subdivisions
        const strumPattern = STRUM_PATTERNS.find((p) => p.id === current.strumPatternId) ?? STRUM_PATTERNS[0];
        const eighthDivider = Math.max(1, Math.round(totalSteps / 8));
        if (stepInBar % eighthDivider === 0) {
          const strumIdx = Math.floor(stepInBar / eighthDivider) % strumPattern.hits.length;
          const hitType = strumPattern.hits[strumIdx];
          if (hitType && hitType !== '-') {
            audioEngine.playStrumHit(current.chord, hitType, stepDur * eighthDivider * 1.4, energyGain * 0.9, nextTime);
          }
        }

        // Section Guitar Riff Sequencer playback
        if (current.riffSteps && current.riffSteps.length > 0 && stepInBar % eighthDivider === 0) {
          const riffIdx = Math.floor(stepInBar / eighthDivider) % current.riffSteps.length;
          const rStep = current.riffSteps[riffIdx];
          if (rStep) {
            const midi = (curStrings[rStep.stringIndex] ?? 40) + curCapo + rStep.fret;
            audioEngine.playGuitarNote(midi, stepDur * eighthDivider * 1.6, energyGain * 0.42, nextTime);
          }
        }

        // Bass
        if (current.energy !== 'low') {
          const bToken = groove.bassPattern[gIdx % groove.bassPattern.length];
          if (bToken !== '-') {
            const parsed = parseChordSymbol(current.chord);
            if (parsed) {
              const bassRoot = 36 + mod12(parsed.bassPc);
              const off = bToken === '5' ? 7 : bToken === '8' ? 12 : bToken === '3' ? (parsed.intervals.includes(3) ? 3 : 4) : 0;
              audioEngine.playBassNote(bassRoot + off, stepDur * 1.4, energyGain * 0.65, nextTime);
            }
          }
        }

        pendingVisuals.push({
          at: nextTime,
          sectionIdx: current.sectionIdx,
          chordIdx: current.chordIdx,
          repeat: current.repeat,
          chord: current.chord,
          nextChord: nextItem.chord,
          barIdx: flatIdx,
        });

        nextTime += stepDur;
        stepInBar++;
        if (stepInBar >= totalSteps) {
          stepInBar = 0;
          flatIdx = (flatIdx + 1) % steps.length;
        }
      }
    }, (audioTime) => {
      while (pendingVisuals.length && pendingVisuals[0].at <= audioTime + 0.015) {
        const visual = pendingVisuals.shift()!;
        setPlayhead({ sectionIdx: visual.sectionIdx, chordIdx: visual.chordIdx, repeat: visual.repeat });
        syncChordRef.current(visual.chord, visual.nextChord, visual.barIdx);
      }
    });

    return stopScheduler;
  }, [isPlayingSong]);

  const updateSection = (id: string, patch: Partial<SongSection>) => {
    setSong((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const handleAddSection = (type: SongSectionType) => {
    const tonic = noteName(song.keyRootPc, preferFlats) + (song.isMinorKey ? 'm' : '');
    const four = noteName(song.keyRootPc + 5, preferFlats) + (song.isMinorKey ? 'm' : '');
    const five = noteName(song.keyRootPc + 7, preferFlats);
    const newSec: SongSection = {
      id: `sec-${Date.now()}`,
      type,
      label: type,
      chords: [tonic, four, five, tonic],
      beatsPerChord: 4,
      repeats: type === 'Chorus' ? 2 : 1,
      energy: type === 'Intro' || type === 'Outro' ? 'low' : type === 'Chorus' || type === 'Guitar Solo' ? 'high' : 'medium',
      strumPatternId: type === 'Intro' ? 'ballad-arp' : 'pop-rock',
      lyrics: '',
    };
    setSong((prev) => ({ ...prev, sections: [...prev.sections, newSec] }));
    setSelectedSectionId(newSec.id);
  };

  const moveSection = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= song.sections.length) return;
    setSong((prev) => {
      const next = [...prev.sections];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return { ...prev, sections: next };
    });
  };

  const duplicateSection = (idx: number) => {
    const source = song.sections[idx];
    if (!source) return;
    const duplicate: SongSection = {
      ...source,
      id: `sec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label: `${source.label} Copy`,
      chords: [...source.chords],
      riffSteps: source.riffSteps ? [...source.riffSteps] : undefined,
    };
    setSong((previous) => {
      const sections = [...previous.sections];
      sections.splice(idx + 1, 0, duplicate);
      return { ...previous, sections };
    });
    setSelectedSectionId(duplicate.id);
  };

  const handleTransposeSong = (semitones: number) => {
    const nextRoot = mod12(song.keyRootPc + semitones);
    const nextFlats = shouldUseFlats(nextRoot, song.isMinorKey);
    setSong((prev) => ({
      ...prev,
      keyRootPc: nextRoot,
      sections: prev.sections.map((sec) => ({
        ...sec,
        chords: sec.chords.map((c) => transposeChordSymbol(c, semitones, nextFlats)),
      })),
    }));
  };

  const handleLoadBlueprint = (bp: SongProject) => {
    setIsPlayingSong(false);
    setSong({
      ...bp,
      sections: bp.sections.map((s) => ({ ...s, chords: [...s.chords] })),
    });
    setSelectedSectionId(bp.sections[0]?.id ?? '');
    onChangeBpm(bp.bpm);
  };

  // Load a song handed over from the Slowdowner transcriber (once per nonce).
  const importedNonceRef = useRef(0);
  useEffect(() => {
    if (importedSong && importedSong.nonce !== importedNonceRef.current) {
      importedNonceRef.current = importedSong.nonce;
      handleLoadBlueprint(importedSong.song);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importedSong]);

  const handleSaveSong = () => {
    const copy: SongProject = {
      ...song,
      id: `song-${Date.now()}`,
      bpm,
      sections: song.sections.map((s) => ({ ...s, chords: [...s.chords] })),
    };
    const next = [copy, ...savedSongs.filter((x) => x.title !== song.title)].slice(0, 12);
    setSavedSongs(next);
    try {
      writeStoredArray('fretlab_saved_songs', next);
    } catch {
      // ignore storage errors
    }
  };

  const appendChordToSelected = (chord: string) => {
    if (!selectedSection || !parseChordSymbol(chord)) return;
    audioEngine.playChordComp(chord, 1.0, 0.5, 'strum');
    updateSection(selectedSection.id, { chords: [...selectedSection.chords, chord] });
  };

  const lastChordInSection = selectedSection?.chords[selectedSection.chords.length - 1];
  const smartSuggestions = useMemo(
    () => getSmartNextChordSuggestions(song.keyRootPc, song.isMinorKey, lastChordInSection),
    [song.keyRootPc, song.isMinorKey, lastChordInSection]
  );

  const visibleSuggestions =
    suggestionFilter === 'All'
      ? smartSuggestions
      : smartSuggestions.filter((s) => s.category === suggestionFilter);

  const selectedSectionScale = useMemo(() => {
    if (!selectedSection) return null;
    return analyzeProgressionForScales(selectedSection.chords)[0] ?? null;
  }, [selectedSection]);

  const buildSongSheetText = () => {
    const keyLabel = `${noteName(song.keyRootPc, preferFlats)} ${song.isMinorKey ? 'Minor' : 'Major'}`;
    const lines: string[] = [
      `TITLE: ${song.title}`,
      `KEY: ${keyLabel} | TEMPO: ${bpm} BPM | CAPO: ${capo}`,
      `==================================================`,
      '',
    ];
    song.sections.forEach((sec) => {
      const topScale = analyzeProgressionForScales(sec.chords)[0];
      const strum = STRUM_PATTERNS.find((p) => p.id === sec.strumPatternId);
      const romans = sec.chords
        .map((c) => getRomanForChord(c, song.keyRootPc, song.isMinorKey))
        .join('  ');
      lines.push(`[${sec.label}] (Repeat x${sec.repeats} · Energy: ${sec.energy.toUpperCase()})`);
      lines.push(`Chords: ${sec.chords.join(' | ')}`);
      lines.push(`Roman:  ${romans}`);
      if (strum) lines.push(`Strum:  ${strum.hits.join(' ')} (${strum.name})`);
      if (topScale) lines.push(`Solo:   ${topScale.rootName} ${topScale.scale.name} (${topScale.score}%)`);
      if (sec.lyrics.trim()) lines.push(`Notes/Lyrics:\n${sec.lyrics.trim()}`);
      lines.push('');
    });
    return lines.join('\n');
  };

  const handleCopySongSheet = () => {
    void navigator.clipboard?.writeText(buildSongSheetText());
    setCopiedSheet(true);
    window.setTimeout(() => setCopiedSheet(false), 1800);
  };

  const handleDownloadSongSheet = () => {
    const blob = new Blob([buildSongSheetText()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${song.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'song'}-chart.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadMidi = () => {
    const blob = buildSongMidiBlob({ ...song, bpm }, stringsMidi.map((midi) => midi + capo));
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${song.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'song'}.mid`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAutoFillSectionRiff = () => {
    if (!selectedSection) return;
    const match = selectedSectionScale;
    const targetScale = match?.scale ?? SCALES[0];
    const targetRoot = match?.rootPc ?? song.keyRootPc;
    const chord = parseChordSymbol(selectedSection.chords[0] ?? 'E');
    const style = selectedSection.type === 'Guitar Solo' ? 'blues-phrase' : 'pentatonic-run';
    const nextSeed = riffSeed + 1;
    setRiffSeed(nextSeed);
    const lick = generateLickInWindow(
      targetRoot,
      targetScale,
      stringsMidi.map((midi) => midi + capo),
      0,
      9,
      style,
      chord,
      nextSeed
    );
    const steps: (SectionRiffStep | null)[] = Array.from({ length: 8 }, (_, idx) => {
      const hit = lick[idx]?.hits[0];
      return hit ? { stringIndex: hit.stringIndex, fret: hit.fret } : null;
    });
    updateSection(selectedSection.id, { riffSteps: steps });
  };

  const handlePreviewSectionRiff = () => {
    if (!selectedSection?.riffSteps) return;
    const ctx = audioEngine.ensureContext();
    const stepSec = (60 / bpm) / 2;
    const startAt = ctx.currentTime + 0.03;
    selectedSection.riffSteps.forEach((step, idx) => {
      if (!step) return;
      const midi = (stringsMidi[step.stringIndex] ?? 40) + step.fret;
      audioEngine.playGuitarNote(midi + capo, 0.55, 0.38, startAt + idx * stepSec);
    });
  };

  const rhymeResults = useMemo(() => findRhymesForWord(rhymeWord), [rhymeWord]);

  const allSongLibraries = useMemo(() => [...savedSongs, ...SONG_BLUEPRINTS], [savedSongs]);

  return (
    <div className="space-y-4">
      {/* Top Song Control Bar */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#111115] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => {
              audioEngine.ensureContext();
              setIsPlayingSong((p) => !p);
            }}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              isPlayingSong
                ? 'bg-rose-500 text-white hover:bg-rose-600'
                : 'bg-emerald-400 text-zinc-950 hover:bg-emerald-300'
            }`}
          >
            {isPlayingSong ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
            {isPlayingSong ? 'Stop Song' : 'Play Full Song'}
          </button>

          <input
            type="text"
            value={song.title}
            onChange={(e) => setSong((p) => ({ ...p, title: e.target.value }))}
            className="w-48 rounded-lg border border-white/[0.08] bg-zinc-950 px-3 py-1.5 font-display text-xs font-semibold text-white focus:border-amber-400/60 focus:outline-none"
            placeholder="Song Title"
          />

          {/* Key & Transpose */}
          <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-2 py-1 text-xs">
            <span className="text-zinc-500 mr-1">Key</span>
            <span className="font-mono font-bold text-amber-400">
              {noteName(song.keyRootPc, preferFlats)}
              {song.isMinorKey ? 'm' : ''}
            </span>
            <button
              onClick={() => handleTransposeSong(-1)}
              title="Transpose entire song down 1 semitone"
              className="ml-1 rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
            >
              -1
            </button>
            <button
              onClick={() => handleTransposeSong(1)}
              title="Transpose entire song up 1 semitone"
              className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
            >
              +1
            </button>
            <button
              onClick={() => setSong((p) => ({ ...p, isMinorKey: !p.isMinorKey }))}
              className="ml-1 rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:text-white cursor-pointer"
            >
              {song.isMinorKey ? 'Min' : 'Maj'}
            </button>
          </div>

          <div className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1">
            <span className="font-mono text-[10px] text-zinc-500">BPM</span>
            <input
              type="range"
              min={50}
              max={190}
              value={bpm}
              onChange={(e) => onChangeBpm(Number(e.target.value))}
              className="w-16 accent-zinc-200"
            />
            <span className="font-mono text-xs font-bold text-amber-400">{bpm}</span>
          </div>

          <SpeedTrainer bpm={bpm} onChangeBpm={onChangeBpm} />
        </div>

        <div className="no-print flex flex-wrap items-center gap-1.5">
          <select
            value=""
            onChange={(e) => {
              const found = allSongLibraries.find((b) => b.id === e.target.value);
              if (found) handleLoadBlueprint(found);
            }}
            className="rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-300 focus:outline-none cursor-pointer"
          >
            <option value="" disabled>
              Load Song Blueprint...
            </option>
            {allSongLibraries.map((bp) => (
              <option key={bp.id} value={bp.id}>
                {bp.title}
              </option>
            ))}
          </select>

          <button
            onClick={handleSaveSong}
            title="Save song locally"
            className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
          >
            <BookmarkPlus className="h-3.5 w-3.5 text-amber-400" /> Save
          </button>

          <button
            onClick={handleCopySongSheet}
            className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
          >
            {copiedSheet ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedSheet ? 'Copied' : 'Copy Chart'}
          </button>

          <button
            onClick={handleDownloadSongSheet}
            className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-sky-400" /> .TXT
          </button>

          <button
            onClick={handleDownloadMidi}
            title="Export multi-track MIDI (.mid) for DAWs"
            className="flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" /> .MID
          </button>

          <button
            disabled={renderingWav}
            onClick={async () => {
              setRenderingWav(true);
              try {
                const blob = await renderSongToWavBlob(
                  { ...song, bpm },
                  stringsMidi.map((midi) => midi + capo)
                );
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${song.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'song'}.wav`;
                a.click();
                URL.revokeObjectURL(url);
              } finally {
                setRenderingWav(false);
              }
            }}
            title="Render full song arrangement offline to .WAV audio"
            className="flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" /> {renderingWav ? 'Rendering...' : '.WAV'}
          </button>

          <button
            onClick={() => window.print()}
            title="Print the formatted songbook lead sheet or save as PDF"
            className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5 text-zinc-300" /> Lead Sheet / PDF
          </button>

          <button type="button" onClick={undoSong} title="Undo (Ctrl/Cmd+Z)" className="rounded-lg border border-white/[0.08] p-1.5 text-zinc-400 hover:text-white">
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={redoSong} title="Redo (Ctrl/Cmd+Shift+Z)" className="rounded-lg border border-white/[0.08] p-1.5 text-zinc-400 hover:text-white">
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <article className="song-print-sheet" aria-label="Printable songbook lead sheet">
        <header className="song-print-header">
          <h1>{song.title}</h1>
          <p>
            {noteName(song.keyRootPc, preferFlats)} {song.isMinorKey ? 'Minor' : 'Major'}
            {' · '}{bpm} BPM{' · '}Capo {capo}
          </p>
        </header>
        {song.sections.map((section) => {
          const strum = STRUM_PATTERNS.find((pattern) => pattern.id === section.strumPatternId);
          return (
            <section className="song-print-section" key={section.id}>
              <h2>{section.label} <small>×{section.repeats}</small></h2>
              <div className="song-print-chords">
                {section.chords.map((chord, index) => (
                  <span key={`${chord}-${index}`}>{chord}</span>
                ))}
              </div>
              {strum && (
                <p><strong>Strum:</strong> {strum.name} · {strum.hits.join(' ')}</p>
              )}
              {section.lyrics.trim() && <pre>{section.lyrics.trim()}</pre>}
            </section>
          );
        })}
      </article>

      {/* Main Workspace: Left Song Structure & Section Editor (7 cols) | Right Smart Harmony Suggester (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left: Song Structure & Active Section Editor */}
        <div className="xl:col-span-7 space-y-4">
          {/* Arrangement Strip */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#111115] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <FileMusic className="h-4 w-4 text-amber-400" />
                Song Arrangement ({song.sections.length} Sections)
              </span>
              <div className="flex flex-wrap gap-1">
                {SECTION_TYPES.map((t) => (
                  <button
                    key={t}
                    onClick={() => handleAddSection(t)}
                    className="rounded-md border border-white/[0.07] bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-amber-400/50 hover:text-white cursor-pointer"
                  >
                    + {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              {song.sections.map((sec, sIdx) => {
                const isSelected = sec.id === selectedSection?.id;
                const isPlayingHere = isPlayingSong && playhead.sectionIdx === sIdx;
                return (
                  <div
                    key={sec.id}
                    onClick={() => setSelectedSectionId(sec.id)}
                    className={`rounded-xl border p-3 cursor-pointer transition ${
                      isPlayingHere
                        ? 'border-emerald-400/70 bg-emerald-500/10'
                        : isSelected
                          ? 'border-amber-400/60 bg-amber-500/[0.07]'
                          : 'border-white/[0.06] bg-zinc-950/70 hover:border-white/[0.15]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] text-zinc-500">#{sIdx + 1}</span>
                        <span className="font-display text-sm font-bold text-white">{sec.label}</span>
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] font-mono ${ENERGY_BADGE[sec.energy]}`}>
                          {sec.energy}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-400">
                          ×{sec.repeats}
                          {isPlayingHere ? ` (loop ${playhead.repeat + 1})` : ''}
                        </span>
                      </div>

                      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => moveSection(sIdx, -1)}
                          className="rounded p-1 text-zinc-500 hover:text-white hover:bg-zinc-800 cursor-pointer"
                          title="Move up"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => moveSection(sIdx, 1)}
                          className="rounded p-1 text-zinc-500 hover:text-white hover:bg-zinc-800 cursor-pointer"
                          title="Move down"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => duplicateSection(sIdx)}
                          className="rounded p-1 text-zinc-500 hover:text-emerald-300 hover:bg-zinc-800 cursor-pointer"
                          title="Duplicate section"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        {song.sections.length > 1 && (
                          <button
                            onClick={() =>
                              setSong((p) => ({
                                ...p,
                                sections: p.sections.filter((x) => x.id !== sec.id),
                              }))
                            }
                            className="rounded p-1 text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 cursor-pointer"
                            title="Delete section"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Section Chord Pills */}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {sec.chords.map((ch, cIdx) => {
                        const isChordLive = isPlayingHere && playhead.chordIdx === cIdx;
                        return (
                          <span
                            key={`${ch}-${cIdx}`}
                            className={`rounded-md border px-2 py-0.5 font-mono text-xs font-semibold ${
                              isChordLive
                                ? 'border-emerald-300 bg-emerald-400 text-zinc-950 font-bold'
                                : 'border-white/[0.07] bg-zinc-900 text-zinc-200'
                            }`}
                          >
                            {ch}
                            <span className="ml-1 text-[10px] opacity-60">
                              {getRomanForChord(ch, song.keyRootPc, song.isMinorKey)}
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Selected Section Deep Editor */}
          {selectedSection && (
            <div className="rounded-2xl border border-white/[0.08] bg-[#111115] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-3">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={selectedSection.label}
                    onChange={(e) => updateSection(selectedSection.id, { label: e.target.value })}
                    className="rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1 font-display text-sm font-bold text-white focus:border-amber-400/60 focus:outline-none"
                  />
                  <select
                    value={selectedSection.energy}
                    onChange={(e) =>
                      updateSection(selectedSection.id, {
                        energy: e.target.value as SongSection['energy'],
                      })
                    }
                    className="rounded-lg border border-white/[0.08] bg-zinc-950 px-2 py-1 text-xs text-zinc-300"
                  >
                    <option value="low">Energy: Low</option>
                    <option value="medium">Energy: Medium</option>
                    <option value="high">Energy: High</option>
                  </select>
                  <label className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-400">
                    ×
                    <input
                      type="number"
                      min={1}
                      max={32}
                      value={selectedSection.repeats}
                      aria-label="Section repeat count"
                      onChange={(e) =>
                        updateSection(selectedSection.id, {
                          repeats: Math.max(1, Math.min(32, Number(e.target.value) || 1)),
                        })
                      }
                      className="w-10 bg-transparent text-zinc-200 outline-none"
                    />
                  </label>
                </div>

                {selectedSectionScale && (
                  <button
                    onClick={() => {
                      const bars: ProgressionBar[] = selectedSection.chords.map((c, idx) => ({
                        id: `sec-bar-${idx}-${Date.now()}`,
                        chord: c,
                        beats: selectedSection.beatsPerChord,
                      }));
                      onSendSectionToJam(bars, selectedSectionScale.rootPc, selectedSectionScale.scale.id);
                    }}
                    className="flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Jam This Section ({selectedSectionScale.rootName} {selectedSectionScale.scale.name})
                  </button>
                )}
              </div>

              {/* Editable Chords in Section */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                  <span>Section Chords (Click to audition, × to remove)</span>
                  <div className="flex items-center gap-2">
                    <select
                      value=""
                      onChange={(e) => {
                        const style = e.target.value as ReharmStyle;
                        if (!style) return;
                        updateSection(selectedSection.id, {
                          chords: reharmonizeProgression(
                            selectedSection.chords,
                            style,
                            song.keyRootPc,
                            song.isMinorKey
                          ),
                        });
                      }}
                      className="rounded-md border border-white/[0.08] bg-zinc-950 px-2 py-0.5 text-[11px] text-amber-300 cursor-pointer"
                    >
                      <option value="" disabled>
                        Reharm Section ▾
                      </option>
                      <option value="jazz">Jazz (7ths/9ths/Sub)</option>
                      <option value="neosoul">Neo-Soul (m9/dim7)</option>
                      <option value="rock">Rock / Grunge (Slash/bVII)</option>
                    </select>
                    {selectedSectionScale && (
                      <button
                        onClick={() =>
                          onApplyScale(selectedSectionScale.rootPc, selectedSectionScale.scale.id)
                        }
                        className="text-sky-400 hover:underline cursor-pointer"
                      >
                        Map {selectedSectionScale.rootName} {selectedSectionScale.scale.name} on Neck
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {selectedSection.chords.map((ch, idx) => (
                    <div
                      key={`${ch}-${idx}`}
                      className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-2.5 py-1"
                    >
                      <button
                        onClick={() => audioEngine.playChordComp(ch, 1.1, 0.5, 'strum')}
                        className="font-mono text-xs font-bold text-zinc-100 hover:text-amber-300 cursor-pointer"
                      >
                        {ch}
                      </button>
                      {selectedSection.chords.length > 1 && (
                        <button
                          onClick={() =>
                            updateSection(selectedSection.id, {
                              chords: selectedSection.chords.filter((_, i) => i !== idx),
                            })
                          }
                          className="text-zinc-600 hover:text-rose-400 text-xs ml-0.5 cursor-pointer"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={customChordInput}
                      onChange={(e) => setCustomChordInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && customChordInput.trim()) {
                          appendChordToSelected(customChordInput.trim());
                          setCustomChordInput('');
                        }
                      }}
                      placeholder="+ Chord"
                      className="w-20 rounded-lg border border-dashed border-white/[0.15] bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-200 focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Strumming Pattern Picker */}
              <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-zinc-400">
                    Guitar Strumming / Picking Pattern
                  </span>
                  <select
                    value={selectedSection.strumPatternId}
                    onChange={(e) =>
                      updateSection(selectedSection.id, { strumPatternId: e.target.value })
                    }
                    className="rounded-md border border-white/[0.08] bg-zinc-900 px-2 py-1 text-xs text-zinc-200"
                  >
                    {STRUM_PATTERNS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.feel})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-8 gap-1.5 font-mono text-center">
                  {(
                    STRUM_PATTERNS.find((p) => p.id === selectedSection.strumPatternId) ??
                    STRUM_PATTERNS[0]
                  ).hits.map((hit, idx) => (
                    <div
                      key={idx}
                      className={`rounded py-1 text-xs font-bold border ${
                        hit === '-'
                          ? 'border-white/[0.04] bg-zinc-900/40 text-zinc-600'
                          : hit === 'D' || hit === 'B' || hit === 'P'
                            ? 'border-amber-400/40 bg-amber-500/10 text-amber-300'
                            : 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300'
                      }`}
                    >
                      {hit}
                    </div>
                  ))}
                </div>
              </div>

              {/* Per-Section Guitar Riff / TAB Sequencer */}
              <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-zinc-400">
                    Section Riff / Melody Sequencer (Plays with Song &amp; Exports to .MID)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={handleAutoFillSectionRiff}
                      className="rounded-md border border-white/[0.08] bg-zinc-900 px-2 py-1 text-[11px] text-amber-300 hover:bg-zinc-800 cursor-pointer"
                    >
                      Auto-Fill Riff
                    </button>
                    {selectedSection.riffSteps && selectedSection.riffSteps.some(Boolean) && (
                      <>
                        <button
                          onClick={handlePreviewSectionRiff}
                          className="rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-white cursor-pointer"
                        >
                          Hear Riff
                        </button>
                        <button
                          onClick={() => updateSection(selectedSection.id, { riffSteps: undefined })}
                          className="rounded-md border border-white/[0.08] px-2 py-1 text-[11px] text-zinc-500 hover:text-white cursor-pointer"
                        >
                          Clear
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {selectedSection.riffSteps && selectedSection.riffSteps.some(Boolean) ? (
                  <div className="grid grid-cols-8 gap-1 font-mono text-center">
                    {selectedSection.riffSteps.map((step, idx) => (
                      <button
                        key={idx}
                        onClick={() => {
                          const cur = selectedSection.riffSteps ?? [];
                          const next = [...cur];
                          if (!step) {
                            next[idx] = { stringIndex: Math.max(0, stringsMidi.length - 2), fret: 5 };
                          } else {
                            next[idx] = { ...step, fret: (step.fret + 2) % 15 };
                          }
                          updateSection(selectedSection.id, { riffSteps: next });
                          const s = next[idx];
                          if (s) audioEngine.playGuitarNote((stringsMidi[s.stringIndex] ?? 40) + capo + s.fret, 0.5, 0.36);
                        }}
                        className="rounded border border-white/[0.08] bg-zinc-900 py-1.5 text-[10px] hover:border-amber-400/50 cursor-pointer"
                        title="Click to cycle fret"
                      >
                        {step ? (
                          <>
                            <div className="text-zinc-500">
                              {midiToNoteName((stringsMidi[step.stringIndex] ?? 40) + capo).replace(/\d/, '')}
                            </div>
                            <div className="font-bold text-amber-300">f{step.fret}</div>
                          </>
                        ) : (
                          <div className="text-zinc-700 py-1">—</div>
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="text-[11px] text-zinc-600">
                    Click &ldquo;Auto-Fill Riff&rdquo; to attach an 8-step guitar melody to this section.
                  </div>
                )}
              </div>

              {/* Lyrics, Syllables & Rhyme Helper */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-semibold text-zinc-400">
                    Lyrics &amp; Inline Chords (use <code className="text-zinc-300">[Am]</code> for inline chords)
                  </label>
                  <button
                    onClick={() => setShowRhymeBox((v) => !v)}
                    className="text-[11px] text-amber-400 hover:underline cursor-pointer"
                  >
                    {showRhymeBox ? 'Hide Rhyme Helper' : 'Rhyme Finder'}
                  </button>
                </div>

                <textarea
                  rows={3}
                  value={selectedSection.lyrics}
                  onChange={(e) => updateSection(selectedSection.id, { lyrics: e.target.value })}
                  placeholder="e.g. [E]Sheets of empty canvas, [A]untouched sheets of clay..."
                  className="w-full rounded-xl border border-white/[0.08] bg-zinc-950 p-3 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-amber-400/60 focus:outline-none"
                />

                {/* Live Line Syllable Meter */}
                {selectedSection.lyrics.trim() && (
                  <div className="space-y-1 rounded-lg border border-white/[0.05] bg-zinc-950/60 px-3 py-2 text-[11px]">
                    {selectedSection.lyrics
                      .split('\n')
                      .filter((l) => l.trim())
                      .map((line, i) => (
                        <div key={i} className="flex items-center justify-between gap-2">
                          <span className="text-zinc-300 truncate">
                            {line.split(/(\[[^\]]+\])/g).map((part, pIdx) =>
                              part.startsWith('[') && part.endsWith(']') ? (
                                <span
                                  key={pIdx}
                                  className="mx-0.5 rounded bg-amber-500/20 px-1 font-mono text-[10px] font-bold text-amber-300"
                                >
                                  {part.slice(1, -1)}
                                </span>
                              ) : (
                                <span key={pIdx}>{part}</span>
                              )
                            )}
                          </span>
                          <span className="font-mono text-[10px] text-zinc-500 shrink-0">
                            {countSyllablesInLine(line)} syl
                          </span>
                        </div>
                      ))}
                  </div>
                )}

                {showRhymeBox && (
                  <div className="rounded-xl border border-white/[0.07] bg-zinc-950 p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={rhymeWord}
                        onChange={(e) => setRhymeWord(e.target.value)}
                        placeholder="Type a lyric word to find rhymes (e.g. night, fire, rain)"
                        className="flex-1 rounded-lg border border-white/[0.08] bg-zinc-900 px-2.5 py-1 text-xs text-white focus:border-amber-400/60 focus:outline-none"
                      />
                    </div>
                    {rhymeWord.trim() && (
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {rhymeResults.perfect.map((w) => (
                          <span key={w} className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                            {w}
                          </span>
                        ))}
                        {rhymeResults.slant.map((w) => (
                          <span key={w} className="rounded bg-zinc-800 px-2 py-0.5 text-zinc-300">
                            {w}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Smart Songwriter Harmony Suggester (5 cols) */}
        <div className="xl:col-span-5 rounded-2xl border border-white/[0.08] bg-[#111115] p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-3">
            <div>
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-amber-400" />
                Smart Next-Chord Suggester
              </h3>
              <p className="text-[11px] text-zinc-500">
                Click chord name to hear, or <strong>+</strong> to add to &ldquo;{selectedSection?.label}&rdquo;
              </p>
            </div>
          </div>

          {/* Category Filter */}
          <div className="flex flex-wrap gap-1">
            {(['All', 'Diatonic', 'Borrowed / Spice', 'Secondary Dom', 'Bass Voice-Lead'] as const).map(
              (cat) => (
                <button
                  key={cat}
                  onClick={() => setSuggestionFilter(cat)}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition cursor-pointer ${
                    suggestionFilter === cat
                      ? 'bg-zinc-100 text-zinc-950 font-semibold'
                      : 'bg-zinc-950 text-zinc-400 border border-white/[0.06] hover:text-zinc-200'
                  }`}
                >
                  {cat}
                </button>
              )
            )}
          </div>

          <div className="space-y-1.5 max-h-[540px] overflow-y-auto pr-1">
            {visibleSuggestions.map((s, idx) => (
              <div
                key={`${s.chord}-${s.roman}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-zinc-950/70 px-3 py-2 hover:border-white/[0.15] transition"
              >
                <button
                  onClick={() => audioEngine.playChordComp(s.chord, 1.1, 0.5, 'strum')}
                  className="flex-1 text-left cursor-pointer group"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-display text-sm font-bold text-white group-hover:text-amber-300">
                      {s.chord}
                    </span>
                    <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-amber-400">
                      {s.roman}
                    </span>
                    <span className="text-[10px] text-zinc-500">{s.category}</span>
                    <Volume2 className="h-3 w-3 text-emerald-400 opacity-0 group-hover:opacity-100 transition" />
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">{s.why}</div>
                </button>

                <button
                  onClick={() => appendChordToSelected(s.chord)}
                  title={`Add ${s.chord} to ${selectedSection?.label}`}
                  className="flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 cursor-pointer shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

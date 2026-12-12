import React from 'react';
import { BookOpen, Compass, Drum, Guitar, Keyboard, Layers, Radio } from 'lucide-react';

export const GuidePanel: React.FC = () => {
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#111115] p-5 space-y-5">
      <div className="border-b border-white/[0.07] pb-3">
        <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-amber-400" />
          FretLab Complete Field Manual
        </h2>
        <p className="text-xs text-zinc-400 mt-0.5">
          Everything you need to master CAGED switching, chord-tone soloing, backing jams, and alternate tunings.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
        <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 space-y-2">
          <div className="font-display text-sm font-bold text-amber-400 flex items-center gap-1.5">
            <Layers className="h-4 w-4" /> 1. Chord-Aware CAGED Auto-Switch
          </div>
          <p className="text-zinc-400 leading-relaxed">
            Use the <strong>Auto-Switch</strong> menu on the fretboard to make CAGED shapes react dynamically to your chords:
          </p>
          <ul className="space-y-1 text-zinc-300 list-disc pl-4">
            <li><strong>Chord Voice-Lead (Nearest):</strong> Jumps to the CAGED shape of the playing chord closest to your hand.</li>
            <li><strong>Chord Bridge (Curr → Next):</strong> Shows both current chord shape and upcoming chord shape + overlap frets.</li>
            <li><strong>Chord Follow (Lock Shape):</strong> Tracks every chord using only E-shape, A-shape, etc.</li>
            <li><strong>Chord Climb Neck:</strong> Advances one CAGED shape higher on each chord change.</li>
          </ul>
        </div>

        <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 space-y-2">
          <div className="font-display text-sm font-bold text-emerald-400 flex items-center gap-1.5">
            <Guitar className="h-4 w-4" /> 2. 12 Lick Generators & Recorder
          </div>
          <p className="text-zinc-400 leading-relaxed">
            Open <strong>Licks &amp; TAB</strong> on the fretboard to generate playable TAB inside your active box or bridge:
          </p>
          <ul className="space-y-1 text-zinc-300 list-disc pl-4">
            <li>Includes Pentatonic Runs, CAGED Slides, Sweep Arpeggios, Blues Bends, Pedal Shred, 3NPS Legato, String-Skipping, Hendrix Double-Stops, Bebop Enclosures, Chicken-Pickin, Two-Hand Tapping &amp; Wes Octaves.</li>
            <li>Open <strong>Licks &amp; TAB</strong> with <strong>Pick &amp; Fingers</strong> (<code>↓/↑/H/P/T</code> &amp; <code>0–4</code>), adjust speed (<strong>0.5x–1.25x</strong>), loop seamlessly, or copy ASCII TAB.</li>
            <li>Open <strong>Neck Tools ▾ → Record Riff</strong> to capture notes you click on the neck into your own riff.</li>
          </ul>
        </div>

        <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 space-y-2">
          <div className="font-display text-sm font-bold text-sky-400 flex items-center gap-1.5">
            <Drum className="h-4 w-4" /> 3. Song Maker, TAB Studio &amp; Exports
          </div>
          <p className="text-zinc-400 leading-relaxed">
            Arrange full songs in <strong>Song Maker</strong> with <strong>Reharm</strong>, selectable band voices, <strong>.MID</strong> / offline <strong>.WAV</strong> renders, and <strong>Print / PDF</strong> sheets—or share presets instantly via offline <strong>Share / QR</strong>.
          </p>
        </div>

        <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 space-y-2">
          <div className="font-display text-sm font-bold text-violet-400 flex items-center gap-1.5">
            <Compass className="h-4 w-4" /> 4. Live Sound AI, Looper &amp; Sight Reading
          </div>
          <p className="text-zinc-400 leading-relaxed">
            Use <strong>Live Sound AI</strong> to detect live notes, chords, progressions, riffs (<strong>Sound → TAB</strong>), <strong>Clap → BPM</strong>, and <strong>Harmony Echo</strong>; use <strong>Looper &amp; Practice</strong> for Live Amp Sim + Audio Looper; and open <strong>Theory &amp; Modes</strong> for <strong>Treble-Clef Sight Reading</strong>.
          </p>
        </div>

        <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 space-y-2">
          <div className="font-display text-sm font-bold text-rose-400 flex items-center gap-1.5">
            <Radio className="h-4 w-4" /> 5. Multi-Instrument &amp; 24 Frets
          </div>
          <p className="text-zinc-400 leading-relaxed">
            Switch between 6/7/8-string Guitar, Baritone, 4/5-string Bass, Ukulele, and Mandolin in the header or <strong>Tuner &amp; Rig</strong>, and toggle 15/22/24 frets inside <strong>Neck Tools ▾</strong>.
          </p>
        </div>

        <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 space-y-2">
          <div className="font-display text-sm font-bold text-zinc-200 flex items-center gap-1.5">
            <Keyboard className="h-4 w-4" /> 6. Keyboard Shortcuts
          </div>
          <ul className="space-y-1 text-zinc-300 font-mono">
            <li>Space — Play / Stop backing track</li>
            <li>M — Metronome · T — Tap tempo</li>
            <li>[ / ] — BPM −5 / +5</li>
            <li>1–9, 0 — Jump to studio rooms</li>
            <li>← / → — Jump Prev / Next chord bar</li>
            <li>Ctrl/Cmd+K — Command palette · ? — This shortcut list</li>
          </ul>
        </div>
      </div>
    </div>
  );
};

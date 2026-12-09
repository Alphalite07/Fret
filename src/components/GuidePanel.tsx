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
            <li>Adjust playback speed (<strong>0.5x–1.25x</strong>), loop seamlessly, or copy ASCII TAB.</li>
            <li>Open <strong>Neck Tools ▾ → Record Riff</strong> to capture notes you click on the neck into your own riff.</li>
          </ul>
        </div>

        <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 space-y-2">
          <div className="font-display text-sm font-bold text-sky-400 flex items-center gap-1.5">
            <Drum className="h-4 w-4" /> 3. Backing Studio & Speed Ramp
          </div>
          <p className="text-zinc-400 leading-relaxed">
            Build any progression (or load presets like Pearl Jam &ldquo;Black&rdquo; or 12-Bar Blues):
          </p>
          <ul className="space-y-1 text-zinc-300 list-disc pl-4">
            <li>Watch <strong>emerald Target Chord Tones</strong> move on the neck on every bar.</li>
            <li>Use <strong>Auto-Detected Soloing Scales</strong> to find keys/modes for custom chords.</li>
            <li>Enable <strong>Count-In</strong>, <strong>Ramp (+2 BPM/loop)</strong>, <strong>4/4 · 3/4 · 6/8</strong>, and customize drum steps live.</li>
          </ul>
        </div>

        <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 space-y-2">
          <div className="font-display text-sm font-bold text-violet-400 flex items-center gap-1.5">
            <Compass className="h-4 w-4" /> 4. Modes, Drone & Piano Sync
          </div>
          <p className="text-zinc-400 leading-relaxed">
            In <strong>Theory &amp; Ear</strong>, switch on the <strong>Drone</strong> and click through the Modes Brightness Spectrum (Lydian → Locrian), or use <strong>Find Scale &amp; Key</strong> to reverse-identify scales, chords, and notes on the neck.
          </p>
        </div>

        <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 space-y-2">
          <div className="font-display text-sm font-bold text-rose-400 flex items-center gap-1.5">
            <Radio className="h-4 w-4" /> 5. Chromatic Tuner & All Tunings
          </div>
          <p className="text-zinc-400 leading-relaxed">
            Switch between 14+ tunings (Standard, Drop D/C/B, Eb, DADGAD, Open G/D/E/C, All Fourths, 7-String) or customize each string individually. Tuning updates the fretboard, CAGED windows, and chord diagrams instantly.
          </p>
        </div>

        <div className="rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 space-y-2">
          <div className="font-display text-sm font-bold text-zinc-200 flex items-center gap-1.5">
            <Keyboard className="h-4 w-4" /> 6. Keyboard Shortcuts
          </div>
          <ul className="space-y-1 text-zinc-300 font-mono">
            <li>Space — Play / Stop backing track</li>
            <li>[ / ] — Previous / Next CAGED shape</li>
            <li>← / → — Jump Prev / Next chord bar</li>
          </ul>
        </div>
      </div>
    </div>
  );
};

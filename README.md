# FretLab — Minimalist Guitar Theory, CAGED, Backing Studio & Tuner

An all-in-one browser-based guitar workstation built with React, TypeScript, Tailwind CSS, and the Web Audio API.

## Features

- **Interactive Fretboard & CAGED System**
  - Switch seamlessly across **C, A, G, E, D** shapes (both Tonic Minor and Relative Major CAGED views), **Bridge / Shape-Switch** mode showing shared connector frets, **3-Notes-Per-String (3NPS)**, and **Custom Fret Range**.
  - **Chord Skeleton** overlay, **Arpeggio / Triad String-Set Focus** (`1-2-3`, `2-3-4`, `3-4-5`), **Capo (0–11)**, lefty/inverted string flip, and clickable pitch preview with selectable amp tones (`Clean`, `Warm Jazz`, `Crunch`, `Lead OD`).
  - **Phrasing & Lick TAB Generator** inside your active CAGED box or bridge zone with animated fretboard playback.

- **Progression Studio & Backing Track Engine**
  - Hooktheory-style bar timeline with **Roman Numeral** analysis (`I`, `IV`, `bVI`, `bVII`, etc.) and live chord-tone target highlighting on the fretboard as each bar plays.
  - Built-in **Web Audio Drum Sequencer**, **Chord Comping**, **Bassline Generator**, **4-Beat Count-In**, **BPM Speed Trainer**, **Tap Tempo**, **Time Signatures** (`4/4`, `3/4`, `6/8`), and **Metronome Click**.
  - **Auto-Detected Soloing Scales** analyzer that ranks fitting keys and modes for any chord progression.

- **Theory Lab & Circle of Fifths**
  - Interactive **Circle of Fifths** for instant key transposition and `I–IV–V` / relative minor lookup.
  - **Diatonic Chords & Playable Guitar Voicings** dynamically computed for your active tuning.
  - **Modes Brightness Spectrum** (`Lydian` → `Locrian`) with a sustained **Modal Root+5th Drone**.
  - **Interval Ear Trainer** & **Fretboard Note Quiz**.

- **Precision Chromatic Tuner & All Tunings**
  - Real-time microphone autocorrelation pitch detector with cents meter & adjustable `A4` calibration (`432 / 440 / 444 Hz`).
  - 14+ tunings (Standard, Drop D/C/B, Eb/D Standard, Open G/D/E/C, DADGAD, All Fourths, 7-String) plus per-string custom pegs and pure reference tones.

## Run Locally

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
npm run lint
```

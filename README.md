<div align="center">

# 🎸 FretLab Ultimate

**An all-in-one minimalist guitar workstation, CAGED soloist, Live Sound AI, Song Maker & Web Audio backing studio.**

[![React 19](https://img.shields.io/badge/React-19-09090b?style=flat-square&logo=react&logoColor=61dafb)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-09090b?style=flat-square&logo=typescript&logoColor=3178c6)](https://www.typescriptlang.org/)
[![Web Audio DSP](https://img.shields.io/badge/Audio-Web%20Audio%20%2B%20FFT%20DSP-09090b?style=flat-square&logo=webaudio&logoColor=fbbf24)](#2-live-sound-ai--dsp-pipeline)
[![Standalone HTML](https://img.shields.io/badge/Build-Offline%20HTML-09090b?style=flat-square&colorA=09090b&colorB=f59e0b)](#building--running-all-targets)
[![Windows Portable EXE](https://img.shields.io/badge/Desktop-Windows%20.exe-09090b?style=flat-square&logo=electron&logoColor=34d399)](#building--running-all-targets)
[![Version](https://img.shields.io/badge/Version-v1.2.0-09090b?style=flat-square&logo=github&logoColor=fbbf24)](https://github.com/Alphalite07/Fret/releases/tag/v1.2.0)
[![Android Capacitor](https://img.shields.io/badge/Mobile-Android%20APK-09090b?style=flat-square&logo=android&logoColor=3ddc84)](#building--running-all-targets)

<br />

[![Live Web App](https://img.shields.io/badge/Live_Web_App-alphalite07.github.io%2FFret-09090b?style=for-the-badge&logo=githubpages&logoColor=fbbf24)](https://alphalite07.github.io/Fret/)
[![Download Latest Release](https://img.shields.io/badge/Download_Latest_Release-Offline_HTML_%2F_Windows_.exe_%2F_Android_.apk-09090b?style=for-the-badge&logo=github&logoColor=f59e0b)](https://github.com/Alphalite07/Fret/releases/latest)

[![Build Targets](https://github.com/Alphalite07/Fret/actions/workflows/build-targets.yml/badge.svg)](https://github.com/Alphalite07/Fret/actions/workflows/build-targets.yml)
[![Deploy GitHub Pages](https://github.com/Alphalite07/Fret/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/Alphalite07/Fret/actions/workflows/deploy-pages.yml)

[Visual Gallery](#visual-studio-tour) · [Studio Architecture](#studio-architecture--signal-flow) · [CAGED Map](#caged-system--neck-legend) · [All 10 Rooms](#10-studio-rooms-at-a-glance) · [User Guide](docs/USER_GUIDE.md) · [Build Targets](#building--running-all-targets)

<br />

<img src="docs/screenshots/fretboard-jam.png" alt="FretLab Ultimate — Interactive CAGED Fretboard, Lick Generator & Backing Studio" width="100%" />

</div>

---

## Visual Studio Tour

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/live-sound-ai.png" alt="Live Sound AI Room" width="100%" />
      <p align="center"><strong>Live Sound AI</strong><br /><sub>Dual McLeod NSDF pitch + 8192-pt FFT chord detector, live neck highlights, Sound-to-TAB &amp; Clap-to-BPM</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/song-maker.png" alt="Song Maker Room" width="100%" />
      <p align="center"><strong>Complete Song Maker</strong><br /><sub>Multi-section arrangement, smart harmonic suggester, P-I-M-A strumming, lyrics &amp; MIDI/WAV export</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/sight-reading.png" alt="Treble-Clef Sight Reading Trainer" width="100%" />
      <p align="center"><strong>Treble-Clef Sight Reading (8vb)</strong><br /><sub>Interactive 5-line notation with ledger lines mapped live to your 12-fret guitar neck</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/fretboard-jam.png" alt="Chord-Aware CAGED Soloist & Licks" width="100%" />
      <p align="center"><strong>Chord-Aware CAGED Soloist</strong><br /><sub>Real-time voice-led boxes, borrowed chord-tone alerts, 12 lick styles, Pick &amp; Fingers TAB</sub></p>
    </td>
  </tr>
</table>

---

## Studio Architecture & Signal Flow

### 1. Cross-Room Ecosystem
Every tool in FretLab shares a unified tuning, key, scale, chord timeline, and BPM clock—so ideas flow seamlessly from **hearing a sound** to **improvising**, **arranging**, and **exporting**.

```mermaid
flowchart LR
    MIC["Live Sound AI<br/>(Chords / Riffs / Clap BPM)"] -->|Chords & Scale| JAM["Fretboard & Jam<br/>(CAGED + Licks + Backing)"]
    MIC -->|Captured Riff| TAB["TAB Studio<br/>(16/32-Step Editor)"]
    MIC -->|Chord Query| FIND["Scale & Key Finder<br/>(Reverse Neck + Transcriber)"]
    MIC -->|Sync Tempo| CLK(["Global Studio BPM & Rig"])
    FIND -->|Best Solo Scale| JAM
    JAM <-->|Send Section / Sync Live Bar| SONG["Song Maker<br/>(Arranger, Lyrics, .MID/.WAV)"]
    THEORY["Theory & Modes<br/>(Drop-2, Circle of 5ths, Sight Reading)"] <-->|Jump CAGED Box| JAM
    LOOP["Looper & Practice<br/>(Live Amp Sim, Overdubs, Ghost Click)"] <--> CLK
    TUNER["Tuner & Rig<br/>(20+ Tunings, Bass/Uke/7-8 Str)"] --> CLK
```

### 2. Live Sound AI & DSP Pipeline
Runs 100% locally in Web Audio with **zero cloud dependency** or external audio servers (`Raw Instrument DSP` bypasses browser AGC & noise gates to preserve natural acoustic guitar sustain).

```mermaid
flowchart TD
    IN["Mic / Audio Interface Input"] --> GATE["RMS Noise Gate + Level Meter"]
    GATE --> NSDF["McLeod NSDF Pitch Detector<br/>(Sub-Sample Parabolic Interpolation)"]
    GATE --> FFT["8192-pt FFT Chromagram<br/>(Weighted Bass + Harmonic Bins)"]
    GATE --> FLUX["Percussive Energy Flux<br/>(Transient Onset Peaks)"]

    NSDF --> NOTE["Single Note + Octaves + ±¢ Cents"]
    NSDF --> QT["Quantized Guitar TAB Mapper"]
    NSDF --> ECHO["Scale-Locked Harmony Echo<br/>(+Octave / 3rd / 5th / Triad)"]
    FFT --> CHORD["14 Chord Qualities + Slash Bass<br/>(Sustained Chord Progression Capturer)"]
    FLUX --> BPM["Median Clap / Tap BPM Engine"]
```

---

## 10 Studio Rooms at a Glance

| Room | Focus | Key Capabilities & Outputs |
| :--- | :--- | :--- |
| **1. Fretboard & Jam** | Soloing & Grooves | Interactive 24-fret neck, 6 CAGED auto-switch modes, 12 lick generators (`Pick & Fingers`), Hooktheory chord timeline, Improvis.io scale analyzer, `Trade 4s`, **Speed Trainer** (auto-ramp BPM per loop), 7 drum grooves, selectable band voices, offline `.WAV` export |
| **2. Live Sound AI** | Real-Time Listening | Live dual Note/Chord detector, 16-fret live highlight map, Auto Progression Capturer, `Sound / Hum → TAB`, `Clap / Tap → BPM`, Call & Harmony Echo, Target Pitch Match trainer |
| **3. Song Maker** | Full Composition | `Intro / Verse / Pre-Chorus / Chorus / Bridge / Solo / Outro` blocks, Smart Next-Chord Suggester, Reharm (`Jazz / Neo-Soul / Rock`), interactive Strum & Pick patterns, per-section 8-step Riff Sequencer, Lyrics & Rhyme Finder, **Speed Trainer**, `.TXT`, `.MID`, `.WAV`, printable **Songbook Lead Sheet / PDF** (title, key, tempo, capo, chord grid, strum pattern, lyrics) |
| **4. TAB Studio** | Riff Authoring | 16/32-step multitrack guitar TAB across `4–8` strings, Fret brush (`0–22`), techniques (`h p / b ~ x`), scale riff generator, live loop playback, ASCII export |
| **5. Scale & Key Finder** | Discovery & Audio Study | Reverse fret-click chord & scale ID, Hum-to-Key mic recorder, **Audio Track Transcriber** (`0.5x–1.25x` pitch-preserved slowdown, waveform seek, `A–B` loop, FFT chords), Note Memory Drill, Arpeggio Machine |
| **6. Looper & Practice** | Tone, Loops & Timing | **Live Guitar Amp Sim** (`3-Band EQ` + `Clean Twin / Vintage 4x12 / Acoustic` Cab + OD/Chorus/Delay/Reverb), `1/2/4`-bar quantized Audio Looper, Ghost Metronome (`3+1` / `2+2`), Chord-Change Sight Trainer, 12-Key Mastery tracker |
| **7. Theory & Modes** | Harmony & Reading | Open / Barre / **Drop-2** / **Shell (`1-3-7`)** / Triad chord fingerings, interactive Circle of Fifths, Modes Brightness Spectrum + Modal Drone, CAGED Atlas, 2-Octave Piano Sync, **Treble-Clef Sight Reading (`8vb`)**, Ear & Neck Quizzes |
| **8. Tuner & Rig** | Intonation & Setup | Real-time autocorrelation tuner (`±5¢` zone), `A4` calibration (`432 / 440 / 444 Hz`), `20+` presets (`6/7/8-string Guitar`, `Baritone`, `4/5-string Bass`, `Ukulele`, `Mandolin`) & per-string peg customization |
| **9. Global Studio Bar** | Session & Sharing | Karplus-Strong amp presets (`Acoustic Steel / Clean Electric / Warm Jazz / Crunch Lead`), Root+5th Modal Drone, **Capo (`0–12`)**, **Left-handed mirror**, **String-order flip**, WebMIDI live note monitor + **MIDI Learn** (map CC/note → transport actions), fullscreen **Stage Mode** (giant current/next chord + tempo), **Portable `.fretlab.json` projects** (workspace + saved jams/songs/mastered keys), **Offline SVG QR Code** preset sharing (`#jam=...`), **Print / Save PDF**, Shortcuts cheat sheet (`?`) |
| **10. Solo Cinema & Slowdowner** | Video → TAB & Learn by Ear | **Solo Cinema** local video/audio **decoder** (notes, bends, vibrato, slides, hammer-ons, fingerings, chords, coaching) with **YouTube Study Mode + live tab-audio capture**, 3 built-in **masterclass etudes**, zoomed **Focus-Box fretboard with bend physics**, 60fps **Scrolling TAB Ribbon**, **Editorial Coaching Cards**, `.fretstudy.json` packs — plus the local **WSOLA slowdowner**, waveform A–B loop, auto chord/key/BPM transcription, Jam-Along sync and send to TAB Studio / Jam / Song Maker |
| **11. Field Manual** | Built-in Docs | In-app quick reference card deck inside the workspace |

---

## CAGED System & Neck Legend

Every scale and chord tiles infinitely up the fretboard through **five interlocking shapes** (`C → A → G → E → D → repeat +12 frets`):

```text
Fret:   0    1    2    3    4    5    6    7    8    9   10   11   12   13   14
        ├────┼────┼────┼────┼────┼────┼────┼────┼────┼────┼────┼────┼────┼────┤
E Key:  [=== E-Shape ===]
             [=== D-Shape ===]
                       [=== C-Shape ===]
                                 [=== A-Shape ===]
                                           [=== G-Shape ===]
                                                     [=== E-Shape (+12fr) ===]
```

| Marker Color | Musical Role | When It Appears |
| :---: | :--- | :--- |
| 🟡 **Amber** | **Scale / Chord Root (`1`)** | Always anchors your tonal center & live pitch match |
| 🟢 **Emerald** | **Active Chord Tones (`3, 5, 7`)** | Dynamically shifts on every chord change during backing playback |
| 🔵 **Cyan** | **Borrowed Tone Alert** | Lights up chord tones *outside* the main scale (e.g., `G#` over `E` in an `Em` rock progression) |
| 🟣 **Violet** | **Modal Color Tone** | Highlights signature scale notes (`#4` Lydian, `nat6` Dorian, `b7` Mixolydian, `b2` Phrygian) |
| ⚫ **Dim Zinc** | **Diatonic Scale Tones** | Connecting passing notes inside your active CAGED, Bridge, or 3NPS box |

---

## Core Feature Breakdown

### Interactive Fretboard, Auto-CAGED & 12 Lick Generators
- **5 Neck Modes:** `Full Neck`, `CAGED`, `Bridge` *(adjacent boxes + overlap transition zone)*, `3NPS`, and custom `Range` (`15 / 22 / 24` frets, optional string flip & string-set triad isolation `1-2-3`, `2-3-4`, `3-4-5`).
- **6 Chord-Aware Auto-Switch Modes:** `Chord Voice-Lead (Nearest)`, `Chord Bridge (Curr → Next)`, `Chord Follow (Lock Shape)`, `Chord Climb Neck`, `Cycle Scale C-A-G-E-D / Bar`, and manual lock.
- **Licks & TAB Engine:** Generates playable TAB inside your active window with **`Pick & Fingers`** (`↓` / `↑` / `H` / `P` / `T` + fret fingers `0–4`), speed control (`0.5x–1.25x`), loop playback, and instant ASCII TAB copy. Toggle **Focus Box / Full Neck** for the zoomed study neck with bend physics, and **TAB Ribbon** for the 60fps scrolling playhead TAB driven by generated-lick playback.

<details>
<summary><strong>View all 12 Lick Generator Styles</strong></summary>

| # | Style | Musical Focus | Feel / Badge |
| :---: | :--- | :--- | :--- |
| 1 | **Pentatonic Box Run** | Fluid ascending & descending box phrasing | `Rock / Blues` |
| 2 | **CAGED Position Slide** | Diagonal middle-string slide across overlap frets | `Bridge` |
| 3 | **Sweep Arpeggio** | Tight `1-3-5-7` chord outline across adjacent strings | `1-3-5-7` |
| 4 | **Blues Bend & Resolve** | Expressive `b3 / b5` tension bend resolving to root | `Expressive` |
| 5 | **Pedal-Tone Shred** | High pedal note alternating with descending scale tones | `Neoclassical` |
| 6 | **Legato 3NPS Sequence** | Three-notes-per-string hammer-on & pull-off flow | `Hammer / Pull` |
| 7 | **String-Skipping Arpeggio** | Wide-interval leaps skipping middle strings | `Modern / Fusion` |
| 8 | **Hendrix Double-Stops** | Harmonized `3rds` & `4ths` played two strings together | `R&B / Soul` |
| 9 | **Bebop Enclosure** | Chromatic half-step surround resolving to chord tones | `Jazz` |
| 10 | **Hybrid Chicken-Pickin** | Snappy `6th` intervals & `b3 → 3` country twang | `Country` |
| 11 | **Two-Hand Tapping** | Right-hand `5th` / octave tap pulling off to triad | `80s / Prog` |
| 12 | **Wes Jazz Octaves** | Melodic octave dyads voiced across string pairs | `Octaves` |

</details>

### Backing Band, Song Maker & Offline Exports
- **Selectable Band Voices:** Swap comping instruments (`Clean Guitar`, `Acoustic Steel`, `Rhodes EP`, `Rock Power 5ths`) and bass (`Fingered`, `Picked`, `Synth Sub`) across `4/4`, `3/4`, `5/4`, `6/8`, `7/8`, and `12/8` grooves with Swing %, Count-In, and Auto Speed Ramp.
- **Song Maker Studio:** Chain `Intro → Verse → Pre-Chorus → Chorus → Bridge → Solo → Outro`, get **Diatonic / Borrowed / Secondary Dominant / Slash Bass** next-chord suggestions, write lyrics with live syllable counters & offline **Rhyme Finder**, and export `.TXT`, multi-track **`.MID`**, offline **`OfflineAudioContext` `.WAV`**, or **Print-Ready PDF Sheets**.
- **Offline QR Sharing:** Generates Reed-Solomon SVG QR codes right in the browser (`src/engine/qrCode.ts`) encoding your exact key, scale, tuning, BPM, and chords via `#jam=...`.
- **Speed Trainer:** Progressive practice ramp in Fretboard & Jam and Song Maker — set start/target BPM, step size, and loops-per-ramp; the studio BPM advances each loop until target, holds, then restarts (pure progression math in `src/engine/speedTrainerMath.ts`, unit-tested).
- **Web MIDI Learn & Stage Mode:** Plug in any Web MIDI controller, click **MIDI** in the top bar, and learn-map CC/note messages to transport actions (play/pause, looper record/overdub, next/prev section, tap tempo). **Stage Mode** expands to a fullscreen, glanceable current/next chord + tempo display (`Esc` to exit) — safe-area aware on mobile.
- **Capo / Left-handed / String Flip:** Global capo `0–12` (relative fret shapes, sounding pitches everywhere), left-handed neck mirroring, and low-string/high-string display flip — all persisted in the workspace and included in portable projects.
- **Portable Projects (`.fretlab.json`):** Export/Import one JSON bundle containing the full workspace **plus room libraries** (saved jams, saved songs, mastered keys), schema-validated on import (`src/engine/storage.ts`); legacy bundles without libraries import safely without wiping existing data.
- **Printable Songbook:** Song Maker's **Lead Sheet / PDF** prints a clean songbook page (title, key, tempo, capo, per-section chord grid, strum pattern, lyrics) via print-only styles.
- **Karplus-Strong Guitar Engine:** Every plucked note is physical-modeling waveguide synthesis generated in pure TypeScript (`src/engine/karplusStrong.ts`) — fractional-delay pitch accuracy within ~1 cent, pick-position comb filtering, four amp presets (Acoustic Steel / Clean Electric / Warm Jazz / Crunch Lead), palm-mute damping, and an LRU PCM cache for zero-latency playback. Works identically in live playback and offline WAV export, with a generated stereo plate reverb and upgraded bass/drums.
- **Luthier Fretboard Skins:** Persisted neck finishes (Obsidian, Ebony, Rosewood, Roasted Maple — pure CSS woodgrain, no image assets), pearloid inlay styles (Dots / Trapezoids / Sharkfins), proportional string gauges with live pluck-vibration animation, and toggleable animated voice-leading arcs during playback.
- **Tactile Studio Knobs:** VST-style rotary knobs (`src/components/StudioKnob.tsx`) with drag/wheel/keyboard control and ARIA slider semantics replace sliders across the Looper amp sim, pedalboard, layer volumes, and Backing Studio mixer.
- **Solo Cinema & Video/Audio-to-TAB Decoder (v1.2 flagship, inside Room 0):** Toggle **Solo Cinema · Video → TAB** at the top of the Slowdowner room.
  - **Local Video/Audio → TAB Decoder:** Drag in any `.mp4`, `.webm`, `.mov`, `.mp3`, `.wav`, `.ogg`, or `.m4a` file. Hit **Decode Notes, TAB, Chords & Coaching** to run the real offline decoder (`src/engine/videoTabDecoder.ts`): 75–1400 Hz band-pass, ~20 ms-hop McLeod NSDF pitch tracking, first-difference onsets, half-step (`b½`) and whole-step (`b1`) bend detection, release, 4–8 Hz vibrato, slides, hammer-ons/pull-offs, a Viterbi fret-path optimizer for 4–8 string and alternate tunings, and a `trackAnalyzer.ts` harmony pass for chords, CAGED shapes, key and BPM. Chunked async processing shows progress and supports Cancel. Playback has 0.25×–1.25× speed with pitch locked, ±0.5 s frame nudge and A–B loop.
  - **YouTube Study Mode + Live Audio Capture:** Paste any `youtube.com/watch`, `youtu.be` or `youtube.com/shorts` link to load the YouTube IFrame player (script loads only on demand; clear offline notice when unreachable). Use A–B loop, speed and **Annotate** mode to pin floating callouts on the frame. Press **Live Listen & Auto-Transcribe** to capture tab audio via `getDisplayMedia({ audio: true, video: true })` (with automatic microphone fallback); FretLab listens with McLeod NSDF + 8192-pt FFT chromagram, drives the Focus-Box, ribbon and live chord readout in real time, and writes captured notes into an editable TAB timeline.
  - **3 Built-In Masterclass Etudes:** *Velvet Wing* (E♭ chord-melody with thumb-over grips and SHAPE vs SOUNDS Eb readout), *Numb Sky* (B minor pentatonic bends, Box 1 `7–10` → `19–22` climax, pulsing `21b22~` bends, rolling pull-offs) and *Midnight Pocket* (neo-soul double-stops and 9th voicings). All three play immediately through the Karplus-Strong guitar engine.
  - **Editorial Coaching Cards:** `CoachingCard.tsx` shows a 4-column live telemetry strip — **SHAPE** (CAGED shape), **SOUNDS** (actual sounding chord with Eb/alternate tuning and capo), **NEXT** (upcoming chord) and **TUNING** — plus the phrase contour sparkline, label, live coaching text (editable inline), fingering legend (`FINGERS 1–4 · T THUMB · 0 OPEN · × MUTE`) and an Editorial/Studio theme toggle. Ergonomic fingerings (`1–4`, `T`, `0`, `×`) come from `src/engine/coaching.ts`.
  - **Zoomed Focus-Box Fretboard + Bend Physics:** `FocusFretboard.tsx` pairs a 24-fret mini-map with a glowing sliding viewport and a giant 5-fret study neck. Root notes get emerald rings, decoded phrase notes amber pills, the active note a pulsing golden halo and optional finger numbers. Bend notes physically deflect the SVG string with a glowing arrow; vibrato pulses; a dashed ghost target ring marks the destination pitch fret (for example `C# → D` at `21 → 22`). The header shows the phrase contour sparkline and label; the bottom readout shows `String · Fret`, `Note / Target`, `Technique` and `Chord`. Toggle **Focus Box / Full Neck** in both Solo Cinema and Fretboard & Jam.
  - **60fps Scrolling TAB Ribbon:** `ScrollingTabRibbon.tsx` is a `requestAnimationFrame`-synced scrolling TAB with a fixed amber playhead, chord markers, bend curves (`21b22~`), hammer/pull slurs (`9h11`, `9p7`), slides (`8/12`) and muted hits (`x`). Click any note pill to edit fret, string or articulation inline — edits sync back to the TAB Studio grid. Toggle the ribbon in Solo Cinema, TAB Studio and Fretboard & Jam lick playback.
  - **Handoffs & `.fretstudy.json`:** One-click **Send TAB → TAB Studio**, **Send Chords → Fretboard & Jam**, and **Send Chords → Song Maker** (with toast confirmation). Export/Import complete study packs (`.fretstudy.json`: TAB, chords, coaching, callouts, tuning) via `serializeStudyPack` / `parseStudyPack`.
- **Song Slowdowner & Auto-Chord Transcriber (v1.2):** Switch the Room 0 toggle to **Slowdowner & Chord Transcriber** to load any local audio file, slow it to 50% or speed to 125% with pitch preserved (WSOLA), shift ±6 semitones, loop A–B regions on a canvas waveform — then auto-detect **key, BPM, and a timestamped chord timeline** offline. **Jam Along** streams the live chord into Fretboard & Jam as the track plays; one click sends the progression to Jam or Song Maker.

---

## Keyboard Shortcuts

| Shortcut | Action |
| :---: | :--- |
| <kbd>Space</kbd> | Play / Stop backing track |
| <kbd>Ctrl/Cmd+K</kbd> | Open command palette |
| <kbd>M</kbd> | Metronome toggle |
| <kbd>T</kbd> | Tap tempo |
| <kbd>[</kbd> / <kbd>]</kbd> | BPM −5 / +5 |
| <kbd>1–9,0</kbd> | Jump to Studio Rooms |
| <kbd>←</kbd> / <kbd>→</kbd> | Jump Previous / Next chord bar |
| <kbd>?</kbd> | Open Shortcuts cheat sheet |
| <kbd>Ctrl/Cmd+Z</kbd> / <kbd>Ctrl/Cmd+Shift+Z</kbd> | Undo / Redo (Song Maker, TAB Studio, jam timeline) |

---

## Building & Running All Targets

See [docs/USER_GUIDE.md](docs/USER_GUIDE.md) for step-by-step practice workflows across every room.

| Target | Command | Output |
| :--- | :--- | :--- |
| **Local Dev Server** | `npm install && npm run dev` | Hot-reloading web app (`localhost:5173`) |
| **Single-File Offline HTML** | `npm run build:html` | `release/FretLab-Standalone.html` (double-click to run offline) |
| **Windows Portable Desktop** | `npm run build:exe` | `release/FretLab-Ultimate-Portable.exe` (Electron portable build) |
| **Android APK (Capacitor)** | `npm run cap:sync` | Syncs `android/` project (`./gradlew assembleDebug` or GitHub Actions CI) |

### Release Verification (v1.2.0)

Every CI job (HTML / Windows EXE / Android APK) runs the full gate set before packaging. Locally:

```bash
npx tsc -b --pretty false   # 0 errors
npm run lint                # 0 errors, 0 warnings (oxlint)
npm test                    # 78 tests: engine 28 (Karplus-Strong + WSOLA + analyzer + Solo Cinema decoder, coaching, etudes, .fretstudy packs) · theory 24 · DSP 13 (synthesized PCM: NSDF ±2¢, 8192-pt FFT chromagram, click-train BPM) · exporter/MIDI/persistence 13
npm run build               # web build clean
npm run build:html          # single-file offline HTML, zero external asset references
npm run build:exe           # Windows portable EXE packaged clean
```

See [docs/AUDIT_REPORT.md](docs/AUDIT_REPORT.md) for the closed-out v1.0 audit (0 open gaps).

<details>
<summary><strong>Automated GitHub Actions CI & Android Local Build Commands</strong></summary>

Pushing to `main` automatically runs [`.github/workflows/build-targets.yml`](.github/workflows/build-targets.yml), which builds and uploads downloadable **HTML**, **Windows `.exe`**, and **Android `.apk`** artifacts.

To build the APK locally (requires **JDK 17/21** & **Android SDK**):
```bash
npm run cap:sync
cd android
./gradlew assembleDebug
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

</details>

---

## Tech Stack

- **UI & Visualization:** React 19, TypeScript, Tailwind CSS v4, Lucide Icons, custom Vector SVG Fretboard / Treble Staff / QR Matrix
- **Audio Synthesis & DSP:** Native Web Audio API synthesizer (`AudioEngine`), `OfflineAudioContext` `.WAV` renderer, standard `.MID` encoder, McLeod NSDF Pitch Detector, `8192`-pt FFT Chromagram & Onset BPM Detector
- **Cross-Platform Packaging:** Vite (`vite-plugin-singlefile`), Electron + `electron-builder`, Capacitor 9 Android

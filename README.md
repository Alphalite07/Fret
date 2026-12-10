# FretLab Ultimate

**An all-in-one minimalist guitar workstation** combining an interactive 24-fret CAGED fretboard & auto-switcher, **Live Sound AI** (real-time note/chord/progression/TAB/BPM mic detector), 12-style Lick & TAB generator (`↓/↑/H/P/T` & fingerings), Full **Song Maker** (reharm, lyrics/rhymes, `.MID` & `.WAV` export), **TAB Studio**, **Audio Transcriber**, **Live Amp Sim & Audio Looper**, **Scale & Key Finder**, **Treble-Clef Sight Reading**, Circle of Fifths, Modes drone, Piano sync, Offline QR share, Print PDF, and multi-instrument chromatic tuner.

Available as:
- **Web App & Standalone Offline HTML** (`release/FretLab-Standalone.html`)
- **Windows Desktop App** (`release/FretLab-Ultimate-Portable.exe` via Electron)
- **Android APK Project** (`android/` via Capacitor + GitHub Actions CI `.apk` builds)

---

## Core Features

### 1. Interactive Fretboard & CAGED System
- **5 View Modes:** `Full Neck`, `CAGED`, `Bridge` (shows two adjacent shapes + shared overlap frets), `3NPS` (3-Notes-Per-String), and `Range` (custom fret bounds).
- **6 Chord-Aware CAGED Auto-Switch Modes:**
  - `Chord Voice-Lead (Nearest)`: Automatically moves to the CAGED shape of the *currently playing chord* closest to your hand position (minimal hand movement).
  - `Chord Bridge (Curr → Next)`: Shows the active chord's CAGED shape **and** the upcoming chord's CAGED shape simultaneously with bridge overlap frets.
  - `Chord Follow (Lock Shape)`: Tracks every chord across the neck using your chosen barre family (`C`, `A`, `G`, `E`, or `D`).
  - `Chord Climb Neck`: Steps one shape higher on every chord change.
  - `Cycle Scale C-A-G-E-D / Bar`: Cycles through all 5 scale positions bar by bar.
  - `Off (Manual)`: Lock onto any chosen CAGED box.
- **Tonic Minor vs Relative Major CAGED** toggle for minor keys.
- **Capo (Frets 0–11) & Note Focus (`Neck Tools ▾`):** Renders a physical capo bar, filters by `Chord Arpeggio` or `Triads 1-2-3 / 2-3-4 / 3-4-5`, overlays a second comparison scale, flips strings, or cycles `15 / 22 / 24` frets.
- **Chord Shape Overlay:** Highlights the underlying CAGED triad/chord shape inside each scale box.
- **Amp Tone Engine:** Choose `Clean`, `Warm Jazz`, `Crunch`, or `Lead OD` for fretboard & lick playback.
- **Built-in Fretboard Recorder (`Neck Tools ▾ → Record Riff`):** Record clicked fretboard notes into a custom phrase and play them back.

### 2. 12-Style Lick & TAB Generator
Generate playable guitar TAB directly inside your active CAGED box or Bridge zone:
1. **Pentatonic Box Run** (Rock / Blues)
2. **CAGED Position Slide** (Bridge shift)
3. **Sweep Arpeggio** (`1-3-5-7` chord outline)
4. **Blues Bend & Resolve** (expressive tension → root)
5. **Pedal-Tone Shred** (Neoclassical)
6. **Legato 3NPS Sequence** (`h` / `p` phrasing)
7. **String-Skipping Arpeggio** (Modern / Fusion)
8. **Hendrix Double-Stops** (R&B / Soul)
9. **Bebop Enclosure** (Jazz chromatic approach)
10. **Hybrid Chicken-Pickin** (Country)
11. **Two-Hand Tapping** (80s / Prog)
12. **Wes Jazz Octaves** (Melodic octave dyads)

Includes **New Variation**, **Pick & Fingers (`↓` / `↑` / `H` / `P` / `T` + frets `0–4`)**, **Speed (`0.5x–1.25x`)**, **Loop**, and **Copy ASCII TAB**.

### 3. Backing Track, Drum Machine & Solo Coach (`Fretboard & Jam` Room)
- **Hooktheory-Style Chord Timeline:** Click bars to audition chords and dynamically highlight that chord's target tones (`1-3-5-7`) on the fretboard as it plays. Toggle **Roman Numerals** (`I`, `IV`, `bVI`, `bVII`, etc.) or transform chords in 1 click with **Reharm** (`Jazz`, `Neo-Soul`, `Rock`).
- **Auto-Detected Soloing Scales (Improvis.io Analyzer):** Paste or build any chord progression (e.g., `Am F C G`) and see ranked matching scales & modes with 1-click neck mapping.
- **Trading 4s (Call & Response):** Toggle `Trade 4s` to alternate between AI-improvised solo phrases and open solo bars so you learn phrasing by ear.
- **Built-in Web Audio Engine & `.WAV` Render:** 7 studio drum grooves, editable step sequencer, selectable **Backing Voices** (`Clean Guitar`, `Acoustic Steel`, `Rhodes EP`, `Rock Power 5ths`; `Fingered / Picked / Synth Sub` Bass), Swing % slider, Time Signatures (`4/4`, `3/4`, `5/4`, `6/8`, `7/8`, `12/8`), **4-Beat Count-In**, **Speed Ramp**, **Local Jam Saving**, **Offline QR Code + URL Sharing**, **Print / Save PDF**, **WebMIDI** input, and offline **`.WAV` Audio Export**.

### 4. Full Song Maker & Arrangement Studio (`Song Maker` Room)
- **Multi-Section Song Arranger:** Build complete songs with `Intro`, `Verse`, `Pre-Chorus`, `Chorus`, `Bridge`, `Guitar Solo`, and `Outro` sections, custom repeats (`×1/×2/×4`), energy levels, and section Reharmonization.
- **Interactive Strum & Pick Audio Engine:** Each section's strumming/picking pattern (`D - D U - U D U`, `Ballad P-I-M-A`, `Funk Chuck`, `Reggae Skank`, `Boom-Chick`) drives realistic Web Audio downstrokes, upstrokes, muted chucks, and fingerpicked arpeggios.
- **Per-Section Guitar Riff / TAB Sequencer:** Attach an 8-step clickable melody/riff track to each section (with `Auto-Fill Riff` in the section's top scale) that plays alongside your song and exports to MIDI & WAV.
- **Smart Next-Chord Suggester & Lyrics Tools:** Diatonic, Borrowed, Secondary Dominant, and Slash Bass suggestions + live per-line syllable counter, inline `[Am]` chord badge preview, and offline Rhyme Finder.
- **Export Everything:** Transpose an entire song (`-1`/`+1`), save locally, export `.txt` song sheets, export multi-track **`.MID`** files, render offline **`.WAV`** audio stems via `OfflineAudioContext`, or print **Clean PDF Sheets** (`@media print`).

### 5. Live Sound AI Room (`Live Sound AI`)
- **Real-Time Dual Note & Chord Detector:** Play a note, hum, or strum a chord into your mic — McLeod NSDF pitch detection identifies exact notes/octaves/cents while an `8192`-point FFT Chromagram identifies **14 chord qualities + slash bass chords** (`D/F#`) and illuminates matching frets live across your neck.
- **Auto-Capture Chord Progressions:** Strum chord changes steadily and lock them into a progression (`Em → C → G → D`) with 1-click export to **Jam & Backing** or **Scale Finder**.
- **Sound / Hum → Live Guitar TAB:** Sing, whistle, or play single notes to quantize riffs directly into multi-string guitar TAB and send straight into **TAB Studio**.
- **Clap / Body-Tap → Studio BPM:** Clap or tap rhythms to detect tempo with live stability scoring and sync your entire studio BPM.
- **Call & Harmony Echo + Pitch Match Trainer:** Play a note and hear harmonized diatonic `3rd / 5th / Triad` echoes, or drill intonated pitch accuracy (`±20¢`).

### 6. Multitrack Scrolling TAB Studio (`TAB Studio` Room)
- Interactive 16/32-step guitar TAB editor across all strings (`4`–`8` strings) with fret brush (`0–22`), articulation techniques (`h`, `p`, `/`, `b`, `~`, `x`), scale riff generator, live playhead, loop, and ASCII `.TXT` export.

### 7. Scale & Key Finder (`Scale & Key Finder` Room)
- **Reverse Scale & Chord Finder:** Click any frets on the interactive neck or note pills to reverse-identify exact chords and matching scales/keys with 1-click loading.
- **Hum-to-Key / Melody Mic Transcriber:** Sing, hum, or play single notes into your mic to capture the melody, detect the matching key/scale, and suggest underlying guitar chords.
- **Audio Transcriber & FFT Chord Detector:** Load MP3/WAV practice tracks with pitch-preserved **`0.5x–1.25x`** slowdown, waveform seek, **`A–B` looping**, and live **12-bin Chromagram Chord Recognition** from uploaded audio or microphone.
- **Note Machine & Arpeggio Machine:** Drill fretboard note locations from memory or toggle custom intervals (`1`–`7`) across the Circle of Fifths.

### 8. Looper, Live Amp Sim & Practice Drills (`Looper & Practice` Room)
- **Live Guitar Amp Sim & Pedalboard FX:** Route live guitar/mic input through a 3-Band EQ (`Bass / Mid / Treble`), Cabinet Speaker Sim (`Clean Twin 2x12`, `Vintage 4x12`, `Acoustic`), Overdrive, Analog Chorus, Stereo Delay, and Hall Reverb.
- **Quantized Live Audio Loop Station:** Record & overdub real mic/guitar layers (`1 / 2 / 4` bars synced to BPM) with layer mute, undo, and click.
- **Ghost Metronome & Subdivision Trainer:** Practice internal timing with silent ghost bars (`3+1`, `2+2`) and subdivisions (`1/4`, `1/8`, `Triplets`, `1/16`).
- **Chord-Change Sight Trainer, 12-Key Mastery Tracker & Routine Generator:** Drill chord switches with Auto-Ramp, track mastered keys, and follow structured Blues / Shred / Neo-Soul / Songwriter routines.

### 9. Theory Lab, Circle of Fifths & Modes (`Theory & Modes` Room)
- **Voicing Matrix with Fingerings:** Open, Barre, **Drop-2**, **Shell (`1-3-7`)**, and Upper Triad diagrams with suggested left-hand finger numbers (`1–4`).
- **Interactive Circle of Fifths, Modes Brightness Spectrum + Drone, CAGED Atlas, 2-Octave Piano Sync, Treble-Clef Sight Reading Trainer (8vb staff ↔ 12-fret guitar neck) & Ear/Neck Quizzes.**

### 10. Chromatic Tuner & Multi-Instrument Rig (`Tuner & Rig` Room)
- Real-time microphone autocorrelation pitch detector with cents needle & `A4` calibration (`432 / 440 / 444 Hz`).
- 20+ tunings across **6/7/8-String Guitar**, **Baritone**, **4/5-String Bass**, **Ukulele**, and **Mandolin** + custom per-string pegs.

---

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / Stop backing track |
| `[` / `]` | Previous / Next CAGED shape |
| `←` / `→` | Jump Previous / Next chord bar |

---

## Building & Running All Targets

See [docs/USER_GUIDE.md](docs/USER_GUIDE.md) for a complete walkthrough of guitar practice workflows.

### Development Server
```bash
npm install
npm run dev
```

### 1. Standalone Single-File HTML (No Server Required)
Produces a single self-contained `release/FretLab-Standalone.html` that runs offline by double-clicking in any browser:
```bash
npm run build:html
```

### 2. Windows Desktop Executable (`.exe`)
Produces a portable Windows executable `release/FretLab-Ultimate-Portable.exe`:
```bash
npm run build:exe
```

### 3. Android APK (`android/` Capacitor Project)
Requires **JDK 17/21** and **Android SDK** locally (or use the included GitHub Actions workflow `.github/workflows/build-targets.yml`, which builds `.apk`, `.exe`, and `.html` automatically in the cloud on every push):
```bash
npm run cap:sync
cd android
./gradlew assembleDebug
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

---

## Tech Stack
- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **Audio & DSP:** Native Web Audio API synthesizer (drums, bass, selectable backing voices, amp/cabinet waveshaper, modal drone), McLeod NSDF pitch detector, and `8192`-pt FFT Chromagram chord analyzer
- **Packaging:** Vite + `vite-plugin-singlefile` (HTML), Electron + `electron-builder` (Windows `.exe`), Capacitor 9 (Android `.apk`)

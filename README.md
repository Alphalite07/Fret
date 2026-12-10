# FretLab Ultimate

**An all-in-one minimalist guitar workstation** combining an interactive fretboard, chord-aware CAGED auto-switcher, 12-style lick & TAB generator, Web Audio drum/bass/chord backing studio, Hooktheory-style progression analyzer, Circle of Fifths, Modes drone trainer, Piano sync, and multi-tuning chromatic tuner.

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

Includes **New Variation**, **Speed (`0.5x–1.25x`)**, **Loop**, and **Copy ASCII TAB**.

### 3. Backing Track, Drum Machine & Progression Studio
- **Hooktheory-Style Chord Timeline:** Click bars to audition chords and dynamically highlight that chord's target tones (`1-3-5-7`) on the fretboard as it plays. Toggle **Roman Numerals** (`I`, `IV`, `bVI`, `bVII`, etc.).
- **Auto-Detected Soloing Scales (Improvis.io Analyzer):** Paste or build any chord progression (e.g., `Am F C G`) and see ranked matching scales & modes with 1-click neck mapping.
- **Built-in Web Audio Engine:** 7 studio drum grooves (`Rock`, `Blues Shuffle`, `Funk`, `Pop`, `Jazz Swing`, `Double-Kick Metal`, `Lo-Fi`), editable step sequencer grid, auto-generated Bassline & Chord Comping, and individual channel faders + Mute buttons + Metronome click.
- **Practice Tools:** `BPM` slider + `Tap Tempo`, Time Signatures (`4/4`, `3/4`, `6/8`), **4-Beat Count-In**, **Speed Ramp (+2 BPM per loop)**, and **Local Jam Saving (`localStorage`)**.

### 4. Full Song Maker & Arrangement Studio (`Song Maker` Room)
- **Multi-Section Song Arranger:** Build complete songs with `Intro`, `Verse`, `Pre-Chorus`, `Chorus`, `Bridge`, `Guitar Solo`, and `Outro` sections, custom repeats (`×1/×2/×4`), and energy levels (`low`, `medium`, `high`).
- **Interactive Strum & Pick Audio Engine:** Each section's strumming/picking pattern (`D - D U - U D U`, `Ballad P-I-M-A`, `Funk Chuck`, `Reggae Skank`, `Boom-Chick`) drives realistic Web Audio downstrokes, upstrokes, muted chucks, and fingerpicked arpeggios.
- **Per-Section Guitar Riff / TAB Sequencer:** Attach an 8-step clickable melody/riff track to each section (with `Auto-Fill Riff` in the section's top scale) that plays alongside your song and exports to MIDI.
- **Smart Next-Chord Suggester:** Recommends **Diatonic**, **Borrowed / Modal Interchange**, **Secondary Dominant (`V7/x`)**, and **Bass Voice-Leading** slash chords—audition any suggestion and add it in one click.
- **Lyrics, Syllable Counter, `[Chord]` Formatting & Rhyme Finder:** Live per-line syllable counter, inline `[Am]` chord badge preview, and offline perfect/slant rhyme lookup.
- **One-Click Transpose, Save & Multi-Track MIDI (`.mid`) Export:** Transpose an entire song (`-1`/`+1`), save locally, copy/download `.txt` song sheets, or export multi-track `.mid` files (Chords + Bass + Guitar Riff + GM Drums) for DAWs.

### 5. Scale & Key Finder (`Scale & Key Finder` Room)
- **Reverse Scale & Chord Finder:** Click any frets on the interactive neck or note pills to reverse-identify exact chords and matching scales/keys with 1-click loading.
- **Hum-to-Key / Melody Mic Transcriber:** Sing, hum, or play single notes into your mic to capture the melody, detect the matching key/scale, and suggest underlying guitar chords.
- **Note Machine & Arpeggio Machine:** Drill fretboard note locations from memory or toggle custom intervals (`1`–`7`) across the Circle of Fifths.

### 6. Looper, Pedalboard FX & Practice Drills (`Looper & Practice` Room)
- **Studio Pedalboard FX Chain:** Real-time Web Audio Overdrive, Analog Chorus, Stereo Delay, and Algorithmic Hall Reverb with studio presets.
- **Quantized Live Audio Loop Station:** Record & overdub real mic/guitar layers (`1 / 2 / 4` bars synced to BPM) with layer mute, undo, and click.
- **Chord-Change Sight Trainer:** Practice fast chord transitions (`Open`, `CAGED Barre`, `Jazz ii–V–I`, `Power & Slash`) with beat countdown and auto-BPM ramp.

### 7. Theory Lab, Circle of Fifths & Modes (`Theory & Modes` Room)
- **Diatonic Chords & Playable Guitar Voicing Diagrams:** Automatically computed for your active instrument & tuning; click any diagram to strum.
- **Interactive Circle of Fifths, Modes Brightness Spectrum + Drone, CAGED Atlas, 2-Octave Piano Sync & Ear/Neck Quizzes.**

### 8. Chromatic Tuner & Multi-Instrument Rig (`Tuner & Rig` Room)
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
- **Audio & DSP:** Native Web Audio API synthesizer (drums, bass, chord comping, amp waveshaper, modal drone, autocorrelation pitch detection)
- **Packaging:** Vite + `vite-plugin-singlefile` (HTML), Electron + `electron-builder` (Windows `.exe`), Capacitor 9 (Android `.apk`)

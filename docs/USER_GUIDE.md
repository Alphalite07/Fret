# FretLab Ultimate — Complete User Guide

Welcome to **FretLab Ultimate**. This guide explains how to get the most out of every tool in the workspace—from mastering CAGED shape switching to improvising over modal chord changes and practicing with the built-in backing band.

---

## 1. Quick Start Workflow (60 Seconds)

1. **Pick a Progression or Type Your Own:**
   In the **`Fretboard & Jam`** room, choose a preset like *Pearl Jam — "Black" Feel* or type chords like `Am F C G` into the quick-load box and click **Load**.
2. **Choose a Solo Scale:**
   Look at **Best Fitting Solo Scales** below the bars. Click the top match (e.g., `E Minor Pentatonic 94%`) to map it onto the fretboard.
3. **Turn on Chord-Aware CAGED Auto-Switch:**
   In the fretboard toolbar, set **Auto-Switch** to `Auto: Chord Voice-Lead (Nearest)` or `Auto: Chord Bridge (Curr → Next)`.
4. **Press `Space` (or Click Play):**
   The Web Audio drummer, bassist, and chord player start grooving. As each chord bar lights up:
   - **Amber dots** show your Scale Root.
   - **Emerald dots** highlight the *active chord's* `1-3-5-7` target notes.
   - **Cyan dots** warn/guide you to *borrowed* chord tones outside the main scale (like hitting `G#` over the `E` chord in *Black* before resolving to `G` over `Em`!).

---

## 2. Mastering CAGED & Switching Between Shapes

Every guitar chord and scale repeats across five interlocking shapes in the order:
**`C → A → G → E → D → (repeats at +12 frets)`**

### Manual Exploration
- Select **`CAGED`** view mode and click `C`, `A`, `G`, `E`, or `D` pills to isolate each 4–5 fret box.
- Enable **`Chord Shape`** to see the literal CAGED triad/chord skeleton inside the scale box.
- Set the **Global Capo** (`0–12`) from the top bar. Shapes and TAB show relative frets while notes, playback, Sight Reading, and tuner targets use sounding pitches.
- Use the top-bar **Left-handed** and **string order** toggles to mirror the neck and flip string rows across fretboard views. Tuning presets and custom tunings support 4–8 strings.
- Click **`Neck Tools ▾`** to access Capo, Scale Overlay Comparison, Triad String-Set Filters (`1-2-3`, `2-3-4`, `3-4-5`), String Flip, `15/22/24 Frets`, and **Record Riff**.
- Select **`Bridge`** view mode to display two neighboring shapes at once with their **shared overlap frets** highlighted. Slide across the middle strings inside that overlap zone to connect boxes seamlessly.
- **Luthier skins (Neck Tools):** Pick a **Finish** — Obsidian, Ebony, Rosewood, or Roasted Maple (pure-CSS woodgrain, no downloads) — and **Fret Inlays** — Dots, Trapezoids, or Sharkfins with a pearloid sheen. Strings render at proportional gauges (thick wound lows, thin highs) and visibly vibrate when plucked or played back. Turn on **Voice Arcs** to see glowing guide-tone resolution curves to the next chord during playback. Finish, inlays, and arcs persist between sessions.

### Chord-Based Auto-Switching Modes
When playing over a progression where chords move (`E → A → C → D`), staying in one static pentatonic box often misses chord changes. Use **Auto-Switch** to practice targeting every chord:
- **`Auto: Chord Voice-Lead (Nearest)`** — Keeps your fretting hand in one area of the neck (e.g., frets 5–9) and automatically picks whichever CAGED shape of the current chord sits right under your fingers.
- **`Auto: Chord Bridge (Curr → Next)`** — Shows your current chord's CAGED shape *and* previews the next bar's CAGED shape so you can plan your transition slide ahead of the beat.
- **`Auto: Chord Follow (Lock Shape)`** — Locks onto one barre family (e.g. `E-Shape` or `A-Shape`) and slides it up/down the neck to follow every chord root.
- **`Auto: Chord Climb Neck`** — Steps higher up the fretboard with each bar.
- **`Auto: Cycle Scale C-A-G-E-D / Bar`** — Keeps the main scale fixed and cycles you through all 5 boxes on every bar.

---

## 3. Using the 12 Lick & TAB Generators

Click **`Licks & TAB`** in the fretboard toolbar to expand the Lick & Solo Generator:
1. Choose any of the **12 styles**:
   - *Rock / Blues:* `Pentatonic Box Run`, `Blues Bend & Resolve`, `CAGED Position Slide`
   - *Harmony / Jazz:* `Sweep Arpeggio`, `Bebop Enclosure`, `Wes Jazz Octaves`, `Hendrix Double-Stops`
   - *Technical / Modern:* `Pedal-Tone Shred`, `Legato 3NPS Sequence`, `String-Skipping Arpeggio`, `Two-Hand Tapping`, `Hybrid Chicken-Pickin`
2. Click **`New Variation`** to explore alternate note groupings in your current CAGED box or Bridge.
3. Slow down tough phrases using **`0.5x`** or **`0.75x`**, toggle **`Pick & Fingers`** to view picking strokes (`↓` / `↑` / `H` / `P` / `T`) and left-hand finger numbers (`0–4`), toggle **`Loop`**, and watch dots light up on the fretboard in sync with the TAB (`/` slide, `b` bend, `h` hammer-on, `p` pull-off, `T` tap).
4. Click **`Copy TAB`** to paste the ASCII tablature into your notes.

---

## 4. Using the Theory Lab, Modes Drone & Piano Sync

Open the **`Theory & Modes`** room:
- **Chords & Voicings:** View all 7 diatonic chords (`I ii iii IV V vi vii°`) for your active key, click to strum them, or type any complex chord (e.g. `F#m7b5`, `Cmaj9`, `D/F#`) to generate playable fret diagrams adapted to your current tuning.
- **Circle of Fifths:** Click any outer Major key or inner Minor key to transpose immediately. Neighboring slices show your `IV` (counter-clockwise) and `V` (clockwise) chords.
- **Modes Spectrum & Drone:** Click **Start Modal Drone** (sustains a Root + 5th pad) and click across `Lydian → Ionian → Mixolydian → Dorian → Aeolian → Phrygian → Locrian` while plucking notes on the fretboard to internalize each mode's color note (`#4`, `b7`, `nat6`, `b6`, `b2`).
- **Piano Sync & Sight Reading:** View the scale across a 2-octave keyboard, or switch to **Sight Reading** to drill reading standard **Treble Clef (8vb)** staff notation (including ledger lines & accidentals) directly onto the capo-adjusted interactive 12-fret neck.
- **Ear & Neck Quiz:** Drill interval recognition by ear and random fretboard note identification.

---

## 5. Chromatic Tuner & Alternate Tunings

Open the **`Tuner & Rig`** room (or use the global tuning dropdown in the top bar):
- Click **Enable Mic** to activate real-time autocorrelation pitch detection. Tune until the needle enters the precise green `±0.5¢` lock.
- Set **A4 Calibration** anywhere from `430–450 Hz` in `0.1 Hz` steps for non-440 recordings. Click a string peg to hear its capo-adjusted reference pitch.
- Switch between 20+ tunings across **6/7/8-String Guitar**, **Baritone**, **4/5-String Bass**, **Ukulele**, and **Mandolin**, or adjust any individual string peg `+` / `-`. Every tuning change automatically recalculates the Fretboard, CAGED boxes, and Chord Voicings.

---

## 6. Scale & Key Finder (`Scale & Key Finder` Room)

- **Scale & Chord Finder:** Click any frets on the interactive 15-fret neck (or note pills `C`–`B`) to reverse-identify exact chords (e.g. `Em7`, `G6/E`) and matching scales/keys, or type chords into **What Key Fits My Chords?** to map the top-matching solo scale onto the main fretboard in one click.
- **Hum-to-Key (Mic):** Sing, hum, or play single notes into your mic to capture your melody and automatically discover the key, matching scales, and recommended chords.
- **Audio Transcriber & Chord Detector:** Load MP3/WAV tracks in the **`Audio Transcriber`** tab to slow audio (`0.5x–1.25x` pitch-preserved), set **`A–B` loops**, scrub the waveform, and run real-time **12-bin FFT Chromagram Chord Detection** from tracks or live mic input.
- **Note Machine:** View every position of any note across the fretboard, or click **Start Memory Drill** to practice locating every instance from memory.
- **Arpeggio Machine:** Toggle individual intervals (`1` through `7`) and step around the **Circle of Fifths** (`← Prev 5th` / `Next 5th →`).

---

## 7. Complete Song Maker (`Song Maker` Room)

1. **Start from a Blueprint or Blank:** Load a full multi-section template (*90s Grunge Ballad*, *Modern Anthem*, *Full Blues-Rock Song*, *Neo-Soul*) or add sections (`Intro`, `Verse`, `Pre-Chorus`, `Chorus`, `Bridge`, `Guitar Solo`, `Outro`).
2. **Use the Smart Next-Chord Suggester:** Filter by **Diatonic**, **Borrowed / Spice** (`bVI`, `bVII`, `iv`), **Secondary Dom** (`V7/vi`), or **Bass Voice-Lead** (`D/F#`, `G/B`)—click to audition or `+ Add` to your active section.
3. **Arrange Sections & Riffs:** Reorder or duplicate sections, set repeat counts, click **Auto-Fill Riff** to attach an 8-step melody track, pick a strumming/picking pattern, write lyrics with inline `[Am]` chords, and use **Rhyme Finder**.
4. **Play Full Song, Share & Export:** Press **Play Full Song** to hear drums, bass, strumming, and capo-aware section riffs. **Lead Sheet / PDF** prints a clean songbook page with title, key, tempo, capo, chord grid, strum pattern, and lyrics; `.txt`, multi-track `.mid`, and `.wav` exports are also available.

---

## 8. Looper, Live Amp Sim, Ghost Click & Mastery (`Looper & Practice` Room)

- **Live Guitar Amp Sim & Pedalboard FX:** Click **Plug In / Monitor** to route live mic/interface guitar through 3-Band EQ (`Bass / Mid / Treble`), Cabinet IR (`Clean Twin 2x12`, `Vintage 4x12`, `Acoustic`), Overdrive, Chorus, Stereo Delay, and Reverb.
- **Live Audio Looper:** Choose `1`, `2`, or `4` bars synced to BPM and record/overdub real mic or audio-interface loops with layer mute and undo.
- **Ghost Metronome:** Mute 1 or 2 bars out of every 4 (`3+1` or `2+2`) and drill Quarter, Eighth, Triplet, or 16th subdivisions.
- **Chord-Change Sight Trainer & 12-Key Mastery:** Drill chord transitions with Auto-Ramp (+3 BPM), check off mastered keys, and follow structured Blues / Shred / Neo-Soul / Songwriter routines.

---

## 9. Multitrack Scrolling TAB Studio (`TAB Studio` Room)

- Switch to **`TAB Studio`** to compose 16/32/64-step riffs across supported string counts. Click a cell and type any fret from `0–24`; the Technique Brush supports `h`, `p`, `/`, `b`, `~`, and `x`.
- Select loop bars A–B, copy/paste a bar, use **Generate Riff**, or export/copy ASCII TAB. TAB fret numbers are relative to the global capo.
- Use <kbd>Ctrl/Cmd+Z</kbd> and <kbd>Ctrl/Cmd+Shift+Z</kbd> for multi-step undo/redo.
- **Scrolling TAB Ribbon:** Click **TAB Ribbon** in the toolbar to show a 60fps `requestAnimationFrame`-synced scrolling TAB above the grid. It follows the TAB Studio playhead, shows chord/bar markers, bend curves, hammer/pull slurs, slides and mutes, and lets you click any note pill to edit its fret, string or articulation (`b½`, `b1`, `~`, `h`, `p`, `/`, `x`). Edits sync straight back to the grid (and undo history).
- **Riffs from Solo Cinema:** Sending decoded TAB from Solo Cinema opens TAB Studio with the notes pre-loaded in the grid (with articulation marks) so you can refine and play them.

---

## 10. Live Sound AI (`Live Sound AI` Room)

- **Live Note & Chord Detector:** Click **Start Sound Detection** to hear guitar, voice, or acoustic sound in real time with `Raw Instrument DSP` (noise suppression disabled for sustain). Choose `Auto Note/Chord`, `Chord Focus`, or `Single Note` — watch the **12-Bin Chromagram**, **Oscilloscope**, and **Live Neck Map** highlight every played tone.
- **Sound-to-Progression Auto-Capturer:** Sustain each strummed chord for ~0.5s to lock a progression strip (`Am → F → C → G`), then click **Load into Jam & Backing** or **Open in Scale Finder**.
- **Sound / Hum → TAB:** Open the `Sound / Hum → TAB` sub-tab, play or hum steady pitches to transcribe guitar TAB, preview with **Play TAB**, or click **Send to TAB Studio**.
- **Clap / Tap → BPM:** Clap hands or tap your guitar body in `Clap / Tap → BPM` to measure tempo transients and click **Sync Studio BPM**.
- **Harmony Echo & Pitch Match:** Enable **Call & Harmony Echo** for diatonic harmonic replies (`+Octave`, `3rd`, `5th`, `Triad`), or test accuracy on the **Hit the Target Pitch** challenge.

---

## 11. Trading 4s, Reharm, WebMIDI & Share Links

- **Trading 4s (`Fretboard & Jam`):** Enable `Trade 4s` for alternating four-bar turns; the banner counts down **YOUR TURN** and **BAND COMPING** bars.
- **One-Click Reharm:** Transform progressions in `Fretboard & Jam` or `Song Maker` into **Jazz**, **Neo-Soul**, or **Rock/Grunge** harmony instantly.
- **WebMIDI, Offline QR & Print PDF:** Plug in a MIDI controller/guitar to trigger notes live, click **Share / QR** in the top bar for a scannable offline QR code + `#jam=...` URL encoding your key, scale, tuning, BPM, and progression, or click **Print** / **PDF** for clean white-paper chord & song sheets.

## 12. Portable Projects & Command Palette

- Use **Export** in the global top bar to save the complete workspace as `FretLab-Project.fretlab.json`.
- Use **Import** to restore the key, scale, tuning, capo, hand/string orientation, A4 reference, CAGED view, progression, BPM, volume, and amp tone on Web, offline HTML, Electron, or Android. The bundle also carries your **room libraries** — saved jams (Fretboard & Jam), saved songs (Song Maker), and mastered keys (Looper) — which are restored to local storage on import (they appear the next time you open each room). Older `.fretlab.json` files without libraries still import their workspace settings and leave existing libraries untouched.
- Press <kbd>Ctrl/Cmd+K</kbd> to open the command palette and fuzzy-jump to a room or export a project.
- Global shortcuts include <kbd>Space</kbd> for play/pause, <kbd>M</kbd> for transport, <kbd>T</kbd> for Looper & Practice, <kbd>[</kbd>/<kbd>]</kbd> for BPM ±5, <kbd>1–9,0</kbd> for rooms, and <kbd>?</kbd> for the Field Manual. Text inputs automatically ignore transport shortcuts.
- Song Maker, TAB Studio, and the jam progression timeline support multi-step <kbd>Ctrl/Cmd+Z</kbd> undo and <kbd>Ctrl/Cmd+Shift+Z</kbd> redo; text and lyric editors keep their native editing shortcuts.

## 13. Speed Trainer, Web MIDI Learn, Stage Mode & Printable Songbook

- **Speed Trainer (Fretboard & Jam + Song Maker):** Find the Speed Trainer card in the Jam room or Song Maker. Set **Start BPM**, **Target BPM**, **Step +N BPM**, and **Loop every X loops**, then press **Start**. Each completed loop raises the studio BPM by the step until the target is reached; after `X` loops at target the ramp restarts at the start BPM. **Pause** freezes the ramp; **Stop** resets to the start BPM. The live `Current / Target` readout and pass/loop counters track progress.
- **Web MIDI Learn:** Click **MIDI** in the top bar. Connect a Web MIDI controller, pick an action (Play/Pause, Looper Record, Looper Overdub, Next/Prev Section, Tap Tempo), press **Learn**, and move a knob/fader (CC) or press a pad/key (Note) — the mapping is stored for the session. Mapped messages then trigger the action from your hardware while you play. A live note monitor in the top bar confirms incoming hardware notes.
- **Stage Mode:** Click **Stage** in the top bar for a fullscreen, high-contrast performance view: giant current chord (with quality and root), next chord, tempo, and a 15-fret neck map color-coded root (amber) / chord tones (emerald) / next-chord tones (cyan). It honors mobile safe areas. Close with <kbd>Esc</kbd>, the × button, or tapping the backdrop.
- **Printable Songbook:** In Song Maker, click **Lead Sheet / PDF**. The print stylesheet emits a clean songbook page — title, key, tempo, capo, per-section chord grid, strum pattern, and lyrics — with all app chrome hidden. Save as PDF from the print dialog for sharing or gigging. The top-bar **Print** button instead prints the current room view.
- **Shortcuts Cheat Sheet:** Press <kbd>?</kbd> anywhere (outside text fields) to open the full shortcut reference, including the `1–9,0` room-jump keys and undo/redo. <kbd>Esc</kbd> closes it.
- **Studio Knobs:** Amp/EQ, pedalboard, layer-volume, and mixer levels are tactile rotary knobs — drag vertically (hold <kbd>Shift</kbd> for fine), scroll-wheel over a knob, double-click to reset, or focus it and use arrow keys.

## 14. Solo Cinema & Song Slowdowner (`Solo Cinema` Room)

**Solo Cinema** has a clean single-row source bar: **Demo: Comfortably Numb** | **YouTube URL** | **Upload Video / MP3** | **Slowdowner**.

### Flagship Solo Study — *Comfortably Numb*
- Loads immediately with B minor pentatonic (`127 BPM`, 8 bars / 32 beats: `Bm | Bm | A | A | G | Em | Bm | Bm`) across **Box 1 (`7–10`)** (`G 9b11`, `B 10b12~`, `10-9-8-7` bluesy descent & rolling pull-offs) and high **Box 1 (`19–22`)** (`e 21b22` half-step bend & `e 21b22~` climax pulsing vibrato). Press **Play** to hear real sampled **FluidR3_GM SoundFont multisamples** (with continuous `source.detune` pitch bends, `5.5 Hz` vibrato LFO, shared delay bus & warm Karplus-Strong offline fallback) synced through one beat-locked lookahead scheduler with backing chords, bass & drums.

### Import ASCII TAB or Guitar Pro (`.gp3` / `.gp4` / `.gp5`) Synced to YouTube / MP3
- Open **Import TAB / .gp5** to paste any text TAB (`21b22~`, `9p7`, `8/12`, chords above bars) or load a binary Guitar Pro `.gp3/.gp4/.gp5` file and pick the Lead Guitar track. Pair with any loaded YouTube URL or local MP4/MP3 and fine-tune **Sync Offset (`±0.25s`)** and **BPM** for 100% accurate playback.

### Upload Video / MP3 → TAB Decoder
- **Load a file:** Open **Upload Video / MP3** and drag in an `.mp4`, `.webm`, `.mov` tutorial or `.mp3`, `.wav`, `.ogg`, `.m4a` track. Choose **Isolated Guitar / Tutorial** for full Note + Bend + TAB decoding (`videoTabDecoder.ts`), or **Full Band Mix (Chords & Key)** to extract clean Chord Progression, Key & BPM without polyphonic fret noise.
- **The Cinema Workspace:** Combines the hero **Focus-Box Fretboard** (24-fret mini-map, phrase contour sparkline, curved SVG string-bend deflection, ghost target rings, and 4-column bottom telemetry), the **60fps Scrolling TAB Ribbon** (click notes to edit inline, `0.5×–1.25×` speed, A–B loop), and the **Coaching Card** (`SHAPE / SOUNDS / NEXT / TUNING` + inline editable coaching).
- **Send onward & study packs:** **Send to TAB**, **Send to Jam**, **Song**, and **Export / Import** (`.fretstudy.json`) via **Studio Tools**.

### YouTube URL → Solo Cinema (Web + Desktop)
- **Embed & Pair with TAB (Web / Browser):** Paste any `youtube.com/watch?v=…`, `youtu.be/…` or `youtube.com/shorts/…` link, click **Embed Video**, and click **Paste ASCII TAB / .gp5** to sync exact notes, bends & boxes to the real YouTube audio (**Synth Guide** stays **Off** by default while real video/MP3 audio plays). To play your own guitar live into the neck, use **Clean Mic Note Capture** (`82–1350 Hz` band-pass, `400 ms` ambient calibration, spectral flatness `≤ 0.24`, NSDF clarity `≥ 0.91`, 4-frame / `120 ms` lock).
- **1-Click Full Track Decode (Windows Desktop `.exe`):** When `yt-dlp` is installed on your PC, Solo Cinema shows **1-Click Full Track Decode (Desktop)** to securely fetch audio via `execFile` and run the full offline TAB decoder automatically.
- **Annotate:** Toggle **Studio Tools → Annotate Video** to pin time-windowed coaching callouts directly onto the video frame.

### Slowdowner & Chord Transcriber (same room, second mode)
- **Load a track:** Click **Load Track** or drag-and-drop an `.mp3`, `.wav`, `.ogg`, or `.m4a` file. Decoding and all processing happen 100% locally in your browser — nothing is uploaded.
- **Slow down / pitch shift:** Use **Speed** (`50%–125%`, pitch preserved via WSOLA time-stretching) and **Pitch** (`−6 to +6` semitones — jam along with Eb / Drop-D songs without retuning). Rendering is chunked with a progress bar and **Cancel**; the track re-renders shortly after you release a slider.
- **Waveform & A–B loop:** Click the waveform to seek, click a chord marker to jump to that change, or drag the amber **A**/**B** handles (or press **Set A** / **Set B** at the playhead) and enable **A–B Loop** to drill a passage. **Clear** removes the loop.
- **Analyze Key, BPM & Chords:** Runs an offline sliding-window FFT chromagram, onset-flux tempo estimation, and key-profile matching, producing the estimated **BPM**, **musical key**, and a timestamped **chord timeline** with confidence values. Click any timeline row to seek.
- **Jam Along on Fretboard:** Enable **Jam Along**, press play, then open **Fretboard & Jam** — the neck highlights the song's live chord tones, CAGED shape, and your solo scale in sync with the audio. The slowdowner keeps playing while you jam.
- **Send it onward:** **Send Progression to Jam** loads the detected chords + BPM into the Jam timeline (with the detected key/scale), and **Send to Song Maker** builds a multi-section song from the transcription so you can arrange, riff, and export it.

## 15. 5-Phase Guitar Technique Coach & Visual Lesson Overlay (`Solo Cinema → Coach & Audit`)

Open the **Solo Cinema** room and click the **Coach & Audit** tab at the top. The studio header stays clean and the whole Coach workflow lives in its own obsidian panel with white/yellow accents.

- **Phase 1 — Pre-Recording Setup & Live Check:** Follow the 5-line checklist (2.5–3 ft camera at fret height, front lighting, 3:1 guitar-to-backing level, full neck + picking hand in frame, tune up and lock BPM). Confirm tuning, BPM and reference riff/song (or freestyle BPM grid), run **Start Mic Check** for the live noise-floor, gate and clip meter, then **Record Take Now (Webcam + Mic)** with an optional 4-beat metronome count-in (records a local `.webm`) or **Upload Take** (`.mp4/.mov/.webm/.wav`). Nothing leaves your computer.
- **Phase 2 — Note-by-Note Transcription & Bar-Aligned TAB:** See every note with `Time | Bar | String/Fret | Finger | Note | Timing ms | Pitch ¢ | Confidence %` (timing: `+ms` = late/dragging, `-ms` = early/rushing). Review the **Low-Confidence Review List (<85%)** and copy the bar-aligned ASCII TAB or click **Send to TAB Studio**.
- **Phase 3 — Technique Audit (Top 5 Fixes):** Every card is computed from the real take: exact timestamp, bar, measured finding (flat/sharp bend cents, rushed/late attack ms, choked/buzzing clarity/flatness, missing vibrato on sustains, broken legato), root cause and one physical fix cue. Click any card to jump to that second in the **Phase-5 Lesson Overlay** and loop ±1.5 s around the mistake.
- **Phase 4 — 7-Day 20-Minute Practice Plan:** Auto-generated from your Top 5 fixes and persisted in `localStorage` (`fretlab_coach_plan`). Includes a 2-minute tailored warm-up for the riff's fret zone, Days 1–6 loop cards (`60% → 100%` BPM with a **3-Clean-Reps-In-A-Row** gate — each 3 clean reps unlocks the next +5% / +5 BPM), and **Load Bar Loop in Speed Trainer** (sets the A–B loop and tempo in Solo Cinema). **Day 7** is a side-by-side comparison take: upload it to see the **Day 1 vs Day 7 Delta Comparison Card** (timing ms gain, cents accuracy gain, clarity % gain, bend accuracy).
- **Phase 5 — Visual Lesson Overlay Stage & `Lesson HUD`:** Play back your take with the minimalist white & yellow overlay — round 4-fret close-up lens (active string/fret in yellow), floating `Note → Target · Fret N` pill, live moving pitch line canvas (dashed white target + glowing yellow take) and thin bottom scrolling TAB strip. Click **Export Overlay Clip (.webm)** to composite the video + overlay locally with `canvas.captureStream()` + `MediaRecorder`. You can also toggle **Lesson HUD** in the Solo Cinema transport bar to place the same overlay over any loaded local video.

# FretLab Ultimate — Deep Repository Audit (v1.0 Close-Out)

**Status: 0 open gaps. All audit items Resolved and verified by automated tests plus the full release-gate command set below.**

## Verification baseline (measured 2026-12-12)

| Gate | Command | Result |
| :--- | :--- | :--- |
| Typecheck | `npx tsc -b --pretty false` | **0 errors** |
| Lint | `npm run lint` (oxlint) | **0 errors, 0 warnings** (exit 0) |
| Tests | `npm test` | **58/58 pass, 0 fail** — engine 8, theory 24, DSP 13, exporter/MIDI/persistence 13 |
| Web build | `npm run build` | Clean (`dist/` assets, exit 0) |
| Offline HTML | `npm run build:html` | Clean — `release/FretLab-Standalone.html` 594,334 bytes, **0 external asset references, 0 local asset references** (JS/CSS fully inlined) |

Test suites live in `tests/engine.test.mjs` (baseline), `tests/theory.test.mjs`, `tests/dsp.test.mjs`, and `tests/exporter.test.mjs`, all executing the real TypeScript engine via `node --experimental-strip-types` + `tests/ts-loader.mjs`. DSP tests synthesize deterministic PCM (pure sines, multi-harmonic tones, chord buffers through a test-side 8192-pt FFT, percussive click trains) and assert: NSDF/autocorrelation pitch within ±2 cents with no octave errors, chromagram chord identification (C, Am, G7, E, Dm), and clap-tap BPM accuracy (±2 BPM at 90/120/140).

## Completed audio and DSP work

1. A shared 25ms poll / 100ms lookahead scheduler drives `Backing Studio`, `TAB Studio`, `Song Maker`, `Fretboard`, and `Looper & Practice`; RAF is limited to playhead/UI synchronization. Tempo changes do not restart active schedulers.
2. The audio engine uses short gain ramps, a master dynamics-compressor limiter, and differentiated downstroke/upstroke timing. Guitar playback renders hammer-ons, pull-offs, slides, bends, vibrato, and palm mutes.
3. Live DSP includes median pitch stabilization, octave-jump suppression, multi-frame chord voting, room-noise RMS calibration, outlier-trimmed/debounced BPM detection, and hand-position-aware TAB capture. Raw instrument DSP flags remain intact.
4. Live AI, tuner, amp monitor, and looper cleanup stops microphone tracks, disconnects stream nodes, cancels animation/scheduler loops, and guards async permission/start races on unmount or room changes.
5. Looper overdubs support input-latency compensation, per-layer mute/volume, and undo. WAV rendering includes a decay tail and normalizes to -1 dBFS; MIDI export writes Type 1 tempo/name metadata and drums on channel 10.
6. Tests cover pitch/chord stabilization, WAV RIFF/peak normalization, and MIDI percussion/meta events.
7. Global capo (0–12), left-handed mirroring, and string-order flip persist with workspace settings. Capo-aware sounding pitches and relative fret shapes are wired through the neck, chord diagrams, TAB, Sound→TAB, scale finder, Sight Reading, Backing Studio riffs, and tuner; supported 4–8-string tunings are guarded.
8. Song Maker, TAB Studio, and the jam progression timeline support multi-step Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z history, ignoring text-editing targets. TAB Studio includes direct 0–24 fret entry, articulations, A–B bar looping, bar copy/paste, and ASCII export.
9. Song Maker supports section reorder/duplicate and repeat counts, with a print-only lead sheet containing title, key, tempo, capo, chord grid, strum pattern, and lyrics. Tuner reference A4 is adjustable from 430–450 Hz, uses a ±0.5-cent lock, and plays capo-adjusted per-string tones. Trade 4s displays a four-bar turn countdown.

## Defects found and fixed during v1.0 verification

The new automated suites caught four real defects, all fixed in code and covered by regression tests:

1. **NSDF boundary-lobe mis-pick** (`src/engine/audioDetection.ts`): segment-based peak picking selected the first positive lobe's boundary lag on pure low tones (E2 sine reported as ~1378 Hz). Peak picking now uses true local maxima only. Sub-sample refinement moved to a parabolic fit on normalized autocorrelation around the NSDF-chosen lag, removing several cents of parabolic bias — pure/multi-harmonic tones now measure within ~0.01 cents of reference (suite tolerance ±2 cents).
2. **Chromagram byte-domain smearing** (`src/engine/audioDetection.ts`): accumulating raw analyser bytes let −14 dB harmonics and sidelobe skirts pose as chord tones (C major detected as Em7). Bins are now inverted through the analyser's dB mapping to linear magnitude before accumulation; C, Am, G7, E, and Dm synthesize and detect exactly.
3. **Speed Trainer never restarted** (`src/engine/speedTrainerMath.ts`): after the first arrival at target BPM, the "just reached" condition could never fire again, so the loop counter stalled at 1/N forever. Every tick held at target now counts as a completed loop; the ramp restarts at start BPM after `interval` loops.
4. **Minor-mode CAGED skeleton offsets** (`src/engine/theory.ts`): the C-shape high-E minor third and G-shape B-string fifth were labeled with intervals their frets did not produce (off by 1–2 semitones). Fret offsets now match the claimed intervals for major and minor shapes on all tunings.

Pure-DSP and progression logic was extracted into engine modules (`src/engine/audioDetection.ts`, `src/engine/speedTrainerMath.ts`, bundle helpers in `src/engine/storage.ts`) so the Node test runner exercises the shipped code paths; UI components import the same functions.

## Audit hardening targets — all Resolved

### 1. Persistence & portable bundles — **Resolved**

- Workspace preferences persist under a versioned `localStorage` envelope (`src/engine/storage.ts`, schema v1, legacy raw arrays migrated in memory).
- `.fretlab.json` bundles (`format: 'fretlab-project'`, `version: 1`) now include the **room libraries** — saved jams (`fretlab_saved_jams`), saved songs (`fretlab_saved_songs`), and mastered keys (`fretlab_mastered_keys`) — in addition to workspace settings (key, scale, tuning, capo, handedness/flip, A4, CAGED view, progression, BPM, volume, tone). Built and parsed via `buildWorkspaceBundle` / `parseWorkspaceBundle`.
- Import validates format/version, filters library entries through the same guards as local persistence (`isSavedJam` / `isSavedSong`), and treats legacy bundles without a `libraries` section as `libraries: null` so importing an old file never wipes existing libraries.
- Round-trip serialization, schema rejection, and guard filtering are covered by `tests/exporter.test.mjs`.

### 2. Keyboard shortcut matrix — **Resolved**

The complete matrix is implemented in `src/App.tsx` (global), `src/hooks/useUndoableState.ts` (undo), `src/components/TabStudio.tsx` (grid entry), and the modal components (Esc/backdrop close), and documented 1:1 by the in-app cheat sheet (`?`, `src/components/ShortcutsCheatSheet.tsx`):

- `Ctrl/Cmd+K` command palette; `Space` play/pause; `M` metronome toggle; `T` tap tempo; `[` / `]` BPM −5/+5; `1–9,0` jump to the ten rooms; `←` / `→` previous/next progression bar; `?` shortcuts cheat sheet; `Esc` closes Stage Mode / cheat sheet / MIDI Learn.
- `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl/Cmd+Y` multi-step undo/redo in Song Maker, TAB Studio, and the jam timeline (ignored in text-editing targets).
- TAB Studio grid: type `0–24` fret entry (buffered commit), `Enter` commit, `Backspace` clear, `Esc` cancel pending entry.
- Transport keys ignore `INPUT`/`TEXTAREA`/`SELECT`/contentEditable targets.

### 3. Electron desktop hardening — **Resolved**

- `electron/main.cjs`: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and **no preload/IPC surface at all** (the renderer needs no privileged bridge — there is nothing to expose or spoof).
- Microphone permissions are allowlisted to `media`/`audioCapture` only (both `setPermissionRequestHandler` and `setPermissionCheckHandler`); everything else is denied.
- Production loads `dist/index.html` via `loadFile` (file://); dev uses `VITE_DEV_SERVER_URL`.
- **Window-state persistence**: bounds save to `userData/window-state.json` on close (skipped while minimized/maximized) and restore with minimum-size clamping on next launch; corrupt state falls back to 1400×900.
- Verified by `node --check electron/main.cjs`, the clean `npm run build` output it loads, a locally packaged `release/FretLab-Ultimate-Portable.exe` (`npm run build:exe`, exit 0), and the Windows CI job which runs typecheck/lint/tests before `build:exe` packaging.

### 4. Android (Capacitor) — **Resolved (code-verified + CI APK build)**

- `RECORD_AUDIO` (plus `MODIFY_AUDIO_SETTINGS`, `INTERNET`) is declared in `AndroidManifest.xml`.
- Runtime denial is surfaced to the user, never swallowed: Tuner, Live Sound AI, and Looper catch `getUserMedia` failures and render the error with a fallback instruction (reference-pitch pegs / retry guidance).
- Safe-area handling: `env(safe-area-inset-*)` utilities in `index.css` (`.safe-area-top/.safe-area-bottom`) and Stage Mode's inset-aware padding; 44px minimum touch targets via the `touch-target` utility.
- The Android CI job runs typecheck/lint/tests, builds the web bundle, syncs Capacitor, and assembles the debug APK on every push. A physical-device pass remains part of the standard release checklist, but no code gap is open.

### 5. CI release gates — **Resolved**

`.github/workflows/build-targets.yml` now runs `npx tsc -b --pretty false`, `npm run lint`, and `npm test` **before every target build** in all three jobs (HTML, Windows EXE, Android APK), so no artifact can ship from a red tree.

## v1.0 release summary

- **Tests:** 58 passing (8 baseline engine + 24 theory + 13 DSP + 13 exporter/MIDI/persistence/speed/MIDI-Learn).
- **Gates:** typecheck 0 errors · lint 0/0 · web build clean · single-file offline HTML clean with zero external asset leaks.
- **Open gaps:** **0**.

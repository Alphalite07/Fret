# FretLab Ultimate — Deep Repository Audit

## Verification baseline

- `npx tsc -b`: passes.
- `npm test`: 8/8 tests pass, including 4/6/7/8-string safety, pitch/chord stability, MIDI channel/meta checks, and WAV peak normalization.
- `npm run lint`: passes with 0 warnings and 0 errors.
- `npm run build`: passes.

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

## Other audit hardening targets

1. Persistence: workspace preferences and a versioned `.fretlab.json` workspace bundle persist/import/export. Saved room libraries are not yet included in portable bundles.
2. Keyboard: basic room/transport shortcuts exist, but the complete `1–9,0`, `M`, `T`, `Ctrl/Cmd+K`, and room-specific shortcut matrix is not complete.
3. Electron: microphone permissions and `file://` loading are present, but window state persistence and IPC/preload hardening should be verified with a packaged build.
4. Android: `RECORD_AUDIO` is declared. Runtime permission denial messaging and safe-area/touch-target polishing require end-to-end device verification.
5. CI: build workflows need lint, typecheck, and unit tests before every target build.

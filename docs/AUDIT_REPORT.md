# FretLab Ultimate — Deep Repository Audit

## Verification baseline

- `npx tsc -b`: passes.
- `npm test`: 7/7 tests pass, including pitch/chord stability, MIDI channel/meta checks, and WAV peak normalization.
- `npm run lint`: passes with 0 warnings and 0 errors.
- `npm run build`: passes.

## Completed audio and DSP work

1. A shared 25ms poll / 100ms lookahead scheduler drives `Backing Studio`, `TAB Studio`, `Song Maker`, `Fretboard`, and `Looper & Practice`; RAF is limited to playhead/UI synchronization. Tempo changes do not restart active schedulers.
2. The audio engine uses short gain ramps, a master dynamics-compressor limiter, and differentiated downstroke/upstroke timing. Guitar playback renders hammer-ons, pull-offs, slides, bends, vibrato, and palm mutes.
3. Live DSP includes median pitch stabilization, octave-jump suppression, multi-frame chord voting, room-noise RMS calibration, outlier-trimmed/debounced BPM detection, and hand-position-aware TAB capture. Raw instrument DSP flags remain intact.
4. Live AI, tuner, amp monitor, and looper cleanup stops microphone tracks, disconnects stream nodes, cancels animation/scheduler loops, and guards async permission/start races on unmount or room changes.
5. Looper overdubs support input-latency compensation, per-layer mute/volume, and undo. WAV rendering includes a decay tail and normalizes to -1 dBFS; MIDI export writes Type 1 tempo/name metadata and drums on channel 10.
6. Tests cover pitch/chord stabilization, WAV RIFF/peak normalization, and MIDI percussion/meta events.

## Other audit hardening targets

1. Persistence: only room-level arrays/presets are persisted. A versioned full-workspace `.fretlab.json` project bundle, portable import/export, and cross-room migration are required.
2. Undo/redo: no complete cross-room history system exists. Progression, TAB, and Song Maker edits require separate immutable history stacks.
3. Keyboard: basic room/transport shortcuts exist, but the command palette and the complete `1–9,0`, `M`, `T`, `Ctrl/Cmd+K`, and edit undo/redo shortcut matrix are not complete.
4. Tab Studio: 16/32-step editing exists, but 64-step editing, bar copy/paste, loop-region selection, and direct 0–24 keyboard entry are incomplete.
5. Song Maker: sections support core arrangement features, but drag/reorder, duplicate, and polished lead-sheet exports need stronger interaction coverage.
6. Instrument safety: tunings and many neck mappings are dynamic, but left-handed mode is not a true global setting and every room must use one shared string orientation/capo transformation.
7. Electron: microphone permissions and `file://` loading are present, but window state persistence and IPC/preload hardening should be verified with a packaged build.
8. Android: `RECORD_AUDIO` is declared. Runtime permission denial messaging and safe-area/touch-target polishing require end-to-end device verification.
9. CI: build workflows need lint, typecheck, and unit tests before every target build.

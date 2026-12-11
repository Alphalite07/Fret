import type { SongProject } from './theory';
import { mod12, parseChordSymbol } from './theory';
import { DRUM_GROOVES } from './audioEngine';

function writeVarLen(value: number): number[] {
  let v = Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
  if (v > 0x0fffffff) throw new RangeError('MIDI delta time exceeds the Standard MIDI File VLQ limit.');
  const bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return bytes;
}

function uint32BE(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function uint16BE(n: number): number[] {
  return [(n >>> 8) & 0xff, n & 0xff];
}

function trackNameMeta(name: string): number[] {
  const bytes = Array.from(new TextEncoder().encode(name));
  return [0x00, 0xff, 0x03, ...writeVarLen(bytes.length), ...bytes];
}

interface MidiNoteEvent {
  tick: number;
  duration: number;
  channel: number; // 0..15 (9 = GM drums)
  note: number;
  velocity: number;
}

function encodeTrack(events: MidiNoteEvent[], metaHeaderBytes: number[] = []): number[] {
  interface RawMsg {
    tick: number;
    data: number[];
    priority: number;
  }
  const msgs: RawMsg[] = [];

  for (const ev of events) {
    const note = Math.max(0, Math.min(127, Math.round(ev.note)));
    const vel = Math.max(1, Math.min(127, Math.round(ev.velocity)));
    const tick = Math.max(0, Math.floor(Number.isFinite(ev.tick) ? ev.tick : 0));
    const duration = Math.max(10, Math.floor(Number.isFinite(ev.duration) ? ev.duration : 10));
    msgs.push({ tick, data: [0x90 | (ev.channel & 0x0f), note, vel], priority: 1 });
    msgs.push({ tick: tick + duration, data: [0x80 | (ev.channel & 0x0f), note, 0], priority: 0 });
  }

  msgs.sort((a, b) => a.tick - b.tick || a.priority - b.priority);

  const trackBody: number[] = [...metaHeaderBytes];
  let prevTick = 0;
  for (const m of msgs) {
    const delta = Math.max(0, m.tick - prevTick);
    prevTick = m.tick;
    trackBody.push(...writeVarLen(delta), ...m.data);
  }
  // End of Track meta event
  trackBody.push(0x00, 0xff, 0x2f, 0x00);

  return [
    0x4d, 0x54, 0x72, 0x6b, // "MTrk"
    ...uint32BE(trackBody.length),
    ...trackBody,
  ];
}

/**
 * Exports a complete multi-track Standard MIDI File (.mid) for a SongProject.
 */
export function buildSongMidiBlob(song: SongProject, stringsMidi: number[]): Blob {
  const PPQ = 480;
  const bpm = Number.isFinite(song.bpm) ? Math.max(30, Math.min(300, song.bpm)) : 120;
  const microsecPerBeat = Math.min(0xffffff, Math.round(60_000_000 / bpm));

  const chordEvents: MidiNoteEvent[] = [];
  const bassEvents: MidiNoteEvent[] = [];
  const riffEvents: MidiNoteEvent[] = [];
  const drumEvents: MidiNoteEvent[] = [];

  const groove = DRUM_GROOVES.find((g) => g.id === song.grooveId) ?? DRUM_GROOVES[0];
  let cursorTick = 0;

  for (const sec of song.sections) {
    const repeats = Number.isFinite(sec.repeats) ? Math.max(1, Math.floor(sec.repeats)) : 1;
    const beatsPerChord = Number.isFinite(sec.beatsPerChord) ? Math.max(1, sec.beatsPerChord) : 4;
    for (let rep = 0; rep < repeats; rep++) {
      sec.chords.forEach((chordSym) => {
        const barTicks = Math.max(1, Math.round(beatsPerChord * PPQ));
        const parsed = parseChordSymbol(chordSym);

        if (parsed) {
          // Chords on Channel 0 (Acoustic/Clean Guitar)
          const rootMidi = 48 + mod12(parsed.rootPc);
          parsed.intervals.forEach((iv, idx) => {
            let m = rootMidi + iv;
            if (idx > 0 && m < rootMidi + 3) m += 12;
            chordEvents.push({
              tick: cursorTick + idx * 14,
              duration: barTicks - 20,
              channel: 0,
              note: m,
              velocity: sec.energy === 'low' ? 68 : sec.energy === 'high' ? 96 : 82,
            });
          });

          // Bass on Channel 1 (if not low-energy)
          if (sec.energy !== 'low') {
            const bassBase = 36 + mod12(parsed.bassPc);
            const stepsPerBar = groove.stepsPerBar;
            const stepTicks = Math.round(barTicks / stepsPerBar);
            for (let s = 0; s < stepsPerBar; s++) {
              const token = groove.bassPattern[s % groove.bassPattern.length];
              if (token !== '-') {
                const offset =
                  token === '5'
                    ? 7
                    : token === '8'
                      ? 12
                      : token === '3'
                        ? parsed.intervals.includes(3)
                          ? 3
                          : 4
                        : 0;
                bassEvents.push({
                  tick: cursorTick + s * stepTicks,
                  duration: Math.round(stepTicks * 1.3),
                  channel: 1,
                  note: bassBase + offset,
                  velocity: 92,
                });
              }
            }
          }
        }

        // Drums on GM Channel 9 (Channel 10 1-based)
        const dSteps = groove.stepsPerBar;
        const dStepTicks = Math.round(barTicks / dSteps);
        for (let s = 0; s < dSteps; s++) {
          const tick = cursorTick + s * dStepTicks;
          if (sec.energy !== 'low') {
            if (groove.kick[s] > 0) {
              drumEvents.push({ tick, duration: 120, channel: 9, note: 36, velocity: Math.round(groove.kick[s] * 110) });
            }
            if (groove.snare[s] > 0) {
              drumEvents.push({ tick, duration: 120, channel: 9, note: 38, velocity: Math.round(groove.snare[s] * 105) });
            }
          }
          if (groove.hat[s] > 0) {
            drumEvents.push({ tick, duration: 90, channel: 9, note: 42, velocity: Math.round(groove.hat[s] * 85) });
          }
        }

        cursorTick += barTicks;
      });

      // Section Riff Track (Channel 2) spread evenly across section length
      if (sec.riffSteps && sec.riffSteps.some(Boolean)) {
        const secStart = cursorTick - sec.chords.length * beatsPerChord * PPQ;
        const totalSecTicks = sec.chords.length * beatsPerChord * PPQ;
        const stepTicks = Math.round(totalSecTicks / sec.riffSteps.length);
        sec.riffSteps.forEach((step, idx) => {
          if (!step) return;
          if (!Number.isInteger(step.stringIndex) || step.stringIndex < 0 || step.stringIndex >= stringsMidi.length ||
              !Number.isFinite(step.fret) || step.fret < 0 || step.fret > 36) return;
          const midi = stringsMidi[step.stringIndex] + step.fret;
          riffEvents.push({
            tick: secStart + idx * stepTicks,
            duration: Math.max(120, Math.round(stepTicks * 0.9)),
            channel: 2,
            note: midi,
            velocity: 98,
          });
        });
      }
    }
  }

  // Tempo & Track Name meta track
  const tempoMeta = [
    ...trackNameMeta('Conductor'),
    0x00, 0xff, 0x51, 0x03,
    (microsecPerBeat >> 16) & 0xff,
    (microsecPerBeat >> 8) & 0xff,
    microsecPerBeat & 0xff,
    0x00, 0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08,
  ];

  // Program changes for Track 1 (25=Steel Guitar), Track 2 (33=Finger Bass), Track 3 (27=Clean Electric)
  const progCh0 = [0x00, 0xc0, 25];
  const progCh1 = [0x00, 0xc1, 33];
  const progCh2 = [0x00, 0xc2, 27];

  const tracks = [
    encodeTrack([], tempoMeta),
    encodeTrack(chordEvents, [...trackNameMeta('Chords'), ...progCh0]),
    encodeTrack(bassEvents, [...trackNameMeta('Bass'), ...progCh1]),
    encodeTrack(riffEvents, [...trackNameMeta('Riff'), ...progCh2]),
    encodeTrack(drumEvents, trackNameMeta('Drums - Channel 10')),
  ];

  const header = [
    0x4d, 0x54, 0x68, 0x64, // "MThd"
    ...uint32BE(6),
    ...uint16BE(1), // Format 1
    ...uint16BE(tracks.length),
    ...uint16BE(PPQ),
  ];

  const bytes = new Uint8Array([...header, ...tracks.flat()]);
  return new Blob([bytes], { type: 'audio/midi' });
}

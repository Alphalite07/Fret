export type MidiSource = 'cc' | 'note';

export type MidiActionId =
  | 'play-pause'
  | 'looper-record'
  | 'looper-overdub'
  | 'next-section'
  | 'prev-section'
  | 'tap-tempo';

export interface MidiTrigger {
  source: MidiSource;
  value: number;
}

export const MIDI_ACTION_LABELS: Record<MidiActionId, string> = {
  'play-pause': 'Play/Pause',
  'looper-record': 'Looper Record',
  'looper-overdub': 'Looper Overdub',
  'next-section': 'Next Section',
  'prev-section': 'Prev Section',
  'tap-tempo': 'Tap Tempo',
};

export interface MidiActionHandlers {
  'play-pause': () => void;
  'looper-record': () => void;
  'looper-overdub': () => void;
  'next-section': () => void;
  'prev-section': () => void;
  'tap-tempo': () => void;
}

let midiActionHandlers: MidiActionHandlers | null = null;

export function setMidiActionHandlers(handlers: MidiActionHandlers | null): void {
  midiActionHandlers = handlers;
}

export function dispatchMidiAction(action: MidiActionId): void {
  midiActionHandlers?.[action]?.();
}

interface MidiInputLike {
  id: string;
  name?: string | null;
}

interface MidiAccessLike {
  inputs: Map<string, MidiInputLike>;
}

type MidiAccessRequest = () => Promise<MidiAccessLike>;

function getMidiAccessRequest(): MidiAccessRequest | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const request = (navigator as unknown as { requestMIDIAccess?: unknown }).requestMIDIAccess;
  if (typeof request !== 'function') return undefined;
  return request.bind(navigator) as MidiAccessRequest;
}

export function isWebMidiSupported(): boolean {
  return getMidiAccessRequest() !== undefined;
}

export interface MidiInputInfo {
  id: string;
  name: string;
}

export async function requestMidiAccess(): Promise<{ inputs: MidiInputInfo[] } | null> {
  try {
    const request = getMidiAccessRequest();
    if (!request) return null;
    const access = await request();
    if (!access || !access.inputs || typeof access.inputs.forEach !== 'function') return null;
    const inputs: MidiInputInfo[] = [];
    access.inputs.forEach((input, key) => {
      const id = input?.id ?? key;
      const name = input?.name ?? id;
      inputs.push({ id, name });
    });
    return { inputs };
  } catch {
    return null;
  }
}

export function matchesMidiTrigger(ev: { data: Uint8Array }, trigger: MidiTrigger): boolean {
  const status = ev.data.length > 0 ? ev.data[0] : 0;
  if (trigger.source === 'cc') {
    return (status & 0xf0) === 0xb0 && ev.data[1] === trigger.value;
  }
  return (status & 0xf0) === 0x90 && ev.data[1] === trigger.value;
}

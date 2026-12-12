import { useEffect, useRef, useState } from 'react';
import { Plug, X } from 'lucide-react';
import {
  MIDI_ACTION_LABELS,
  dispatchMidiAction,
  isWebMidiSupported,
  requestMidiAccess,
} from '../engine/midi';
import type { MidiActionId, MidiInputInfo, MidiSource } from '../engine/midi';

interface MidiMapping {
  inputId: string;
  source: MidiSource;
  value: number;
  action: MidiActionId;
  enabled: boolean;
}

interface RawMidiInput {
  id: string;
  name?: string | null;
  onmidimessage: ((ev: { data: Uint8Array }) => void) | null;
}

interface MidiAccessLike {
  inputs: Map<string, RawMidiInput>;
}

export interface MidiLearnModalProps {
  open: boolean;
  onClose: () => void;
}

export function MidiLearnModal({ open, onClose }: MidiLearnModalProps) {
  const [inputs, setInputs] = useState<MidiInputInfo[]>([]);
  const [mappings, setMappings] = useState<MidiMapping[]>([]);
  const [connectMessage, setConnectMessage] = useState<string | null>(null);
  const rawInputsRef = useRef<Map<string, RawMidiInput>>(new Map());
  const mappingsRef = useRef<MidiMapping[]>([]);

  const createMidiMessageHandler = (inputId: string) => (ev: { data: Uint8Array }) => {
    const status = ev.data.length > 0 ? ev.data[0] : 0;
    for (const mapping of mappingsRef.current) {
      if (mapping.inputId !== inputId || !mapping.enabled) continue;
      const matches =
        mapping.source === 'cc'
          ? (status & 0xf0) === 0xb0 && ev.data[1] === mapping.value
          : (status & 0xf0) === 0x90 && ev.data[1] === mapping.value;
      if (matches) dispatchMidiAction(mapping.action);
    }
  };

  const attachMidiHandlers = () => {
    rawInputsRef.current.forEach((rawInput, inputId) => {
      rawInput.onmidimessage = createMidiMessageHandler(inputId);
    });
  };

  const updateMappings = (next: MidiMapping[]) => {
    mappingsRef.current = next;
    setMappings(next);
    attachMidiHandlers();
  };

  const upsertMapping = (inputId: string, patch: Partial<MidiMapping>) => {
    const existing = mappingsRef.current.find((mapping) => mapping.inputId === inputId);
    const nextMapping: MidiMapping = existing
      ? { ...existing, ...patch, inputId }
      : {
          inputId,
          source: patch.source ?? 'cc',
          value: patch.value ?? 0,
          action: patch.action ?? 'play-pause',
          enabled: patch.enabled ?? false,
        };
    const next = existing
      ? mappingsRef.current.map((mapping) => (mapping.inputId === inputId ? nextMapping : mapping))
      : [...mappingsRef.current, nextMapping];
    updateMappings(next);
  };

  const toggleLearn = (inputId: string) => {
    const existing = mappingsRef.current.find((mapping) => mapping.inputId === inputId);
    if (!existing) {
      upsertMapping(inputId, { enabled: true });
      return;
    }
    upsertMapping(inputId, { enabled: !existing.enabled });
  };

  const handleConnect = async () => {
    try {
      const result = await requestMidiAccess();
      if (!result) {
        setConnectMessage('Could not connect to MIDI devices.');
        return;
      }
      setInputs(result.inputs);
      result.inputs.forEach((info) => {
        rawInputsRef.current.set(info.id, info as unknown as RawMidiInput);
      });
      let access: MidiAccessLike | null = null;
      try {
        if (typeof navigator !== 'undefined') {
          const nav = navigator as unknown as {
            requestMIDIAccess?: () => Promise<MidiAccessLike>;
          };
          if (typeof nav.requestMIDIAccess === 'function') {
            access = await nav.requestMIDIAccess();
          }
        }
      } catch {
        access = null;
      }
      access?.inputs?.forEach((rawInput, key) => {
        const id = rawInput?.id ?? key;
        if (rawInput) rawInputsRef.current.set(id, rawInput);
      });
      attachMidiHandlers();
      setConnectMessage(result.inputs.length === 0 ? 'No MIDI inputs found.' : null);
    } catch {
      setConnectMessage('Could not connect to MIDI devices.');
    }
  };

  useEffect(() => {
    const rawInputs = rawInputsRef.current;
    return () => {
      rawInputs.forEach((rawInput) => {
        rawInput.onmidimessage = null;
      });
    };
  }, []);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const supported = isWebMidiSupported();

  if (!supported) {
    return (
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        onMouseDown={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="MIDI Learn"
          className="w-full max-w-sm overflow-hidden rounded-2xl border border-white/[0.1] bg-[#111115] shadow-2xl"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
            <h2 className="flex items-center gap-2 text-sm font-bold text-white">
              <Plug className="h-4 w-4 text-amber-400" />
              MIDI Learn
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-4 p-4">
            <p className="text-sm text-zinc-300">Web MIDI is not supported in this browser.</p>
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-lg border border-white/[0.1] bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  const selectClassName =
    'rounded-md border border-white/[0.1] bg-[#111115] px-2 py-1 text-xs text-zinc-200 focus:border-amber-400/50 focus:outline-none';
  const labelClassName =
    'flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-zinc-500';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="MIDI Learn"
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/[0.1] bg-[#111115] shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
          <h2 className="flex items-center gap-2 text-sm font-bold text-white">
            <Plug className="h-4 w-4 text-amber-400" />
            MIDI Learn
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-zinc-400">
              Connect a controller, then assign an Event, Action, and Value.
            </p>
            <button
              type="button"
              onClick={() => void handleConnect()}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-2 text-xs font-semibold text-black hover:bg-amber-300"
            >
              <Plug className="h-3.5 w-3.5" />
              Connect
            </button>
          </div>
          {connectMessage ? <p className="text-xs text-zinc-400">{connectMessage}</p> : null}
          {inputs.length === 0 ? (
            <p className="text-xs text-zinc-500">No MIDI inputs connected.</p>
          ) : (
            <div className="space-y-2">
              {inputs.map((input) => {
                const mapping = mappings.find((item) => item.inputId === input.id);
                return (
                  <div
                    key={input.id}
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-950/60 px-3 py-2"
                  >
                    <span
                      className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-200"
                      title={input.name || input.id}
                    >
                      {input.name || input.id}
                    </span>
                    <label className={labelClassName}>
                      Event
                      <select
                        aria-label="Event"
                        value={mapping?.source ?? 'cc'}
                        onChange={(event) =>
                          upsertMapping(input.id, { source: event.target.value as MidiSource })
                        }
                        className={selectClassName}
                      >
                        <option value="cc">CC</option>
                        <option value="note">Note</option>
                      </select>
                    </label>
                    <label className={labelClassName}>
                      Action
                      <select
                        aria-label="Action"
                        value={mapping?.action ?? 'play-pause'}
                        onChange={(event) =>
                          upsertMapping(input.id, {
                            action: event.target.value as MidiActionId,
                          })
                        }
                        className={selectClassName}
                      >
                        {(Object.entries(MIDI_ACTION_LABELS) as Array<[MidiActionId, string]>).map(
                          ([actionId, label]) => (
                            <option key={actionId} value={actionId}>
                              {label}
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                    <label className={labelClassName}>
                      Value
                      <input
                        aria-label="Value"
                        type="number"
                        min={0}
                        max={127}
                        value={mapping?.value ?? 0}
                        onChange={(event) => {
                          const rawValue = Number(event.target.value);
                          upsertMapping(input.id, {
                            value: Number.isFinite(rawValue)
                              ? Math.max(0, Math.min(127, Math.round(rawValue)))
                              : 0,
                          });
                        }}
                        className="w-16 rounded-md border border-white/[0.1] bg-[#111115] px-2 py-1 text-xs text-zinc-200 focus:border-amber-400/50 focus:outline-none"
                      />
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-zinc-300">
                      <input
                        type="checkbox"
                        checked={mapping?.enabled ?? false}
                        onChange={() => toggleLearn(input.id)}
                        className="h-3.5 w-3.5 accent-amber-400"
                      />
                      Learn
                    </label>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default MidiLearnModal;

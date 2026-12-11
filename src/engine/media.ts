export interface AudioInputResult {
  stream: MediaStream;
  rawConstraintsApplied: boolean;
}

/** Requests raw input where available and retries with browser defaults for rejected constraints. */
export async function requestAudioInput(raw = false): Promise<AudioInputResult> {
  const getUserMedia = globalThis.navigator?.mediaDevices?.getUserMedia?.bind(globalThis.navigator.mediaDevices);
  if (!getUserMedia) throw new Error('This device or browser does not provide microphone access.');

  if (!raw) return { stream: await getUserMedia({ audio: true }), rawConstraintsApplied: false };
  try {
    const stream = await getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    return { stream, rawConstraintsApplied: true };
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    if (!['OverconstrainedError', 'ConstraintNotSatisfiedError', 'NotSupportedError', 'TypeError'].includes(name)) {
      throw error;
    }
    return { stream: await getUserMedia({ audio: true }), rawConstraintsApplied: false };
  }
}

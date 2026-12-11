export const AUDIO_SCHEDULER_POLL_MS = 25;
export const AUDIO_SCHEDULER_LOOKAHEAD_SEC = 0.1;

/** Polls the audio clock for scheduling and uses RAF only for time-synced UI updates. */
export function startLookaheadScheduler(
  context: AudioContext,
  scheduleAhead: (horizon: number) => void,
  updateVisuals: (audioTime: number) => void
): () => void {
  let active = true;
  let frameId = 0;
  const pollId = window.setInterval(() => {
    if (active) scheduleAhead(context.currentTime + AUDIO_SCHEDULER_LOOKAHEAD_SEC);
  }, AUDIO_SCHEDULER_POLL_MS);
  const animate = () => {
    if (!active) return;
    updateVisuals(context.currentTime);
    frameId = requestAnimationFrame(animate);
  };
  frameId = requestAnimationFrame(animate);
  scheduleAhead(context.currentTime + AUDIO_SCHEDULER_LOOKAHEAD_SEC);
  return () => {
    active = false;
    window.clearInterval(pollId);
    cancelAnimationFrame(frameId);
  };
}


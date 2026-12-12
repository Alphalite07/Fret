export interface SpeedTrainerConfig {
  start: number;
  target: number;
  step: number;
  interval: number;
}

export interface SpeedTrainerState {
  count: number;
  completed: number;
  bpm: number;
}

export interface SpeedTrainerStepResult extends SpeedTrainerState {
  /** True when this tick first reached the target BPM. */
  justReached: boolean;
  /** True when the ramp completed `interval` loops and restarted at start BPM. */
  restarted: boolean;
}

export function clampSpeedBpm(bpm: number): number {
  return Math.min(300, Math.max(30, bpm));
}

/**
 * Pure Speed Trainer progression step: advances one loop tick.
 * BPM = start + step * count (clamped 30-300, capped at target). The tick
 * that first reaches the target — and every subsequent tick held at the
 * target — increments the completed-loop counter; completing `interval`
 * loops restarts the ramp at the start BPM.
 */
export function advanceSpeedTrainer(state: SpeedTrainerState, config: SpeedTrainerConfig): SpeedTrainerStepResult {
  const { start, target, step, interval } = config;
  const prevBpm = clampSpeedBpm(start + step * state.count);

  let nextCount = state.count + 1;
  let nextBpm = clampSpeedBpm(start + step * nextCount);
  if (nextBpm > target) nextBpm = target;

  const justReached = (prevBpm < target && nextBpm >= target) || prevBpm >= target;

  let nextCompleted = state.completed;
  let restarted = false;
  if (justReached) {
    nextCompleted = state.completed + 1;
    if (nextCompleted >= interval) {
      nextCompleted = 0;
      nextCount = 0;
      nextBpm = start;
      restarted = true;
    }
  }

  return { count: nextCount, completed: nextCompleted, bpm: nextBpm, justReached, restarted };
}

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Pause, Square, RefreshCw } from 'lucide-react';

interface SpeedTrainerProps {
  bpm: number;
  onChangeBpm: (bpm: number) => void;
  startBpm?: number;
  targetBpm?: number;
  stepBpm?: number;
  loopInterval?: number;
}

const finite = (value: number | undefined, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

export const SpeedTrainer: React.FC<SpeedTrainerProps> = ({
  bpm,
  onChangeBpm,
  startBpm: startBpmProp = 70,
  targetBpm: targetBpmProp = 100,
  stepBpm: stepBpmProp = 2,
  loopInterval: loopIntervalProp = 4,
}) => {
  const startBpm = finite(startBpmProp, 70);
  const targetBpm = finite(targetBpmProp, 100);
  const stepBpm = Math.max(finite(stepBpmProp, 2), 0.01);
  const loopInterval = Math.max(finite(loopIntervalProp, 4), 1);

  const [running, setRunning] = useState(false);
  const [loopCount, setLoopCount] = useState(0);
  const [completedLoops, setCompletedLoops] = useState(0);
  const [currentBpm, setCurrentBpm] = useState(startBpm);
  const [config, setConfig] = useState({
    start: startBpm,
    target: targetBpm,
    step: stepBpm,
    interval: loopInterval,
  });

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastBpmRef = useRef<number | null>(null);
  const countRef = useRef(0);
  const completedRef = useRef(0);
  const currentRef = useRef(startBpm);
  const rampReachedRef = useRef(false);

  const tick = useCallback(() => {
    const { start, target, step, interval } = config;
    const prevBpm = Math.min(300, Math.max(30, start + step * countRef.current));

    let nextCount = countRef.current + 1;
    let nextBpm = Math.min(300, Math.max(30, start + step * nextCount));
    if (nextBpm > target) nextBpm = target;

    const justReached = prevBpm < target && nextBpm >= target;

    let nextCompleted = completedRef.current;
    if (justReached) {
      nextCompleted = completedRef.current + 1;
      if (nextCompleted >= interval) {
        nextCompleted = 0;
        nextCount = 0;
        nextBpm = start;
      }
    }

    countRef.current = nextCount;
    completedRef.current = nextCompleted;
    currentRef.current = nextBpm;
    rampReachedRef.current = justReached;

    setLoopCount(nextCount);
    setCompletedLoops(nextCompleted);
    setCurrentBpm(nextBpm);

    if (lastBpmRef.current !== nextBpm) {
      lastBpmRef.current = nextBpm;
      onChangeBpm(nextBpm);
    }
  }, [config, onChangeBpm]);

  useEffect(() => {
    if (!running) return;
    intervalRef.current = setInterval(tick, 500);
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [running, tick]);

  const handleInput = (
    key: 'start' | 'target' | 'step' | 'interval',
    value: string,
  ) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return;
    setConfig((prev) => ({
      ...prev,
      [key]: key === 'step' ? Math.max(n, 0.01) : key === 'interval' ? Math.max(n, 1) : n,
    }));
  };

  const resetCounters = (nextStart: number) => {
    countRef.current = 0;
    completedRef.current = 0;
    currentRef.current = nextStart;
    lastBpmRef.current = nextStart;
    rampReachedRef.current = false;
    setLoopCount(0);
    setCompletedLoops(0);
    setCurrentBpm(nextStart);
  };

  const handleStart = () => setRunning((prev) => !prev);
  const handleStop = () => {
    setRunning(false);
    resetCounters(config.start);
  };

  const displayBpm = running ? currentBpm : bpm;
  const roundedBpm = Number.isFinite(displayBpm) ? Math.round(displayBpm) : 0;
  const roundedTarget = Number.isFinite(config.target) ? Math.round(config.target) : 0;

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-[#0f1014] p-5 space-y-4">
      <div className="border-b border-white/[0.07] pb-3">
        <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
          <RefreshCw className="h-4 w-4 text-amber-400" /> Speed Trainer
        </h2>
        <p className="text-xs text-zinc-400 mt-0.5">
          Progressive loop mode: ramps BPM each loop until target, then restarts.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="flex flex-col gap-1">
          <label className="text-zinc-300">Start BPM</label>
          <input
            type="number"
            min="30"
            max="300"
            value={config.start}
            onChange={(e) => handleInput('start', e.target.value)}
            className="rounded border border-white/[0.08] bg-zinc-950 text-zinc-100 px-2 py-1.5 w-20"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-zinc-300">Target BPM</label>
          <input
            type="number"
            min="30"
            max="300"
            value={config.target}
            onChange={(e) => handleInput('target', e.target.value)}
            className="rounded border border-white/[0.08] bg-zinc-950 text-zinc-100 px-2 py-1.5 w-20"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-zinc-300">Step +N BPM</label>
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={config.step}
            onChange={(e) => handleInput('step', e.target.value)}
            className="rounded border border-white/[0.08] bg-zinc-950 text-zinc-100 px-2 py-1.5 w-20"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-zinc-300">Loop every X loops</label>
          <input
            type="number"
            min="1"
            value={config.interval}
            onChange={(e) => handleInput('interval', e.target.value)}
            className="rounded border border-white/[0.08] bg-zinc-950 text-zinc-100 px-2 py-1.5 w-20"
          />
        </div>
      </div>

      <div className="rounded-xl border border-white/[0.08] bg-[#0f1014]/60 p-3 space-y-2">
        <div className="text-sm font-mono text-amber-400 flex items-center gap-3">
          <span>Current {roundedBpm} / Target {roundedTarget} BPM</span>
          <span className="ml-auto text-zinc-400">
            Pass {loopCount} &middot; Loop {completedLoops}/{config.interval}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleStart}
            className="px-3 py-1.5 rounded border border-white/[0.1] bg-zinc-900 text-zinc-300 hover:text-white"
          >
            {running ? <Pause className="h-4 w-4 mr-1.5" /> : <Play className="h-4 w-4 mr-1.5" />}
            {running ? 'Pause' : 'Start'}
          </button>
          <button
            onClick={handleStop}
            className="px-3 py-1.5 rounded border border-white/[0.1] bg-zinc-900 text-zinc-300 hover:text-white"
          >
            <Square className="h-4 w-4 mr-1.5" /> Stop
          </button>
        </div>
      </div>
    </section>
  );
};

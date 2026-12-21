import React, { useCallback, useRef } from 'react';

export interface MicGateMeterProps {
  /** Current input RMS level (linear 0..1). */
  level: number;
  /** Gate threshold in the same RMS units. */
  gate: number;
  /** Called while dragging the gate marker or using arrow keys. */
  onChangeGate?: (gate: number) => void;
  /** Full-scale RMS shown at 100% of the meter width. */
  maxLevel?: number;
  minGate?: number;
  maxGate?: number;
  calibrating?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * Visual live-noise gate meter: shows the live mic RMS level and a draggable
 * Gate Threshold marker. Used by every mic capture entry point.
 */
export const MicGateMeter: React.FC<MicGateMeterProps> = ({
  level,
  gate,
  onChangeGate,
  maxLevel = 0.2,
  minGate = 0.02,
  maxGate = 0.12,
  calibrating = false,
  disabled = false,
  className = '',
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const scaleMax = Math.max(0.05, maxLevel);
  const clampGate = useCallback(
    (value: number) => Math.max(minGate, Math.min(maxGate, Math.round(value * 1000) / 1000)),
    [minGate, maxGate],
  );
  const levelPct = Math.max(0, Math.min(100, (Math.max(0, level) / scaleMax) * 100));
  const gatePct = Math.max(0, Math.min(100, (gate / scaleMax) * 100));
  const open = level >= gate;

  const gateFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    onChangeGate?.(clampGate(frac * scaleMax));
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !onChangeGate) return;
    event.preventDefault();
    gateFromClientX(event.clientX);
    const move = (ev: PointerEvent) => gateFromClientX(ev.clientX);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className={className}>
      <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-[#64748b]">
        <span>{calibrating ? 'Calibrating room noise…' : open ? 'GATE OPEN' : 'GATE CLOSED'}</span>
        <span className="tabular-nums">
          Gate {Math.round(gate * 1000)}m · Input {Math.round(level * 1000)}m
        </span>
      </div>
      <div
        ref={trackRef}
        onPointerDown={handlePointerDown}
        className={`relative h-3 w-full select-none touch-none rounded-full border border-white/[0.07] bg-[#08090c] ${
          disabled ? 'opacity-60' : 'cursor-ew-resize'
        }`}
        title="Drag to set the Gate Threshold"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-75 ${
            open ? 'bg-[#10b981]' : 'bg-[#64748b]/70'
          }`}
          style={{ width: `${levelPct}%` }}
        />
        <div
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label="Gate Threshold"
          aria-valuemin={minGate}
          aria-valuemax={maxGate}
          aria-valuenow={gate}
          aria-valuetext={`${Math.round(gate * 1000)} milli RMS`}
          onKeyDown={(e) => {
            if (disabled || !onChangeGate) return;
            if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
              e.preventDefault();
              onChangeGate(clampGate(gate - 0.002));
            } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
              e.preventDefault();
              onChangeGate(clampGate(gate + 0.002));
            }
          }}
          className="absolute top-1/2 h-5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#f5b942] shadow-[0_0_8px_rgba(245,185,66,0.8)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#10b981] cursor-ew-resize"
          style={{ left: `${gatePct}%` }}
        />
      </div>
    </div>
  );
};

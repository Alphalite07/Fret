import { useCallback, useEffect, useId, useRef } from 'react';

interface StudioKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Double-click reset target. Defaults to the range midpoint. */
  defaultValue?: number;
  onChange: (value: number) => void;
  /** Rendered size in px (default 56). */
  size?: number;
  /** Arc accent color (default amber). */
  accent?: string;
  formatValue?: (value: number) => string;
  /** Show the text label under the knob (default true). */
  showLabel?: boolean;
}

const START_ANGLE = -135; // degrees from top, clockwise
const SWEEP = 270;

function polar(cx: number, cy: number, r: number, angleDeg: number): [number, number] {
  const rad = (angleDeg * Math.PI) / 180;
  return [cx + r * Math.sin(rad), cy - r * Math.cos(rad)];
}

function arcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const [sx, sy] = polar(cx, cy, r, startDeg);
  const [ex, ey] = polar(cx, cy, r, endDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`;
}

/**
 * Tactile VST-style rotary knob: vertical drag (mouse/touch, Shift = fine),
 * mouse-wheel fine adjustment, double-click reset, and full keyboard control
 * as an ARIA slider with a glowing amber arc indicator.
 */
export function StudioKnob({
  label,
  value,
  min,
  max,
  step,
  defaultValue,
  onChange,
  size = 56,
  accent = '#f59e0b',
  formatValue,
  showLabel = true,
}: StudioKnobProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `knob-body-${uid}`;
  const knobRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startY: number; startNorm: number; pointerId: number } | null>(null);
  const propsRef = useRef({ value, min, max, step, onChange });
  useEffect(() => {
    propsRef.current = { value, min, max, step, onChange };
  });

  const range = Math.max(1e-9, max - min);
  const normalized = Math.min(1, Math.max(0, (value - min) / range));
  const angle = START_ANGLE + normalized * SWEEP;

  const commitNormalized = useCallback(
    (norm: number) => {
      const { min: lo, max: hi, step: st, onChange: emit } = propsRef.current;
      const span = Math.max(1e-9, hi - lo);
      const clamped = Math.min(1, Math.max(0, norm));
      let next = lo + clamped * span;
      const quantum = st ?? span / 100;
      if (quantum > 0) next = Math.round(next / quantum) * quantum;
      next = Math.min(hi, Math.max(lo, Number(next.toFixed(6))));
      if (next !== propsRef.current.value) emit(next);
    },
    [],
  );

  // Mouse-wheel fine adjustment (native non-passive listener so the page
  // does not scroll while wheeling over a focused knob).
  useEffect(() => {
    const el = knobRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const { min: lo, max: hi, value: current } = propsRef.current;
      const span = Math.max(1e-9, hi - lo);
      const direction = event.deltaY < 0 ? 1 : -1;
      const fine = event.shiftKey ? 0.002 : 0.02;
      commitNormalized((current - lo) / span + direction * fine);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [commitNormalized]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = { startY: event.clientY, startNorm: normalized, pointerId: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const travel = event.shiftKey ? 900 : 160; // px of vertical drag for full range
    commitNormalized(drag.startNorm + (drag.startY - event.clientY) / travel);
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const quantum = step ?? range / 100;
    let consumed = true;
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        commitNormalized(normalized + quantum / range);
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        commitNormalized(normalized - quantum / range);
        break;
      case 'PageUp':
        commitNormalized(normalized + 0.1);
        break;
      case 'PageDown':
        commitNormalized(normalized - 0.1);
        break;
      case 'Home':
        commitNormalized(0);
        break;
      case 'End':
        commitNormalized(1);
        break;
      default:
        consumed = false;
    }
    if (consumed) event.preventDefault();
  };

  const handleDoubleClick = () => {
    const target = defaultValue ?? (min + max) / 2;
    commitNormalized((target - min) / range);
  };

  const [indX, indY] = polar(32, 32, 12.5, angle);
  const [minX, minY] = polar(32, 32, 26, START_ANGLE);
  const [maxX, maxY] = polar(32, 32, 26, START_ANGLE + SWEEP);

  return (
    <div className="flex select-none flex-col items-center gap-1">
      <div
        ref={knobRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={formatValue ? formatValue(value) : String(value)}
        title={`${label} — drag, scroll, or use arrow keys. Double-click resets.`}
        className="cursor-ns-resize touch-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
        style={{ width: size, height: size }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={handleDoubleClick}
        onKeyDown={handleKeyDown}
      >
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id={gradId} cx="35%" cy="30%" r="85%">
              <stop offset="0%" stopColor="#52525b" />
              <stop offset="55%" stopColor="#27272a" />
              <stop offset="100%" stopColor="#101012" />
            </radialGradient>
          </defs>
          <path
            d={arcPath(32, 32, 26, START_ANGLE, START_ANGLE + SWEEP)}
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          {angle > START_ANGLE && (
            <path
              d={arcPath(32, 32, 26, START_ANGLE, angle)}
              fill="none"
              stroke={accent}
              strokeWidth="3.5"
              strokeLinecap="round"
              style={{ filter: `drop-shadow(0 0 4px ${accent})` }}
            />
          )}
          <circle cx={minX} cy={minY} r="1.6" fill="#71717a" />
          <circle cx={maxX} cy={maxY} r="1.6" fill="#71717a" />
          <circle cx="32" cy="32" r="17" fill={`url(#${gradId})`} stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
          <line x1="32" y1="32" x2={indX} y2={indY} stroke="#fafafa" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      </div>
      {showLabel && (
        <span className="text-center text-[10px] font-medium leading-tight text-zinc-400">{label}</span>
      )}
    </div>
  );
}

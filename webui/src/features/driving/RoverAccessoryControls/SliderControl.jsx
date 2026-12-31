// Accessory slider dragged by touch or mouse.
import { useCallback, useMemo, useRef } from 'react';
import { triggerTouchHaptic } from '../../../lib/touchHaptics.js';
import { integerBound, clampInteger } from './accessoryControlUtils.js';

// Sliders already contain a label row and a separate track. Giving that
// two-row control the same vertical padding as a one-row button made it much
// taller than its neighbors without improving its touch target.
const SLIDER_CARD_CLASS = 'mobile-touch-control rounded-xl border-2 px-1.5 py-0.5 text-slate-50';

export default function SliderControl({ peripheralId, control, disabled, send, value: storedValue }) {
  const minimum = integerBound(control.min, 0);
  const maximum = integerBound(control.max, minimum);
  const value = Number.isInteger(storedValue)
    ? clampInteger(storedValue, minimum, maximum)
    : minimum;
  const trackRef = useRef(null);
  const pointerIdRef = useRef(null);
  const lastHapticValueRef = useRef(value);

  const valuePercent = useMemo(() => {
    if (maximum === minimum) return 50;
    return ((value - minimum) / (maximum - minimum)) * 100;
  }, [maximum, minimum, value]);

  const sendValue = useCallback((nextValue) => {
    const next = clampInteger(nextValue, minimum, maximum);
    const hapticStep = Math.max(1, Math.round((maximum - minimum) / 20));
    if (Math.abs(next - lastHapticValueRef.current) >= hapticStep) {
      triggerTouchHaptic('camera');
      lastHapticValueRef.current = next;
    }
    send(peripheralId, control.id, next);
  }, [control.id, maximum, minimum, peripheralId, send]);

  const valueFromPointer = useCallback((event) => {
    const track = trackRef.current;
    if (!track) return value;
    const bounds = track.getBoundingClientRect();
    const rawPercent = (event.clientX - bounds.left) / Math.max(1, bounds.width);
    return minimum + Math.max(0, Math.min(1, rawPercent)) * (maximum - minimum);
  }, [maximum, minimum, value]);

  const updateFromPointer = useCallback((event) => {
    sendValue(valueFromPointer(event));
  }, [sendValue, valueFromPointer]);

  const handlePointerDown = useCallback((event) => {
    if (disabled || pointerIdRef.current !== null) return;
    // This follows VerticalCameraTilt's custom pointer-capture path so a range
    // drag remains reliable while another finger is operating the drive pad.
    event.preventDefault();
    pointerIdRef.current = event.pointerId;
    lastHapticValueRef.current = value;
    trackRef.current?.setPointerCapture?.(event.pointerId);
    updateFromPointer(event);
  }, [disabled, updateFromPointer, value]);

  const handlePointerMove = useCallback((event) => {
    if (pointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    updateFromPointer(event);
  }, [updateFromPointer]);

  const handlePointerEnd = useCallback((event) => {
    if (pointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    pointerIdRef.current = null;
    trackRef.current?.releasePointerCapture?.(event.pointerId);
  }, []);

  const handleKeyDown = (event) => {
    if (disabled) return;
    let next = null;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = value - 1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = value + 1;
    if (event.key === 'Home') next = minimum;
    if (event.key === 'End') next = maximum;
    if (next == null) return;
    event.preventDefault();
    sendValue(next);
  };

  return (
    <div className={`${SLIDER_CARD_CLASS} border-emerald-300/70 bg-emerald-900 ${disabled ? 'cursor-not-allowed opacity-40' : ''}`}>
      <div className="flex items-center justify-between gap-1 text-sm font-semibold">
        <span className="min-w-0 truncate">{control.name}</span>
        <span className="shrink-0 font-mono text-emerald-100">{value}</span>
      </div>
      <div
        ref={trackRef}
        role="slider"
        aria-label={control.name}
        aria-valuemin={minimum}
        aria-valuemax={maximum}
        aria-valuenow={value}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onLostPointerCapture={(event) => {
          if (pointerIdRef.current === event.pointerId) pointerIdRef.current = null;
        }}
        onKeyDown={handleKeyDown}
        onContextMenu={(event) => event.preventDefault()}
        style={{ touchAction: 'none' }}
        className="mobile-touch-control mobile-drag-control relative mt-0.5 h-6 w-full rounded-full border border-emerald-100/80 bg-emerald-950 shadow-inner focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-200"
      >
        {/* An inset track gives the thumb room to remain entirely inside the
            card at both endpoints without browser-specific range styling. */}
        <div className="pointer-events-none absolute inset-1">
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-emerald-400"
            style={{ width: `${valuePercent}%` }}
          />
        </div>
        <div
          className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-emerald-950 bg-emerald-200 shadow-sm"
          style={{ left: `clamp(0.4375rem, ${valuePercent}%, calc(100% - 0.4375rem))` }}
        />
      </div>
    </div>
  );
}

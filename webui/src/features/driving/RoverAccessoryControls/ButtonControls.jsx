// Accessory buttons that toggle, or act only while held.
import { useCallback, useEffect, useRef } from 'react';
import { triggerTouchHaptic } from '../../../lib/touchHaptics.js';
import { CARD_CLASS, DISABLED_CLASS } from './accessoryControlUtils.js';

export function ToggleControl({ peripheralId, control, disabled, send, value }) {
  const enabled = value === true;

  const toggle = () => {
    if (disabled) return;
    send(peripheralId, control.id, !enabled);
    triggerTouchHaptic('button');
  };

  return (
    <button
      type="button"
      aria-pressed={enabled}
      disabled={disabled}
      onClick={toggle}
      className={`${CARD_CLASS} ${DISABLED_CLASS} flex min-h-12 w-full items-center justify-between gap-1 font-semibold ${enabled ? 'border-emerald-300/70 bg-emerald-800 text-emerald-50' : 'border-amber-300/70 bg-amber-900 text-amber-50'}`}
    >
      <span className="min-w-0 truncate">{control.name}</span>
      <span className="shrink-0 text-xs">{enabled ? 'On' : 'Off'}</span>
    </button>
  );
}

export function MomentaryControl({ peripheralId, control, disabled, send, value }) {
  const pressed = value === true;
  const pressedRef = useRef(false);
  const pointerIdRef = useRef(null);

  const release = useCallback(() => {
    if (!pressedRef.current) return;
    pressedRef.current = false;
    pointerIdRef.current = null;
    // Always pair a successful press with false, including cancellation,
    // permission loss, and replacement of the Accessories view.
    send(peripheralId, control.id, false);
  }, [control.id, peripheralId, send]);

  const press = useCallback(() => {
    if (disabled || pressedRef.current) return;
    pressedRef.current = true;
    send(peripheralId, control.id, true);
  }, [control.id, disabled, peripheralId, send]);

  useEffect(() => release, [release]);
  useEffect(() => {
    if (disabled) release();
  }, [disabled, release]);

  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={disabled}
      onPointerDown={(event) => {
        if (disabled || pointerIdRef.current != null) return;
        event.preventDefault();
        pointerIdRef.current = event.pointerId;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        press();
      }}
      onPointerUp={(event) => {
        if (pointerIdRef.current !== event.pointerId) return;
        release();
        triggerTouchHaptic('button');
      }}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onKeyDown={(event) => {
        if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
          event.preventDefault();
          press();
        }
      }}
      onKeyUp={(event) => {
        if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault();
          release();
          triggerTouchHaptic('button');
        }
      }}
      onContextMenu={(event) => event.preventDefault()}
      className={`${CARD_CLASS} ${DISABLED_CLASS} flex min-h-12 w-full items-center justify-center text-center font-semibold ${pressed ? 'border-fuchsia-200 bg-fuchsia-600 text-white' : 'border-fuchsia-300/70 bg-fuchsia-900 text-fuchsia-50'}`}
    >
      {control.name}
    </button>
  );
}

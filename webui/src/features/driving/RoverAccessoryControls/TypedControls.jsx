// Accessory number and text fields.
import { useRef, useState } from 'react';
import { triggerTouchHaptic } from '../../../lib/touchHaptics.js';
import { integerBound, clampInteger, CARD_CLASS, DISABLED_CLASS } from './accessoryControlUtils.js';

function trimUnicode(value, maximumLength) {
  // Array.from counts Unicode code points instead of UTF-16 code units. That
  // mirrors Go's rune-count validation for emoji and other non-BMP characters.
  return Array.from(String(value ?? '')).slice(0, maximumLength).join('');
}

// Typed values are sent once, when the user leaves the field or presses Enter,
// so a rover never receives the half-typed steps in between.
function useCommittedInput({ initialValue, normalize, disabled, send }) {
  const [value, setValue] = useState(String(initialValue));
  const lastSentRef = useRef(initialValue);

  const commit = () => {
    const next = normalize(value);
    setValue(String(next));
    if (disabled || next === lastSentRef.current) return;
    lastSentRef.current = next;
    send(next);
    triggerTouchHaptic('button');
  };

  const commitProps = {
    onBlur: commit,
    onKeyDown: (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      commit();
      event.currentTarget.blur();
    },
  };

  return { value, setValue, commitProps };
}

export function NumberControl({ peripheralId, control, disabled, send, value: storedValue }) {
  const minimum = integerBound(control.min, 0);
  const maximum = integerBound(control.max, minimum);
  const initialValue = Number.isInteger(storedValue)
    ? clampInteger(storedValue, minimum, maximum)
    : minimum;
  const { value, setValue, commitProps } = useCommittedInput({
    initialValue,
    normalize: (next) => clampInteger(next, minimum, maximum),
    disabled,
    send: (next) => send(peripheralId, control.id, next),
  });

  return (
    <label className={`${CARD_CLASS} flex min-h-12 items-center gap-1 border-indigo-300/70 bg-indigo-900`}>
      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{control.name}</span>
      <input
        type="number"
        inputMode="numeric"
        min={minimum}
        max={maximum}
        step="1"
        value={value}
        disabled={disabled}
        aria-label={`${control.name}, ${minimum} to ${maximum}`}
        onChange={(event) => setValue(event.target.value)}
        {...commitProps}
        className={`mobile-touch-control h-9 w-[45%] min-w-16 rounded-lg border border-indigo-200/70 bg-indigo-950 px-1.5 text-right text-base text-white outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-200 ${DISABLED_CLASS}`}
      />
    </label>
  );
}

export function TextControl({ peripheralId, control, disabled, send, value: storedValue }) {
  const maximumLength = Math.max(1, integerBound(control.maxLength, 1));
  const initialValue = typeof storedValue === 'string'
    ? trimUnicode(storedValue, maximumLength)
    : '';
  const { value, setValue, commitProps } = useCommittedInput({
    initialValue,
    normalize: (next) => trimUnicode(next, maximumLength),
    disabled,
    send: (next) => send(peripheralId, control.id, next),
  });

  return (
    <label className={`${CARD_CLASS} flex min-h-12 items-center gap-1 border-sky-300/70 bg-sky-900`}>
      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{control.name}</span>
      <input
        type="text"
        value={value}
        disabled={disabled}
        aria-label={`${control.name}, maximum ${maximumLength} characters`}
        onChange={(event) => setValue(trimUnicode(event.target.value, maximumLength))}
        {...commitProps}
        className={`mobile-touch-control h-9 w-[55%] min-w-20 rounded-lg border border-sky-200/70 bg-sky-950 px-1.5 text-base text-white outline-hidden focus-visible:ring-2 focus-visible:ring-sky-200 ${DISABLED_CLASS}`}
      />
    </label>
  );
}

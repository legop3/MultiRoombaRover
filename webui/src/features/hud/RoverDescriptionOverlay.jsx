import { useState } from 'react';
import { useSessionSelector } from '../../core/session/SessionContext.jsx';

const DISMISS_AFTER_INPUT_MS = 3000;
const FADE_MS = 400;

export default function RoverDescriptionOverlay({ mobileHud = false, controlIntentAt = 0 }) {
  const roverId = useSessionSelector((state) => state.session?.assignment?.roverId ?? null);
  // Read the assignment inside this selector instead of using roverId from above. Selectors only
  // rerun on session updates, so a captured id would still be the previous rover's after a switch.
  const description = useSessionSelector((state) => {
    const assignedId = state.session?.assignment?.roverId;
    const rover = state.session?.roster?.find((entry) => String(entry.id) === String(assignedId));
    return rover?.description || null;
  });

  if (!roverId || !description) return null;

  // The key gives every rover a new box, so no dismissal state survives a switch.
  return (
    <DescriptionBox
      key={roverId}
      description={description}
      mobileHud={mobileHud}
      controlIntentAt={controlIntentAt}
    />
  );
}

function DescriptionBox({ description, mobileHud, controlIntentAt }) {
  // The last input time carries over between rovers, so only input made after this box
  // appeared counts. CSS then runs the whole countdown and fade without any timers.
  const [initialIntentAt] = useState(controlIntentAt);
  const dismissing = controlIntentAt > initialIntentAt;

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-50 flex h-1/3 items-center justify-center">
      <div
        className={`surface relative overflow-hidden max-w-[60%] border border-slate-400 bg-neutral-900 px-2 py-1 text-center font-semibold leading-tight text-slate-100 shadow-xl ${
          mobileHud ? 'text-[1rem]' : 'text-[1.5rem]'
        }`}
        style={{
          opacity: dismissing ? 0 : 1,
          // The delay holds the box fully visible until the bar has emptied.
          transition: `opacity ${FADE_MS}ms ease ${DISMISS_AFTER_INPUT_MS}ms`,
        }}
      >
        <p>{description}</p>
        <div
          className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-slate-100"
          style={{
            transform: `scaleX(${dismissing ? 0 : 1})`,
            transition: `transform ${DISMISS_AFTER_INPUT_MS}ms linear`,
          }}
        />
      </div>
    </div>
  );
}

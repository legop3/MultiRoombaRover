// Stable Actions Hook
// Purpose: Gives a set of functions identities that never change while always running their newest version.
import { useLayoutEffect, useRef, useState } from 'react';

/*
  Public action functions keep stable identities. Each wrapper reads the current
  implementation at call time, so consumers can depend on actions without
  re-rendering just because the implementation now closes over a new state slice,
  pipeline object, or settings value.
*/
export default function useStableActions(implementations) {
  const implementationsRef = useRef(implementations);
  useLayoutEffect(() => {
    implementationsRef.current = implementations;
  });
  const [stableActions] = useState(() =>
    Object.fromEntries(
      Object.keys(implementations).map((name) => [
        name,
        (...args) => implementationsRef.current[name](...args),
      ]),
    ),
  );
  return stableActions;
}

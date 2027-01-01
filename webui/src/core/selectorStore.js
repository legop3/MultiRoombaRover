// Selector Store
// Purpose: Small external store whose subscribers only re-render when the value they select changes.
// Scope: Shared by the session and control providers, whose state changes too often to live in React context directly.
import { useEffect, useRef, useState } from 'react';

export function createSelectorStore(initialState) {
  let state = initialState;
  const subscribers = new Set();

  return {
    getState: () => state,

    // Accepts a partial object to merge, or an updater that returns the whole
    // next state. Returning the previous state skips every subscriber.
    setState(update) {
      const next = typeof update === 'function' ? update(state) : { ...state, ...update };
      if (next === state) return;
      state = next;
      subscribers.forEach((subscriber) => {
        const selected = subscriber.selector(next);
        if (subscriber.equalityFn(subscriber.current, selected)) return;
        subscriber.current = selected;
        subscriber.listener(selected);
      });
    },

    subscribe(selector, listener, equalityFn = Object.is) {
      const subscriber = { selector, listener, equalityFn, current: selector(state) };
      subscribers.add(subscriber);
      return () => {
        subscribers.delete(subscriber);
      };
    },
  };
}

export function useStoreSelector(store, selector, equalityFn = Object.is) {
  const selectorRef = useRef(selector);
  const equalityRef = useRef(equalityFn);
  const [selected, setSelected] = useState(() => selector(store.getState()));

  useEffect(() => {
    // Selectors are usually passed inline. Refreshing these refs after commit
    // lets the subscription use the newest pair without being torn down and
    // rebuilt on every render.
    selectorRef.current = selector;
    equalityRef.current = equalityFn;
  });

  useEffect(() => {
    // The store may have changed between this component's render and its effect.
    setSelected((prev) => {
      const next = selectorRef.current(store.getState());
      return equalityRef.current(prev, next) ? prev : next;
    });

    return store.subscribe(
      (state) => selectorRef.current(state),
      (next) => setSelected((prev) => (equalityRef.current(prev, next) ? prev : next)),
      (a, b) => equalityRef.current(a, b),
    );
  }, [store]);

  return selected;
}

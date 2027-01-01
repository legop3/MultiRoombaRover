// Telemetry Store
// Purpose: Holds the newest telemetry of every rover and tells each subscriber only about the
// fields it selected. Plain JavaScript, so sensor traffic never goes through React state.
const EMPTY_FRAME = null;
const DEFAULT_VISUAL_THROTTLE_MS = 250;

export function createTelemetryStore() {
  let frames = {};
  let timer = null;
  let allPending = false;
  let visualPolicy = { mobile: false, spectator: false };
  const allSubscribers = new Set();
  const selectorSubscribers = new Map();
  const pendingRovers = new Set();

  // The policy is published by the app from the session role and its computed
  // layout, so telemetry does not inspect paths or the viewport on its own.
  const defaultVisualThrottleMs = () => (
    visualPolicy.spectator || visualPolicy.mobile ? DEFAULT_VISUAL_THROTTLE_MS : 0
  );

  const throttleMsForEntry = (entry) => (
    Number.isFinite(entry.throttleMs) ? entry.throttleMs : defaultVisualThrottleMs()
  );

  const evaluateSelectorEntries = (roverId, entries) => {
    const frame = frames[roverId] ?? EMPTY_FRAME;
    entries.forEach((entry) => {
      const nextValue = entry.selector(frame);
      if (entry.equalityFn(entry.currentValue, nextValue)) return;
      entry.currentValue = nextValue;
      entry.listener(nextValue);
    });
  };

  const notifyRawSelectors = (roverId) => {
    const entries = selectorSubscribers.get(roverId);
    if (!entries) return;
    evaluateSelectorEntries(
      roverId,
      [...entries].filter((entry) => entry.mode !== 'visual'),
    );
  };

  const flushVisualSelectors = () => {
    timer = null;
    const roverIds = [...pendingRovers];
    pendingRovers.clear();
    roverIds.forEach((roverId) => {
      const entries = selectorSubscribers.get(roverId);
      if (!entries) return;
      evaluateSelectorEntries(
        roverId,
        [...entries].filter((entry) => entry.mode === 'visual' && throttleMsForEntry(entry) > 0),
      );
    });
    if (allPending) {
      allPending = false;
      allSubscribers.forEach((listener) => listener());
    }
  };

  const notifyVisualSelectors = (roverId) => {
    const entries = selectorSubscribers.get(roverId);
    if (!entries) return;
    const visualEntries = [...entries].filter((entry) => entry.mode === 'visual');
    const immediateEntries = visualEntries.filter((entry) => throttleMsForEntry(entry) <= 0);
    const throttledEntries = visualEntries.filter((entry) => throttleMsForEntry(entry) > 0);

    // Desktop visual subscriptions still benefit from field-level selectors, but
    // they do not need cadence throttling. Evaluate those entries immediately so
    // desktop dashboards keep the same responsiveness they had before this change.
    if (immediateEntries.length) {
      evaluateSelectorEntries(roverId, immediateEntries);
    }
    if (!throttledEntries.length) return;

    pendingRovers.add(roverId);
    if (timer) return;

    const delay = throttledEntries.reduce(
      (lowest, entry) => Math.min(lowest, throttleMsForEntry(entry)),
      DEFAULT_VISUAL_THROTTLE_MS,
    );
    timer = setTimeout(flushVisualSelectors, delay);
  };

  const notifyVisualAll = () => {
    const throttleMs = defaultVisualThrottleMs();
    if (throttleMs <= 0) {
      allSubscribers.forEach((listener) => listener());
      return;
    }
    allPending = true;
    if (timer) return;
    timer = setTimeout(flushVisualSelectors, throttleMs);
  };

  // Whole-map readers compare the frames object by identity, so every update replaces it.
  const updateFrame = (roverId, patch) => {
    if (!roverId) return;
    frames = { ...frames, [roverId]: { ...frames[roverId], roverId, ...patch } };
    notifyRawSelectors(roverId);
    notifyVisualSelectors(roverId);
    notifyVisualAll();
  };

  return {
    updateFrame,
    getFrames: () => frames,
    getFrame: (roverId) => frames[roverId] ?? EMPTY_FRAME,
    cancelPendingUpdates: () => {
      clearTimeout(timer);
      timer = null;
    },
    subscribeAllVisual: (listener) => {
      allSubscribers.add(listener);
      return () => {
        allSubscribers.delete(listener);
      };
    },
    setVisualPolicy: (policy = {}) => {
      visualPolicy = { ...visualPolicy, ...policy };
    },
    subscribeSelector: (roverId, selector, listener, equalityFn = Object.is, options = {}) => {
      if (!roverId || typeof selector !== 'function') return () => {};
      let listeners = selectorSubscribers.get(roverId);
      if (!listeners) {
        listeners = new Set();
        selectorSubscribers.set(roverId, listeners);
      }

      const mode = options.mode === 'visual' ? 'visual' : 'raw';
      const throttleMs =
        mode === 'visual' && Number.isFinite(options.throttleMs)
          ? Math.max(0, options.throttleMs)
          : null;
      const entry = {
        selector,
        listener,
        equalityFn,
        mode,
        throttleMs,
        // The current value is stored with the subscription so selector
        // equality is checked before React is notified. This keeps unrelated
        // sensor fields from invalidating components that do not read them.
        currentValue: selector(frames[roverId] ?? EMPTY_FRAME),
      };
      listeners.add(entry);

      // React renders before effects subscribe. A sensor frame can therefore
      // arrive after the hook's render-time read but before this entry exists.
      // Publish the exact snapshot used to initialize the subscription so the
      // component cannot remain stuck on that stale render-time value until a
      // selected field changes again. Registering first is important: any
      // frame arriving after this point will also notify the listener normally.
      listener(entry.currentValue);
      return () => {
        const current = selectorSubscribers.get(roverId);
        if (!current) return;
        current.delete(entry);
        if (!current.size) {
          selectorSubscribers.delete(roverId);
        }
      };
    },
  };
}

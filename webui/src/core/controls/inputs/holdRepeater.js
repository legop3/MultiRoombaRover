// Hold Repeater
// Purpose: Repeats a step while a key is held. The step returns the delay before the next one,
// or null once nothing is held any more.
export function createHoldRepeater(step) {
  let timer = null;
  const tick = () => {
    const delay = step();
    timer = delay === null ? null : setTimeout(tick, delay);
  };
  return {
    start() {
      if (timer === null) timer = setTimeout(tick, 0);
    },
    stop() {
      clearTimeout(timer);
      timer = null;
    },
  };
}

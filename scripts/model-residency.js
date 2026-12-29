// Retain short hides for instant recovery; release expensive models only after
// sustained suspension. A visible paused character must keep its frozen frame.
export function createModelResidency({sleep, wake, park, delay = 30000, setTimer = setTimeout, clearTimer = clearTimeout}) {
  let timer = null, hidden = false, dueling = false, sleeping = false, disposed = false;
  function cancelEviction() {
    if (timer !== null) clearTimer(timer);
    timer = null;
  }
  function evict() {
    timer = null;
    if (disposed || !hidden || dueling || sleeping) return;
    sleeping = true;
    sleep();
  }
  return {
    get sleeping() { return sleeping; },
    setHidden(value, inDuel = false) {
      if (disposed) return;
      hidden = Boolean(value);
      dueling = hidden && inDuel;
      // A normal match can last longer than the idle eviction delay. Its own
      // bounded lifetime ends on exit, including timeout and renderer failure.
      if (dueling) {
        cancelEviction();
        if (!sleeping) park?.(true);
      } else if (hidden) {
        if (timer === null && !sleeping) timer = setTimer(evict, delay);
      } else {
        cancelEviction();
        if (sleeping) {
          sleeping = false;
          wake();
        } else park?.(false);
      }
    },
    dispose() { disposed = true; cancelEviction(); }
  };
}

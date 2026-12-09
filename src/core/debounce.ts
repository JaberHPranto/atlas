/** A trailing debounce with `flush` (run now if pending) and `cancel`. */
export function debounce<A extends unknown[]>(
  fn: (...args: A) => void,
  waitMs: number
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: A | undefined;

  const run = () => {
    timer = undefined;
    if (pending) {
      const args = pending;
      pending = undefined;
      fn(...args);
    }
  };

  const debounced = (...args: A) => {
    pending = args;
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(run, waitMs);
  };
  debounced.flush = () => {
    if (timer) {
      clearTimeout(timer);
    }
    run();
  };
  debounced.cancel = () => {
    if (timer) {
      clearTimeout(timer);
    }
    timer = undefined;
    pending = undefined;
  };
  return debounced;
}

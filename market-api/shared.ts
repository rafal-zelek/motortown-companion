const failureMs = 5000;

/** One upstream sample for all readers: parallel ones wait for the same load, later ones get its result while it is fresh. A failure is repeated for five seconds. */
export function shared<T>(load: () => Promise<T>, fresh: (value: T, ageMs: number) => boolean) {
  let last: {value: T} | {error: unknown} | undefined;
  let at = 0;
  let pending: Promise<T> | undefined;
  return async () => {
    const age = Date.now() - at;
    if (last && "value" in last && fresh(last.value, age)) return last.value;
    if (last && "error" in last && age < failureMs) throw last.error;
    pending ??= load().then(value => {
      last = {value};
      return value;
    }, error => {
      last = {error};
      throw error;
    }).finally(() => {
      at = Date.now();
      pending = undefined;
    });
    return pending;
  };
}

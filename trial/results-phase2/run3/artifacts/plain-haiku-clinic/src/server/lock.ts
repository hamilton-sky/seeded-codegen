// Runs booking and move work one at a time, so two requests cannot both pass the
// double-booking check for the same slot.
let tail: Promise<unknown> = Promise.resolve();

export function serialized<T>(task: () => Promise<T>): Promise<T> {
  const run = tail.then(task);
  tail = run.catch(() => undefined);
  return run;
}

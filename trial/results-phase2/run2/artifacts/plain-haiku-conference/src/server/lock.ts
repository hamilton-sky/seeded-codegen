// Runs writes one at a time, so two requests cannot both pass a clash check
// and then both insert. Reads do not need it.
let tail: Promise<void> = Promise.resolve();

export function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = tail.then(task);
  tail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

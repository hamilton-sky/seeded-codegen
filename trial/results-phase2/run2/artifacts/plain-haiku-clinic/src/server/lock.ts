// Every write runs one at a time, so the overlap checks and the insert or update that follows them
// cannot interleave with another request's.
let tail: Promise<unknown> = Promise.resolve();

export function serialized<T>(task: () => Promise<T>): Promise<T> {
  const run = tail.then(task, task);
  tail = run.catch(() => undefined);
  return run;
}

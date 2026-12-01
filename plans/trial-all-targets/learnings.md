# Learnings: trial-all-targets

Things a fresh worker would otherwise waste time rediscovering: a command that works, a
trap, a quirk of the environment. Append one or two lines, newest last, tagged with your
ticket number. Never edit or delete another line. Keep it short; a human prunes it.

- (plan) `tsc` never deletes outputs whose source is gone: after a rename (src/stepper-ext.test.ts became
  src/stepper-mjs.test.ts) a stale `dist/stepper-ext.test.js` still ran under `node --test "dist/**/*.test.js"`.
  After renaming or removing a test, `rm -rf dist` and rebuild.

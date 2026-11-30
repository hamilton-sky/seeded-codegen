# Acceptance: run the bar end to end and confirm v2 still works

Type: task
Status: open
Blocked by: 06, 07
Test first: no
Level: 1

Run the map's bar and the compatibility checks on a clean build. Change no files; if something fails,
record what and where in the Answer and stop, so the plan can send the owning ticket back.

1. `npm run accept:backend` → five target lines and `27 passed, 0 failed`, exit 0. Every generation passed
   the CLI's strict `tsc` step (the CLI exits 3 otherwise, and the script counts it as failed).
2. v2 is untouched and still builds an app: `node dist/http/build.js examples/http/todos.spec.json <tmp>`
   prints `ok: 1 resources`, and `git diff --quiet HEAD -- src/http trial/run-seeded.mjs` exits 0.
3. v1 still passes: `npm run gate` exits 0.
4. The unit tests pass: `npm run build && node --test "dist/**/*.test.js"`.

## Not in this ticket

- Fixing anything — failures go back to the ticket that owns the file.
- The plan's acceptance tests under `plans/backend-generator/acceptance/` — the conductor runs them.

## Done when

- `npm run accept:backend` prints `27 passed, 0 failed` and exits 0.
- The v2 CLI prints `ok: 1 resources` for the todos spec, and `src/http` and `trial/run-seeded.mjs` are unchanged.
- `npm run gate` and the unit tests exit 0.

```check
# The conductor runs this block before review.
$ npm run accept:backend
prints 27 passed, 0 failed
needs network
$ npm run build --silent && node dist/http/build.js examples/http/todos.spec.json "$(mktemp -d)"
prints ok: 1 resources
$ git diff --quiet HEAD -- src/http trial/run-seeded.mjs
exit 0
$ npm run gate
exit 0
$ npm run build --silent && node --test "dist/**/*.test.js"
exit 0
```

## Reference

- map.md § Destination (the bar)
- spec.md § Goal and the bar, § Migration and compatibility

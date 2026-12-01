# Learnings: escape-hatches

Things a fresh worker would otherwise waste time rediscovering: a command that works, a
trap, a quirk of the environment. Append one or two lines, newest last, tagged with your
ticket number. Never edit or delete another line. Keep it short; a human prunes it.

- (02) Never name a local `exports` in `src/**/*.ts`: the project compiles to CommonJS and it shadows the module object (`Cannot access 'exports' before initialization` at run time, tsc says nothing).
- (02) A `Test first` commit counts only if every non-plan path in it, and in its whole diff from base, matches `*.test.*`/`tests/`: keep test data as `*.test.json`, never under `src/fixtures/`.
- (03) `build.js` now refuses (exit 4) to regenerate into a folder from before this feature (no `.codegen-manifest.json`): use a fresh outDir; `npm run accept:regen` takes ~40 s with the network.
- (03) A hand-written hook may declare fewer parameters than its signature; never render a direct `custom.<hook>(a, b)` call (TS2554) — bind to the typed local first.
- (03) In regen tests, `snapshot()` uses statSync and throws on a dangling symlink in the folder: snapshot around it (per entry, or the outside folder) instead.
- (04) A hook bound as `(row: typeof row, ...) = custom.h` is TS2502 (the parameter names itself): generating `src/fixtures/hooks.spec.json` gates exit 3 at 8914d98; a gate that fails before `vite build` leaves no UI bundle, so every stepper UI step then fails at open.
- (04) `node trial/stepper.mjs run --sandbox <app> <workflow>` needs the app generated with a passing gate (vite build happens after tsc); the hooks fixture run takes ~1-2 min.
- (05) The generated tests sample every non-unique boolean as `true`: a custom hook keyed on a boolean must account for test rows having it set (inventory resets `archived` in `beforeCreate`). `node trial/accept-ui.mjs inventory` runs one target in ~1 min.
- (06) The full acceptance suite takes ~7 min; the happy path alone (`node --test plans/escape-hatches/acceptance/happy_path.test.mjs`) ~1 min. A generated-test gate failure shows inside the CLI's error text, not as a top-level `not ok`.

# Add npm run accept:backend and document the new generator

Type: task
Status: open
Blocked by: 01, 02, 05
Test first: no
Level: 2
Acceptance: npm run build --silent && node --test plans/backend-generator/acceptance/story_6_prove_the_backend_against_the_trial_in_one_command.test.mjs
Touches: trial/accept-backend.mjs, package.json, README.md

One command for Phase 1's done-when (spec.md § Story 6). It is glue proven by running it, so it has no
test of its own (`Test first: no`).

- `trial/accept-backend.mjs` (new): reads every `targets/*/target.json` (from ticket 02), or only the
  targets named on the command line (an unknown name prints the known ones and exits 1). For each target,
  in name order: remove and recreate `out/accept-backend/<target>/` (`out/` is git-ignored), run
  `node dist/backend/build.js <spec> out/accept-backend/<target>/app`; on a non-zero exit print the CLI's
  output, count the target as failed and go on. Otherwise run
  `node --test --test-reporter=tap <acceptance>` with `APP_DIR` set, parse `# pass N` and `# fail N` as
  `trial/run-seeded.mjs` does, and print `<target>: <N> passed, <M> failed`. End with `<P> passed, <F> failed`
  and exit 1 if any generation or test failed (a failed generation counts its acceptance file's tests as
  not passed), else 0. No model call.
- `package.json`: add the script `"accept:backend": "npm run build && node trial/accept-backend.mjs"`.
  Leave `build`, `gate` and the dependencies as they are.
- `README.md`: a short "v3 backend (`src/backend/`)" section after the v2 section: what it generates,
  `node dist/backend/build.js <spec.json> <outDir>` with its exit codes, `npm run accept:backend`, and links
  to `docs/adapter-manifest.md` and `targets/README.md` (both new, tickets 01 and 02). Update the "What we are building next" line only if
  it would now mislead.

## Not in this ticket

- Running the full bar and checking v2 still works — ticket 08.
- Wiring more targets — later phases add `target.json` files; the script picks them up unchanged.

## Done when

- `node trial/accept-backend.mjs todo` (after `npm run build`) prints `todo: 6 passed, 0 failed` and `6 passed, 0 failed`, and exits 0.
- `node trial/accept-backend.mjs nosuch` exits 1 and names the known targets.
- `package.json` has the `accept:backend` script, and `README.md` links to `docs/adapter-manifest.md` and `targets/README.md` (new in tickets 01 and 02).

```check
# The conductor runs this block before review.
$ npm run build --silent && node trial/accept-backend.mjs todo
prints todo: 6 passed, 0 failed
needs network
$ node trial/accept-backend.mjs nosuch
exit nonzero
prints todo
$ node -e 'const p=require("./package.json");if(!p.scripts["accept:backend"])process.exit(1);console.log("script ok")'
prints script ok
$ grep -c -E "adapter-manifest.md|targets/README.md" README.md
exit 0
```

## Reference

- spec.md § Story 6, § Interfaces (accept script)
- `trial/run-seeded.mjs` (read-only): the build-then-acceptance loop and the TAP parsing to copy
- `targets/README.md`, `targets/*/target.json` (new in ticket 02)

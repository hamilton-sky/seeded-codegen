# Learnings: solid-refactor

Things a fresh worker would otherwise waste time rediscovering: a command that works, a
trap, a quirk of the environment. Append one or two lines, newest last, tagged with your
ticket number. Never edit or delete another line. Keep it short; a human prunes it.

- (01) Local `main` here is stale (2f2d769) while `origin/main` (0e6b345) is what this branch merged: `git merge-base HEAD main` alone gives the wrong base. compare-generated.mjs picks the later branch point; the acceptance helpers' `branchPoint()` does not.
- (01) `grep -v test` also drops `render-tests.ts`, `render-tests-rules.ts` and `render-pytest.ts`; filter with `grep -v '\.test\.ts'`.
- (03) `[...].map(describe)` passes the index as `describe`'s new `targets` argument: wrap it (`(p) => describe(p)`). The pipeline tests hand gates a recording `GateRunner`; the Python gate's version probe goes through it too, so answer `stdout: "3.13\n"`.
- (05) `src/backend/targets.test.ts` fails on any CommonJS cycle reachable from `build.js`, `src/http/` included. A new `src/http/` module that `spec.ts` imports must not import `spec.ts` at run time; hand it `spec.ts`'s declarations as arguments. Keep the `export type FieldType` ... `const fieldSchema` span of `spec.ts` byte-identical: `trial/phase4/run-seeded.mjs` pastes it into the model's prompt.
- (05) `npm install --save-dev` rewrites `package.json`'s one-line `scripts` object over many lines. Put the original line back, or the diff touches `scripts`.
- (04) Only 4 of the 10 `targets/*/` folders have a `spec.json`; guard a directory walk with `existsSync`. `--noUnusedLocals` is not in tsconfig: `npx tsc -p tsconfig.json --noEmit --noUnusedLocals` finds imports a move left behind.
- (06) ci.yml runs on `pull_request` and pushes to `main` only: a pushed branch with no PR has no Actions run to read. Run the six accept scripts one at a time (each starts with `npm run build` into the same `dist/`).
- (08) `gh pr view` is refused here (GraphQL 403); read PR and CI state over REST: `gh api repos/hamilton-sky/seeded-codegen/actions/runs?branch=feature/solid-refactor`, then `.../actions/runs/<id>/jobs`.

# Learnings: solid-refactor

Things a fresh worker would otherwise waste time rediscovering: a command that works, a
trap, a quirk of the environment. Append one or two lines, newest last, tagged with your
ticket number. Never edit or delete another line. Keep it short; a human prunes it.

- (01) Local `main` here is stale (2f2d769) while `origin/main` (0e6b345) is what this branch merged: `git merge-base HEAD main` alone gives the wrong base. compare-generated.mjs picks the later branch point; the acceptance helpers' `branchPoint()` does not.
- (01) `grep -v test` also drops `render-tests.ts`, `render-tests-rules.ts` and `render-pytest.ts`; filter with `grep -v '\.test\.ts'`.

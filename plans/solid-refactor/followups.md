# Follow-ups: solid-refactor

What the run left for later: minor findings of passing reviews, the findings a level 2 ticket passed with after 2 review rounds, and Done when checks this host could not pass. Each is a candidate for a cleanup ticket.

## 03-backend-targets-capabilities-and-build-pipeline (left for later)

- 1. minor /home/claude/seeded-codegen/src/backend/python/render.ts: `renderPythonBackend` hard-codes `[TYPESCRIPT_TARGET, PYTHON_CAPABILITIES]` as the list it picks a suggested backend from, and imports the TypeScript target to do it. The Python backend now names the other backend, and its suggestion can drift from `validate`'s if the order of `TARGETS` changes. What to change: let the caller pass the targets in (default to the current pair), or add a comment saying the line exists only for direct callers and must match `TARGETS`. (single review)
- 2. minor /home/claude/seeded-codegen/src/backend/pipeline.ts `parseArgs`: without `--backend`, it returns `DEFAULT_TARGET` even when the `targets` it was given do not include that target. What to change: use the given registry's first entry or `DEFAULT_TARGET` deliberately, and document which one. (single review)
- 3. minor /home/claude/seeded-codegen/src/model/features.test.ts: `existsSync` also counts a `spec.json` that is a directory, where `statSync().isFile()` did not. What to change: keep the `isFile()` check. (single review)

## feature review (left for later)

- 1. minor PR #23 description (ticket 06): the body lists the README/docs refresh and "103 of 103 cases"; the branch changes only the module map, and the compare now runs 105. Edit the PR body. (feature review)
- 2. minor src/web/render.ts, src/backend/typescript-web-host.ts (ticket 04): the TypeScript host copies a hard-coded pair from web-runtime/server/; a new file there would be silently left out. Copy every .ts there, or add a test that every web-runtime file is emitted by renderUi or a host. (feature review)
- 3. minor src/backend/build.ts (ticket 03): a non-step error now goes through main().catch -> console.error, exit 1; stderr differs from Node's uncaught-exception output. Note it, or rethrow. (feature review)

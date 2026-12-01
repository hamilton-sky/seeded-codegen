# Follow-ups: escape-hatches

What the run left for later: minor findings of passing reviews, the findings a level 2 ticket passed with after 2 review rounds, and Done when checks this host could not pass. Each is a candidate for a cleanup ticket.

## 02-hooks-and-actions-on-the-server (left for later)

- 1. minor src/backend/build.ts: stub write checks existsSync then writes with flag wx; a dangling symlink or a race makes the write throw a raw stack trace. Catch EEXIST and skip or report it. (single review)
- 2. minor src/backend/render-express.ts: beforeUpdate checks the loaded row, then the write runs separately with no transaction; say so in the beforeUpdate stub comment. (single review)

## 03-safe-regeneration (left for later)

- 1. minor src/backend/regen.ts (applyRegen final writeManifest): outside the try/catch; if it throws (e.g. EEXIST from a leftover temp file) files are written but the manifest is not, the message does not say so, and the next run refuses the new files. Move it inside the recovery path and remove the temp file on a failed rename. (single review)
- 2. minor src/backend/regen.ts (put): writeFileSync writes through a hard link; refuse nlink > 1 or write temp + rename. (single review)
- 3. minor src/backend/regen.ts (customFilesOnDisk): readdir errors other than ENOENT/ENOTDIR escape as a raw stack trace; return a refusal or catch in build.ts. (single review)
- 4. minor src/backend/regen.ts (applyRegen): reads .codegen-keep a second time; carry the keep set from planRegen in the plan. (single review)

## 05-inventory-archive-and-the-bar (from the architect's answer)

- 1. spec.md § Risks says the inventory hook refuses only counters on archived items, "which the generated tests never create". Wrong: `src/backend/render-tests.ts` `sampleValue` samples a non-unique boolean as `true`, so every generated test item would be archived; the inventory spec therefore declares a `beforeCreate` that resets `archived` to `false`. Correct the sentence.
- 2. Possible later ticket: make a boolean with a `default` sample its default in the generated tests (moves golden hashes for specs with defaulted booleans, so it needs its own ticket and a spec change); inventory's `beforeCreate` could then go.

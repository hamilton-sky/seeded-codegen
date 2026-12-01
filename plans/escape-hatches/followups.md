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

## 05-inventory-archive-and-the-bar (left for later)

- 1. minor targets/inventory/custom/src/server/item.custom.ts: an archived item's quantity can still change with PATCH /items/:id {"quantity": N}; follows the spec ("Nothing else is refused") but sits oddly with "retired stock stays as it was". Put to the product owner as a follow-up. (single review)
- 2. minor targets/inventory/custom/src/server/item.custom.ts (via generated item-router.ts): race between the archive check and the counter write (no transaction, by design in ticket 02). Follow-up: let counter routes carry a hook-supplied guard or a transaction. (single review)
- 3. minor trial/accept-ui.mjs: cpSync copies symlinks inside custom/ as symlinks; the generator then refuses them with only a failed generation. Refuse symlinks in custom/ in readTarget with a clear message. (single review)
- 4. minor trial/accept-ui.mjs: edited header comment lines run past the file's width; re-wrap. (single review)
- 5. minor (from the author's For later tickets, architect-requested): spec.md § Risks wrongly says the generated tests never create archived items; they sample every non-unique boolean as true, hence inventory's beforeCreate. Possible later ticket: make a boolean with a default sample its default in the generated tests. (single review)

## feature review (left for later)

- 1. minor plans/escape-hatches/followups.md (ticket 06): entry 5 under 05 proposes defaulted-boolean sampling, which 06 already did; inventory's beforeCreate hook is no longer needed for the gate. Mark entry 5 done by 06; keeping beforeCreate is the product owner's call. (feature review)
- 2. minor src/web/stepper-site/resource_actions.py (ticket 04): CustomAction reads alert_text once after wait_for_action on the expect_error path, which can race React disabling the button. Poll for the alert (pom._until(pom.alert_text) or DetailPage.wait_for_alert()) and use wait_for_values(stop_on_alert=True) before the alert check on the values path. (feature review)

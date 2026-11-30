# Write the stepper workflows for the five targets from their requests only

Type: task
Status: open
Blocked by: —
Test first: no
Level: 1
Touches: targets/todo/workflows/, targets/books/workflows/, targets/contacts/workflows/, targets/inventory/workflows/, targets/blog/workflows/, targets/README.md

The "what" of the acceptance (spec.md § Story 5): stepper JSON workflows that judge each generated app
against what the person asked for. **Read only `targets/<t>/requests.md` and spec.md § Interfaces** (the
generic `<t>_` actions and the `http_` actions). Do not open `examples/http/*.spec.json`, `src/`, the trial's
acceptance files or any generated app: a workflow that knows the spec checks the spec, not the request.
`Test first: no`: these are tests; ticket 06 runs them against the generated apps.

- One or more files per target in `targets/<t>/workflows/`, named `<t>_<what>.json`, with `"domain":
  "web"`. Together they cover every bullet of the target's `requests.md` that a person can see or that the
  API answers: create, list, look up, change, delete; required and blank fields (`expect_error` on the form);
  uniqueness (409 shown in the UI, then `http_assert_status` on a duplicate POST); filters (books by author,
  blog published); sort and pages (contacts: `<t>_open_list` with `page`, `http_assert_json` on
  `items.0.name` and `total`, a page size over 100 is 400); immutable SKU and the stock floor (inventory:
  `<t>_counter` with `expect_error`, then `http_assert_json` shows the quantity unchanged); refs, the
  author's posts and the restricted delete (blog).
- Mix in every workflow: do things in the UI, then check the API agrees (`http_request` +
  `http_assert_status` / `http_assert_json`), and at least once the other way round (create over HTTP, see
  it in the UI). Use the ids that `<t>_create` stores (`store_id_as`) or `http_store` keeps.
- Each workflow starts from an empty app (ticket 06 restarts the app per workflow) and uses its own values.
- No selectors (`css`, `xpath`, `element`), no `when`, no engine-level steps that could be `skipped`:
  every step must act.
- `targets/README.md`: keep every subfolder listed and `target.json` with exactly `spec` and `acceptance`
  (the Phase 1 acceptance tests read both); say that wired targets now also have `workflows/` (stepper, written from the request)
  and that `npm run accept:ui` runs them (added in ticket 06).

## Not in this ticket

- Running them — ticket 06 (`npm run accept:ui`).
- The generated smoke workflow, which is written from the spec — ticket 04.
- Workflows for booking, realworld and sky-brain-ids — later phases.

## Done when

- Every wired target has at least one workflow; each is valid JSON with a `steps` array, uses at least one
  `<t>_` step and at least one `http_` step, and holds no `css`, `xpath`, `element` or `when` key: the
  check below prints `workflows ok`.
- A reader can map every bullet of each `requests.md` to a step (reviewer judgement).

```check
# The conductor runs this block before review.
$ node -e 'const fs=require("fs");let n=0;for(const t of ["todo","books","contacts","inventory","blog"]){const d="targets/"+t+"/workflows";const fl=fs.readdirSync(d).filter(f=>f.endsWith(".json"));if(!fl.length)throw new Error(t+": no workflows");let web=0,http=0;for(const f of fl){const w=JSON.parse(fs.readFileSync(d+"/"+f,"utf8"));if(!Array.isArray(w.steps)||!w.steps.length)throw new Error(f+": no steps");if(/"(css|xpath|element|when)"\s*:/.test(JSON.stringify(w)))throw new Error(f+": selector or when");for(const s of w.steps){if(String(s.action).startsWith(t+"_"))web++;if(String(s.action).startsWith("http_"))http++;}n++}if(!web||!http)throw new Error(t+": needs web and http steps")}console.log("workflows ok: "+n)'
prints workflows ok
```

## Reference

- `targets/<t>/requests.md` for todo, books, contacts, inventory, blog (the only source)
- spec.md § Interfaces (generated site actions, http actions), § Story 5
- `/home/claude/playwright-stepper-framework/stepper/sites/db/workflows/db_web_mixed.json` (workflow shape, read-only)

## Answer

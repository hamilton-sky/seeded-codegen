# Write the stepper workflows for the five targets from their requests only

Type: task
Status: resolved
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

Work started at `b84f3c85386ad1cb82621d216475d834aa85b22d`.

**Built**

- `targets/todo/workflows/todo_lifecycle.json` (42 steps), `targets/books/workflows/books_catalog.json` (46),
  `targets/contacts/workflows/contacts_address_book.json` (67, 19 of them bulk `http_request` creates),
  `targets/inventory/workflows/inventory_stock.json` (46), `targets/blog/workflows/blog_authors_posts.json` (62).
  Each has `"domain": "web"`, starts from an empty app, uses its own values, and mixes `<t>_` UI steps with
  `http_` checks both ways (UI then API in every workflow; created over HTTP then seen in the UI in every one).
- `targets/README.md`: wired targets now also have `workflows/`, written from the request; `npm run accept:ui`
  runs them (ticket 06). The subfolder table and `target.json` (`spec`, `acceptance`) are unchanged.

**Proof**

- The check block: `node -e '...'` (as in Done when) → `workflows ok: 5`, exit 0.
- Request bullets to steps (for the reviewer):
  - todo: title required / not blank (`todo_create` blank with `expect_error`, then the list is empty over HTTP;
    POST without title → 400; edit to a blank title refused); not completed unless said (UI detail `No`, API
    `completed` false, also for a todo POSTed over HTTP); id the server picked (GET by the stored id, `id`
    equals it); see all and look up (list in UI and API, `todo_open_detail`); replace both (UI edit, API
    agrees; PUT with only `title` → 400 and the title is kept); delete (UI, gone from the list, API 404 with
    `error`).
  - books: all fields required, price a number 0 or more (UI blank title and -1 refused; API without price and
    with -0.5 → 400); unique ISBN (UI duplicate refused, API duplicate → 409; edit to a taken ISBN refused and
    the ISBN kept); list all (UI rows, API length 3); by one author named exactly (UI filter, other author's
    book absent; API `?author=` exact → 2, inexact → 0); look up, change (UI edit, API agrees), delete (API 404).
  - contacts: name required not blank, email that looks like one (UI refusals; API `carol@example` and a
    missing name → 400); phone optional (one with, one without); add, look up, delete (UI, API 404, total
    drops); sorted A to Z ignoring case (`items.0.name` = `alice Wong` before `Bob Stone`); pages: default 20
    (`items` length 20, `total` 21), skip (`limit=5&offset=2`, `limit=20&offset=20`), never more than 100
    (`limit=101` → 400, `limit=100` → all 21), bad limit / skip (`limit=-1`, `offset=1.5` → 400); UI page 2
    shows the 21st name, page 1 does not.
  - inventory: SKU and name required, quantity whole and 0 or more, starts at 0 (UI refusals for blank SKU,
    blank name, -1 and 1.5; detail and API show 0); duplicate SKU (UI refused, API 409); add, list, look up,
    change name and quantity (UI edit, API agrees), delete (API 404); SKU never changes (PATCH `sku` → 400,
    SKU kept); adjust up and down by whole numbers (`inventory_counter` +5, -4, -11 to exactly 0, API agrees);
    below 0 refused, quantity unchanged (`expect_error`, then `http_assert_json` quantity 11).
  - blog: author name required (UI refusal); add, list, look up, delete authors; post title, body and author
    required (three UI refusals); not published unless said (UI `No`, API false); author must exist (API
    POST with an unknown author → 400); add, look up, change parts (UI title only, rest unchanged; PATCH
    `published` only, title kept), delete posts; all posts or only published (UI filter `Published: Yes`,
    API `?published=true` → 1); one author's posts (Ada's page lists both; API `/authors/<id>/posts` → 2,
    an author with none → 0, unknown author → 404); restricted delete (UI delete with `expect_error`, API
    DELETE → 409, author still 200; after her posts are deleted the delete passes and she is 404; an author
    who never had posts deletes with 204).
  - General rules: every 404 and 400 checked carries `error` (`http_assert_json ... exists: true`).

**Decisions**

- Values in UI steps use the request's words as labels (`Title`, `ISBN`, `SKU`, `Published`, `Author`); the site
  matches labels and names case-insensitively (spec.md § Interfaces). JSON keys over HTTP are the request's
  words in lower case (`isbn`, `sku`, `price`, `quantity`, `completed`, `published`).
- Status codes the request does not spell out follow the HTTP conventions the `http_` checks already use:
  201 for a create, 204 for a delete, 200 for a read or change.
- One workflow per target: each covers all of its request in one fresh app, which keeps the ids it stores in reach.

**Shortcuts taken**

- Not covered by a step: inventory's "an adjustment that isn't a whole number is bad input". The UI's counter
  action takes whole numbers only and the request does not name the adjustment's URL, so checking it over HTTP
  would mean reading the spec. Upgrade: if the requests ever name the endpoint, add a `http_request` with
  `2.5`.
- Names the request does not give, and where they come from: the post's author key over HTTP (`authorId`,
  in `http_assert_json` and in the unknown-author POST) is spec.md § Decisions' own example ("`authorId` →
  Author"); the nested list path `/authors/<id>/posts` and the edit methods (`PUT` to replace a todo,
  `PATCH` to change an item or post part) follow "replace" and "change parts" in the requests. I wrote ticket
  04 before this one and had seen the blog and inventory specs there; nothing here was looked up for this ticket.
- Not run here (ticket 06 runs them); a step a request implies but the generated app answers differently will
  show up there first.

**For later tickets**

- Ticket 06: the workflows sit outside `stepper/sites/`, so the stepper writes their screenshots to
  `stepper/sites/shared/artifacts/screenshots/` (gitignored in the stepper). `contacts_address_book` needs 21
  contacts for page 2, created over HTTP. Every step is meant to act: none has `when`, and `expect_error`
  steps pass only when the error shows.

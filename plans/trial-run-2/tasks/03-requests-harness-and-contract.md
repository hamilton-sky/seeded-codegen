# Name everything in the requests, judge liveness on the API, and fix the UI contract

Type: task
Status: open
Blocked by: —
Test first: yes
Level: 2
Acceptance: npm run build --silent && node --test plans/trial-run-2/acceptance/story_1_requests_harness_and_contract_fixed_after_run_1.test.mjs
Touches: src/phase4-requests.test.ts, src/acceptance-harness.test.ts, targets/todo/requests.md, targets/books/requests.md, targets/contacts/requests.md, targets/inventory/requests.md, targets/blog/requests.md, trial/acceptance/harness.mjs, trial/acceptance/01-todos.test.mjs, trial/acceptance/02-books.test.mjs, trial/acceptance/03-contacts.test.mjs, trial/acceptance/04-inventory.test.mjs, trial/acceptance/05-blog.test.mjs, trial/phase4/UI-CONTRACT.md, src/phase4-docs.test.ts

This ticket builds spec.md § Story 1: run 1's fixes 1 to 3 (`trial/REPORT-phase4.md`, "What the numbers
leave out" 1, 3, 4 and 5).

- `src/phase4-requests.test.ts` (new). For every wired target, read its acceptance file (from
  `target.json`) and its `workflows/*.json`, and collect:
  - every JSON body key sent: object literals passed to `app.call(...)`, and `http_request`'s `json`
    keys;
  - every field read: `.body.<name>` and `x.<name>` inside array callbacks in the acceptance file
    (array and string members such as `length`, `some`, `every` and `map` excluded), and the non-numeric
    segments of `http_assert_json`/`http_store` `path`;
  - every query parameter name;
  - every literal path segment (ids and `{{...}}` excluded);
  - every asserted status: `.status, NNN` in the acceptance file, and `http_assert_status.expected`.

  Fail, naming the target, the file and the name, unless `requests.md` has each field and query
  parameter in backticks (`` `delta` ``), each path segment as `/<segment>`, and each status as a whole
  number. Read everything at test time: hard-code no target, field or status. Also test the extraction on
  a small inline sample, so a regex that finds nothing cannot pass vacuously.
- Rewrite the five `requests.md` until that test passes. Keep the user's voice and each rule as it was,
  and add the names. Add the general rule that a delete answers 204 with no body.
  - inventory says: adjust is `POST /items/<id>/adjust` with `` `delta` ``, archive is
    `POST /items/<id>/archive`, and an item has `` `archived` ``.
  - Do not change what any acceptance file or workflow checks.
- `trial/acceptance/harness.mjs` `startApp(dir, readyPath)`: wait as spec.md § Interfaces (Acceptance
  harness) says, with `redirect: "manual"`. Report the last answer (status, `Location`, `redirect loop`)
  or the connection error.
  - Each of `01`–`05-*.test.mjs` passes its first list path (`/todos`, `/books`, `/contacts`, `/items`,
    `/authors`). No other line changes.
  - `src/acceptance-harness.test.ts` (new) starts tiny stand-in apps (a folder with a `package.json`
    whose `start` runs a node server) and checks three cases. It shortens the 60 s wait with an
    environment variable only the tests set.
    - An app whose `/` redirects to itself but whose `/things` answers 200 starts.
    - A `/things` that redirects to itself fails with `GET /things: redirect loop`.
    - An app that never listens fails, naming the path.
- `trial/phase4/UI-CONTRACT.md`:
  - Replace the counter example with a neutral one (for example `score` with the input `points` gives
    `Score points`), and the `adjust` button example with the same one.
  - Add that moving between pages stays in the page: the router's navigation or a link the app
    intercepts, never a full page load (`window.location.assign`, `location.href = ...`). The page
    objects poll the page across a move, and a reload destroys that context.
  - Add that panel-frame-ui ships light token values only. The app supplies the dark values in a
    stylesheet under `:root[data-theme="dark"]`, overriding the same custom properties. Read their names
    from `web-runtime/web/theme.css` and name them generically, never a target.
- `src/phase4-docs.test.ts`: a new test reads every wired target's reference spec (`spec.json`, else
  `target.json`'s `spec`) and fails when the contract has one of its counter actions, counter inputs or
  custom action names as inline code. Names read at test time.

## Not in this ticket

- The three new targets' requests and acceptance files: tickets 06 to 08, which this test then holds.
- Any stepper or workflow change: ticket 01. This ticket only reads `targets/*/workflows/`.
- `HOUSE-STACK.md`: unchanged.

## Done when

- The unit tests pass, the new requests, harness and docs tests included.
- Removing `` `delta` `` from `targets/inventory/requests.md` makes `node --test dist/phase4-requests.test.js`
  fail naming `delta`. The reviewer checks this with a scratch copy.
- `npm run accept:backend --silent` still prints `passed, 0 failed`, with the acceptance files' new
  `startApp` calls.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node --test dist/phase4-requests.test.js dist/acceptance-harness.test.js dist/phase4-docs.test.js
prints # fail 0
$ npm run accept:backend --silent
prints passed, 0 failed
needs the network
```

## Reference

- spec.md § Story 1, § Interfaces (Acceptance harness), § Edge cases (ticket 03 rows)
- `trial/REPORT-phase4.md` (read-only): Results bullets on inventory and contacts, What the numbers leave
  out 1, 3, 4 and 5
- `plans/trial-all-targets/followups.md` § feature review item 1
- `web-runtime/web/theme.css` (read-only)

## Answer

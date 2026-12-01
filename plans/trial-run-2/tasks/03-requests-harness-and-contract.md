# Name everything in the requests, judge liveness on the API, and fix the UI contract

Type: task
Status: resolved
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

Work started at b0c7ea7996d754587b026d99a42e0d97dfa892da. Test-only commit: 4c0cd70.

**Built**

- `src/phase4-requests.test.ts` (new): per wired target, reads `target.json`'s acceptance file and
  `workflows/*.json` and collects body keys sent (`app.call(...)` object literals, nested and shorthand
  included; `http_request` `json` keys at any depth), fields read (`.body.<name>`, `x.<name>` inside an
  array callback `(x) => ...`, non-numeric parts of `http_assert_json`/`http_store` `path`), query
  parameter names, literal path segments (even positions of `/<path>/<id>/<action>`, no `${...}`/`{{...}}`)
  and statuses (`.status, NNN`, `http_assert_status.expected`). Fails with one line per missing name:
  `<target>: requests.md does not name field \`delta\` in backticks (used in <files>)`. Two sample tests
  pin the extraction and the message; each target also fails if the extraction found no field, segment or
  status.
- `src/acceptance-harness.test.ts` (new): five cases against stand-in apps run through `npm start`, each
  in a child `node --input-type=module` that imports the harness; `TRIAL_HARNESS_START_MS` (2 s / 20 s)
  shortens the wait.
- `src/phase4-docs.test.ts`: new test "UI-CONTRACT.md writes no target's counter action, counter input or
  custom action as code" (inline code spans and fenced blocks, names from each reference spec).
- `trial/acceptance/harness.mjs`: `startApp(dir, readyPath)` refuses a missing or relative `readyPath`,
  polls `GET <readyPath>` with `redirect: "manual"` until 2xx, and on timeout stops the app and throws
  `app did not start in <s>s: GET <readyPath>: <last>` + `\n` + the app's log. `<last>` is
  `redirect loop (302 to /todos)`, `302 to /login`, `302 with no Location`, `answered 503`, or the
  connection error (`connect ECONNREFUSED ...`).
- `trial/acceptance/01`–`05-*.test.mjs`: only the `startApp(APP_DIR, '/<list>')` line.
- `targets/{todo,books,contacts,inventory,blog}/requests.md`: every name in backticks, the routes `/todos`
  etc., statuses 201/200 in a general rule, `error` named, "A delete that succeeds answers 204 with no
  body." Inventory: `POST /items/<id>/adjust` with `delta`, `POST /items/<id>/archive`, `archived`.
  Contacts: `limit`, `offset`, a page's `items` and `total`.
- `trial/phase4/UI-CONTRACT.md`: counter example `score`/`points` (`Score points`, **Score**); a paragraph
  under "Where the browser lands" on in-page moves (no `window.location.assign(...)` / `location.href = ...`);
  a Theme paragraph on light-only tokens and the dark values under `:root[data-theme="dark"]`, naming the 15
  `--pf-*` properties from `web-runtime/web/theme.css`, plus a short CSS example.

**Proof**

- Unit tests: `npm run build --silent && node --test dist/phase4-requests.test.js dist/acceptance-harness.test.js dist/phase4-docs.test.js`
  printed `# pass 20`, `# fail 0` (second check-block command). At the test-only commit the same files failed
  for the right reasons: 5 targets missing names (`delta`, `/adjust`, statuses...), the contract's `adjust`,
  and the harness cases timing out / no `readyPath` refusal. The whole Test command (first check-block
  command): left to the conductor's gate.
- `delta`: in a scratch copy (dist, targets, trial) with `` `delta` `` replaced by `delta` in
  `targets/inventory/requests.md`, `node --test dist/phase4-requests.test.js` exited 1 with
  `inventory: requests.md does not name field \`delta\` in backticks (used in targets/inventory/workflows/inventory_archive.json, trial/acceptance/04-inventory.test.mjs)`.
- `npm run accept:backend --silent` printed `blog: 5`, `books: 6`, `contacts: 5`, `inventory: 5`,
  `todo: 6 passed, 0 failed` and last `27 passed, 0 failed`.
- Also run: the story 1 acceptance file, `# pass 18`, `# fail 0`.

**Decisions**

- Path segments in id position are skipped by position (even segments only), as the acceptance file's
  test does: `/todos/nope` and `/items/nope/adjust` use literal ids.
- A probe cut short by the deadline keeps the previous answer (each probe gets at least 1 s), so the
  error reports the last real answer, not "aborted due to timeout". Found by the redirect-loop test.
- On timeout the harness kills the app's process group before throwing; the old code left it running.
- The timeout message gives the real wait (`60s` by default; `2s` under the tests' variable).
- `delta` is named once in inventory's requests (no `{ "delta": ... }` example), so removing
  `` `delta` `` alone fails the test.
- The docs test checks fenced blocks as well as inline spans, as the acceptance test does.
- `named()` for statuses: a whole number not inside another number (`201`, `(409)`, `201.` at a sentence
  end all count).

**Shortcuts taken**

- The acceptance-file extraction is a small hand scanner (quotes, brackets, top-level commas), not a JS
  parser. It handles the shapes the five files use; a body built outside `app.call(...)` (books' `book()`
  defaults) or a multi-parameter callback (`(a, b) =>`) is not seen. Worth a parser (acorn) if a target's
  acceptance file starts hiding names that way; the per-target "found no field/segment/status" guard
  catches only a total miss.
- Template literals holding a backtick inside `${...}` would confuse the scanner. None do.

**For later tickets**

- 06–08: `phase4-requests.test.js` holds the new targets as soon as they have `target.json` and
  `workflows/`: name every body key, read field, query parameter, `/<segment>` (in backticks) and asserted
  status in `requests.md`. A field read only via a variable that is not `.body.` or an array-callback
  parameter is not collected. `phase4-docs.test.js` will fail if UI-CONTRACT.md writes one of their action
  names (`cancel`, `place`, `close`, `reopen`) as code; it does not today. Their acceptance files must call
  `startApp(APP_DIR, '/<first list>')`.
- The contract test in `phase4-docs.test.ts` that bans target names now also bans the words `booking`,
  `orders`, `projects` in UI-CONTRACT.md and HOUSE-STACK.md once those targets are wired.

# Wire the orders target

Type: task
Status: resolved
Blocked by: 06
Test first: no
Level: 2
Acceptance: npm run build --silent && node --test plans/trial-run-2/acceptance/story_7_orders_target.test.mjs
Touches: targets/orders/, trial/acceptance/07-orders.test.mjs, targets/README.md

This ticket builds spec.md § Story 7, following the pattern ticket 06 set for booking (blocked by 06 for
it, and for `accept-backend.mjs` copying `custom/`). `Test first: no`, for the reason ticket 06 gives.

- `targets/orders/requests.md` (new): the rules of spec.md § Interfaces (orders) and the common rules, in
  the user's voice, with every name in the form the requests test needs.
- `trial/acceptance/07-orders.test.mjs` (new): from `requests.md` alone, starting with
  `startApp(APP_DIR, '/products')`. One `test` per rule:
  - product validation, and patch;
  - order defaults (a `draft` order with `total` 0; `status` and `total` ignored on create);
  - line validation, and lines only on a draft;
  - the nested list, and 404s;
  - place:
    - empty refused;
    - short stock refused with nothing changed (several lines, one short);
    - success subtracts stock and computes `total`;
    - placing twice is 409;
  - cancel:
    - a placed order gives the stock back;
    - a draft order is cancelled;
    - a cancelled order is 409;
  - a product on a line cannot be deleted;
  - deletes answer 204.
- `targets/orders/spec.json` (new): `Product`, `Order` and `OrderLine` at `/products`, `/orders` and
  `/order-lines`. The two refs are restrict, `orderId` has `nestedList`. Hooks on `Order` and `OrderLine`
  as needed, and the actions `place` and `cancel` on `Order`.
- `targets/orders/custom/src/server/*.custom.ts`:
  - server-set fields;
  - draft-only lines;
  - `place`: check every line's stock first, then write each product, then the order. Since ticket 06's part 3,
    an action runs in one transaction with `ctx.db` as that transaction, so a throw after a write undoes it and two
    concurrent places cannot both pass the stock check. Still check every line before any write: the 409 path then
    writes nothing to undo;
  - `cancel`.
- `targets/orders/target.json` and `targets/orders/workflows/orders_stock.json` (both new), built with the book's
  blocks and validated with `trial/stepper.mjs validate`:
  - in the UI: add a product with stock, an order and a line, and click Place;
  - over HTTP: stock went down and `total` is right;
  - a second order that wants more than is left answers 409 on place;
  - Cancel in the UI gives the stock back (checked over HTTP).
- `targets/README.md`: add orders to the table as wired.

## Not in this ticket

- `accept-backend.mjs`: ticket 06 already made it copy `custom/`.
- A `lines` array in the order body: rejected (spec.md § Decisions, order lines).

## Done when

- The unit tests pass, the requests test with orders wired included.
- `node trial/accept-backend.mjs orders` prints `orders: <N> passed, 0 failed`.
- `node trial/stepper.mjs validate --spec targets/orders/spec.json --name orders targets/orders/workflows/orders_stock.json`
  prints `1 valid, 0 invalid`.
- `node trial/accept-ui.mjs orders` prints `orders: 1 workflows passed, 0 failed`.
- Every orders rule in spec.md § Interfaces has a test (the reviewer checks by reading).

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node trial/accept-backend.mjs orders
prints passed, 0 failed
needs the network
$ npm run build --silent && node trial/stepper.mjs validate --spec targets/orders/spec.json --name orders targets/orders/workflows/orders_stock.json
prints 1 valid, 0 invalid
needs the stepper checkout on main 491814f or later and /home/claude/.stepper-venv
$ npm run build --silent && node trial/accept-ui.mjs orders
prints 1 workflows passed, 0 failed
needs the network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
```

## Reference

- spec.md § Story 7, § Interfaces (common and orders), § Decisions (order lines)
- `targets/booking/` once ticket 06 has built it: the pattern

## Answer

Work started at fb1302db8a45e1342ec220bde83acad4c656ee7c. `Test first: no`, so one commit (code, acceptance file,
ticket, map, learnings).

**Built**

- `targets/orders/requests.md` (new): spec.md § Interfaces (orders) and the common rules in the user's voice. Every
  name the checks use is in backticks, paths as `/products`, `/orders`, `/order-lines`, `POST /orders/<id>/place`,
  `POST /orders/<id>/cancel`, `GET /orders/<id>/order-lines`.
- `targets/orders/spec.json` (new): `Product` (`name`; `price` integer min 0, required; `stock` integer min 0 default
  0; create/list/get/update/delete), `Order` (`customer`; `status` string default `draft`; `total` integer min 0
  default 0; create/list/get; `beforeCreate`; actions `place` and `cancel`), `OrderLine` at `/order-lines`
  (`quantity` integer min 1; refs `orderId` → Order restrict + `nestedList`, `productId` → Product restrict;
  create/list/get/delete; `beforeCreate`, `beforeDelete`).
- `targets/orders/target.json` (new): `{"spec": "targets/orders/spec.json", "acceptance": "trial/acceptance/07-orders.test.mjs"}`.
- `targets/orders/custom/src/server/order.custom.ts` (new): `beforeCreate` forces `draft` and 0; `place` refuses a
  non-draft (409) and a line-less order (409), sums each product's quantity over the lines, reads every product and
  refuses a short one (409) before any write, then writes each product's stock, then the order (`placed`, total at
  the current prices); `cancel` refuses a cancelled order (409), gives a placed order's quantities back
  (`stock + q` in SQL), then sets `cancelled`. Every query goes through `ctx.db`.
- `targets/orders/custom/src/server/order-line.custom.ts` (new): `beforeCreate` reads the order through `ctx.db`:
  none is 400, not draft is 409; `beforeDelete` refuses a line whose order is not draft (409).
- `targets/orders/workflows/orders_stock.json` (new, 33 steps, UI:/API:): in the UI add a product (stock 5, price
  250), an order and a line of 2, click Place (detail shows `placed`, total 500); over HTTP stock 3 and total 500; a
  second order over HTTP wanting 4 is 409 on place with an `error`, stock still 3, still draft; Cancel in the UI;
  over HTTP stock back to 5 and the order cancelled; the second order now places (total 1000, stock 1).
- `trial/acceptance/07-orders.test.mjs` (new, 14 tests, from requests.md, `startApp(APP_DIR, '/products')`).
- `targets/README.md`: `orders` in the table as wired ("Yes: phase 4 run 2"), the paragraph under the table names its
  spec, `custom/` and acceptance file, and "How to run them" lists it with booking for the `custom/` copy.

**Proof** (all run after the last code edit)

- The unit tests, the requests test with orders wired included: `npm run build --silent && node --test
  dist/phase4-requests.test.js dist/phase4-docs.test.js` gave `# tests 17`, `# pass 17`, `# fail 0`, including
  `✔ targets/orders/requests.md names every field, query parameter, path segment and status its checks use`.
  `dist/phase4-driver.test.js dist/phase4-judge.test.js dist/phase4-plain.test.js dist/phase4-seeded.test.js`:
  114/114. The whole Test command: left to the conductor's gate.
- `node trial/accept-backend.mjs orders`: `orders: 14 passed, 0 failed` then `14 passed, 0 failed`, exit 0. Against
  the app built with the generator's stubs instead of `custom/`, the same file gives 3 pass, 11 fail (the product,
  nested-list and delete tests are the generator's own behaviour), so the tests do reach the custom rules.
- `node trial/stepper.mjs validate --spec targets/orders/spec.json --name orders targets/orders/workflows/orders_stock.json`:
  `orders_stock: valid`, `1 valid, 0 invalid`, exit 0.
- `node trial/accept-ui.mjs orders`: `orders_stock: passed`, `orders: 1 workflows passed, 0 failed, 30 screenshots`,
  exit 0.
- Extra: `node --test plans/trial-run-2/acceptance/story_7_orders_target.test.mjs`: `# tests 17`, `# pass 17`,
  `# fail 0`.
- Every orders rule of spec.md § Interfaces has a test in `07-orders.test.mjs` (for the reviewer to check by reading):
  - product `name`/`price`/`stock` rules, add, list, look up, `PATCH` any of them: test 1 (`product: ...`);
  - a product on any order line cannot be deleted (409), draft or cancelled order: test 13;
  - order `customer` required, starts `draft` with `total` 0 whatever the body sends, add/list/look up: test 2;
  - line `orderId`/`productId` existing (400), `quantity` whole ≥ 1 (400), add only while draft (409 on placed and
    cancelled), delete only while draft (409): test 3;
  - `GET /orders/<id>/order-lines` (404 unknown), `GET /order-lines/<id>`, 404s: test 4;
  - place: no line is 409 (also after its only line was deleted): test 5; one product short over several lines is
    409 and nothing changes (stocks, status, total), then places once stock is raised: test 6; success subtracts
    stock, `total` = Σ quantity × price at that moment (a PATCHed price), status `placed`: test 7; placing twice is
    409: test 8; two concurrent places for stock covering one: one 200, one 409, stock taken once: test 9;
  - cancel: placed gives stock back (two products, one over two lines): test 10; draft is cancelled, no stock moves:
    test 11; cancelled is 409, no stock back twice: test 12;
  - common rules: `error` body on every 400/409, 201, 200, 204 with no body (line and product): test 14, and 404s in
    tests 1, 2, 4, 14.

**Decisions**

- `Order.status` is a plain string with default `draft`, not `values`: with `values` a create body carrying
  `status: "bogus"` would be a 400, while requests.md says a sent `status` is ignored. The hook overwrites it, as
  booking does.
- `OrderLine` keeps `list` (`GET /order-lines`), which requests.md does not ask for: the UI gets its list page and
  the generated stepper site its list step for the resource. Nothing checks it.
- An unknown `orderId` is a 400 from the line's `beforeCreate` (it has to read the order for the draft rule anyway),
  with the same message the foreign key would give. An unknown `productId` is left to the foreign key (400).
- `place` reads all the products into one list and checks every one before the first write, as the ticket asks; the
  writes then set `stock` to the value read, which holds because the action's transaction serialises on PGlite.
  `cancel` adds back in SQL (`stock + q`), so a product PATCHed between place and cancel gets exactly what the order
  took added to its current stock.
- The acceptance file adds the concurrency test (two places at once), as 06 did for overlaps: it is the rule the
  ticket names for `place`.

**Shortcuts taken**

- No explicit bound on `total` or on the stock given back: a total above 2147483647 (a Postgres `integer`) or a give
  back past it fails the update with code 22003, which the runtime answers 400 "a value is not valid for the
  database", and the transaction undoes everything. A 409 with a clearer message would need a check in the custom
  file; worth it only if a target ever uses such sizes.
- `beforeDelete` on a line names the order's status in its message; a line whose order is gone cannot exist (restrict
  ref), so that case is not given its own message.

**For later tickets**

- 08: a ref's value in the UI workflow is the parent's display field, its first required non-ref string (`Order` →
  `customer`, `Product` → `name`); the label is the parent's name (`Order`, `Product`). The UI's action button is
  driven with `<t>_action` and `values` it then checks on the detail page.
- 09: `orders` is wired (target.json + workflows/), so the driver, judge and report pick it up as a rule target with
  `orders_stock`.

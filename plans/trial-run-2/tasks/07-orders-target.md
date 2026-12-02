# Wire the orders target

Type: task
Status: open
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

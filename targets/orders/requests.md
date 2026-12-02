# Orders: requests

I need a small shop's order system, with products (at `/products`), orders (at `/orders`) and the lines of each
order (at `/order-lines`). Placing an order takes its products out of stock and works out what it costs.

- A product has a `name`, which is required, a `price` in cents, which is required and is a whole number, 0 or
  more (for example `250` for 2.50), and a `stock`: how many I have, a whole number, 0 or more. When I don't give a
  `stock`, it is 0. Anything else is bad input (400).
- I can add a product, list all products (`GET /products`), look one up (`GET /products/<id>`), change any of its
  `name`, `price` and `stock` with `PATCH /products/<id>`, and delete one. A product that is on any order line, in
  any order, can't be deleted: that is refused as a conflict (409).
- An order has a `customer`, which is required, a `status` and a `total` in cents. The `status` is `draft`,
  `placed` or `cancelled`. I don't set the `status` or the `total` myself: every new order starts `draft` with a
  `total` of 0, and if I send a `status` or a `total` when I make one, they are ignored.
- I can add an order, list all orders (`GET /orders`) and look one up (`GET /orders/<id>`).
- An order line is one product in one order: an `orderId` (the order's id), a `productId` (the product's id) and a
  `quantity`, a whole number, 1 or more. All three are required. The order and the product must exist; if one
  doesn't, it is bad input (400). A `quantity` that is missing, below 1 or not whole is bad input (400). The same
  product may be on several lines of one order.
- I add a line with `POST /order-lines`, but only while its order is `draft`; adding a line to an order that is
  `placed` or `cancelled` is refused as a conflict (409). I can list one order's lines
  (`GET /orders/<id>/order-lines`), and asking for the lines of an order that doesn't exist says "not found" (404).
  I can look a line up (`GET /order-lines/<id>`) and delete it (`DELETE /order-lines/<id>`), again only while its
  order is `draft` (else 409).
- I place an order with `POST /orders/<id>/place`. Only a `draft` order with at least one line can be placed;
  placing an order that has no line, or one that is already `placed` or `cancelled`, is refused as a conflict
  (409).
  - If there isn't enough of a product for the order (its `stock` is less than the order's lines ask for, all its
    lines added together), the place is refused as a conflict (409), and nothing changes: no `stock`, no order.
  - Otherwise each product's `stock` goes down by the `quantity` the order takes of it, the order's `total`
    becomes the sum of each line's `quantity` × its product's `price` at the moment I place it, and its `status`
    becomes `placed`. I get the order back.
- I cancel an order with `POST /orders/<id>/cancel`, and I get the order back with its `status` `cancelled`:
  - cancelling a `placed` order puts its products back in stock (each `stock` goes up by what the order took);
  - cancelling a `draft` order just makes it `cancelled`;
  - cancelling an order that is already `cancelled` is refused as a conflict (409).

General rules:

- Requests and answers are JSON. When something goes wrong I get a JSON answer with an error message under
  `error`.
- The server picks every `id`. Adding a product, an order or a line answers 201 with what was added. Listing,
  looking up, changing, placing and cancelling answer 200.
- A delete that succeeds answers 204 with no body.
- Asking for something that doesn't exist says "not found" (404). Bad input says "bad request" (400). A conflict
  answers 409.

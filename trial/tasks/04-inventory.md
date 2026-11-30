# Task 4: Inventory API with stock adjustments

I need to track stock in a small warehouse.

- An item has `id`, `sku` (required, unique, 409 on duplicate), `name` (required), and `quantity` (an integer, 0 or more, defaults to 0).
- `POST /items` creates (201), `GET /items`, `GET /items/:id`, `PATCH /items/:id` (partial update of name and quantity; sku can't be changed: 400 if sent), `DELETE /items/:id` (204).
- `POST /items/:id/adjust` with `{"delta": <integer>}` adds delta to quantity and returns the updated item. If the result would go below 0, return 409 and leave the quantity unchanged. A non-integer delta is 400.

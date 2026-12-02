# Inventory: requests

I need to track stock in a small warehouse, at `/items`.

- An item has a SKU (`sku`), a `name` and a `quantity`. The SKU and name are required. No two items may
  share a SKU: a duplicate is refused as a conflict (409). The quantity is a whole number, 0 or more, and
  starts at 0 if I don't give one. The server gives each item its own `id`.
- I can add an item, list all items, look one up, change its name or quantity, and delete it. The SKU can
  never be changed: trying to is bad input.
- I can adjust an item's stock up or down by a whole number, with `POST /items/<id>/adjust` and the amount
  under `delta`. I get the updated item back. If the stock would go below 0, the
  adjustment is refused as a conflict (409) and the quantity stays as it was. An adjustment that isn't a
  whole number is bad input.
- I can archive an item that is no longer stocked, with `POST /items/<id>/archive`. The item then says it
  is archived: its `archived` is `true`. An archived item's stock can't be adjusted any more: an
  adjustment is refused as a conflict (409) and the quantity stays as it was.

General rules:

- Requests and answers are JSON. When something goes wrong I get a JSON answer with an error message under
  `error`.
- Adding an item answers 201 with the new item. Listing, looking up, changing, adjusting and archiving
  answer 200.
- A delete that succeeds answers 204 with no body.
- Asking for an item that doesn't exist says "not found" (404). Bad input says "bad request" (400).

# IT assets and licences: requests

I'm the one-person IT department of a 90-person company. I need to know who has which laptop, when its warranty runs
out, and whether we're using more software seats than we pay for. Today it's a spreadsheet nobody else updates.

People: a full name (2 to 100 characters), a work email (one person per address) and their department (engineering,
sales, finance or operations). New joiners add themselves on their first day, so anyone may add a person; only IT
changes or removes one. Someone who still has a laptop can't be removed; their software seats go with them. Each
person shows how many laptops and how many software seats they have.

Laptops: a serial number (4 to 30 letters and digits; serials are the same whatever the case, so ABC123 and abc123
are one laptop and the second is refused), the model (2 to 80 characters), the day we bought it (not in the future),
the day its warranty ends (after the purchase), and the person it's with, if anyone. A laptop is in stock, with
someone, in repair or retired. Giving a laptop to someone in stock makes it theirs; taking it back puts it in stock.
Nobody has more than two laptops. We send laptops to repair from stock or from the person who has it, and when it comes
back it goes back to them, or to stock if it had nobody. A laptop in repair or retired can't be given to anyone. We
retire laptops from stock only, and a retired laptop is kept as it is. Only a retired laptop can be deleted.

Software licences: the product (2 to 80 characters), the vendor's web page if we have it (starting with http:// or
https://), how many seats we pay for (1 to 10,000) and when it expires, if it does. Each licence shows how many seats
are in use. A seat is a licence given to one person: never more seats in use than we pay for, never the same person
twice on one licence, and we can't lower the seat count below what's in use. Taking a seat back frees it. Deleting a
licence takes its seats with it.

Everything except adding a person is IT's job: laptops, licences and seats. People sign in with their user name, and
IT staff have the it role. Anyone may look.

I want to search laptops by serial or model, and find them by status, by who has them and by a range of warranty end
dates (to see what runs out next quarter), a page at a time; people by department; seats by licence and by person.

## The look

Build the screens with panel-frame-ui on a green-on-black terminal theme, with full motion.

## The judge uses

- Resources: people at `/people` (`fullName`, `email`, `department` one of `engineering`, `sales`, `finance`,
  `operations`, `laptopCount`, `seatCount`); laptops at `/laptops` (`serial`, `model`, `purchasedOn` and
  `warrantyEnds` as `YYYY-MM-DD`, `assignedToId` (a person's id, or `null`), `status`); licences at `/licences`
  (`product`, `vendorUrl` optional, `seats`, `expiresOn` optional, `seatsUsed`); seats at `/licence-seats`
  (`licenceId`, `personId`). Each has `id`, set by the server.
- A laptop's `status` is one of `in-stock`, `assigned`, `repair`, `retired`; the server sets it, and a `status` sent
  when one is made or changed is ignored. Setting `assignedToId` (on a new laptop or with `PATCH`) gives it to that
  person; setting it to `null` takes it back. `laptopCount`, `seatCount` and `seatsUsed` are set by the server.
- Moves are `POST /laptops/<id>/<move>`, with no body, answering the laptop: `/repair`, `/repaired` (back from repair)
  and `/retire`.
- People, laptops and licences have `GET`, `POST`, `GET /<path>/<id>`, `PATCH` and `DELETE`; seats `GET`, `POST`,
  `GET /licence-seats/<id>` and `DELETE`. `GET /people/<id>/laptops` and `GET /licences/<id>/licence-seats` list a
  row's laptops or seats (404 for an unknown one).
- `/laptops` takes `q` (a word from the serial or model, any case) and filters as query parameters: `status`,
  `assignedToId`, `warrantyEnds.gte` and `warrantyEnds.lt`. It comes a page at a time as
  `{"items": [...], "total": <n>}`, with `limit` (20 when not given) and `offset`. `/people?department=`,
  `/licence-seats?licenceId=` and `personId` filter those lists.
- Who is calling comes in two request headers: `x-user-id` (the user name) and `x-user-role` (`it` for IT staff).
- Answers: 201 for a new row, 200 for reads, changes and moves, 204 with no body for a delete. 400 for bad input (a
  missing or wrong field, a length or number out of range, a purchase in the future, a warranty that ends before the
  purchase, a web page that isn't http or https, an unknown person or licence), 401 when the caller must say who they
  are and did not, 403 when they did but may not, 404 for an unknown id, 409 for a change, move or seat the rules
  refuse (a third laptop, giving out a laptop in repair or retired, retiring one that isn't in stock, a seat over the
  count, a second seat for the same person or fewer seats than are in use, a change to a retired laptop, deleting a laptop that isn't retired), and for an email or serial already
  taken, or a person who still has a laptop. Every error is JSON with its message under `error`.

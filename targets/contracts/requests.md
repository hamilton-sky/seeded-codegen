# Vendor contracts: requests

I run procurement for a chain of twelve hotels. We have a few hundred supplier contracts (laundry, food, software,
maintenance) and we keep missing the date by which we must give notice, so contracts renew for another year that we
didn't want. I want one place for every contract.

A supplier has a name (no two suppliers share one), a website and a phone number if we have them. The website has to
be a real web address starting with http:// or https://. Each supplier shows how many contracts it has and what its
active contracts are worth a year together. A supplier with contracts can't be removed.

A contract is with one supplier. It has a title (3 to 120 characters), what it is worth a year in euros (zero up to
10 million, in whole cents), the day it starts and the day it ends (the end must be after the start), how many days'
notice the supplier needs before the end (0 to 365; 60 when we don't say), how many months it renews for (1 to 60; 12
when we don't say), the email of the colleague who looks after it, the signed contract as a PDF, and notes (long text,
up to 5000 characters, optional). The signed copy is uploaded first and then attached, and it must be a PDF. Each
contract gets our own reference when it is entered, like CT-2026-0042: CT, the year it was entered, and a number that
counts up through the year, so we can say it on the phone. Each contract also shows the last day we can give notice:
its end date less its notice days.

A contract is a draft until we activate it, and we only activate one once its signed PDF is attached. An active
contract can be renewed, which moves its end date on by its renewal months. We can terminate an active contract up to
and including its last notice day, never after: after that it renews whether we like it or not. An active contract
whose end date has passed can be marked expired. Terminated and expired contracts are kept as they are: nobody changes
them. Only a draft can be deleted.

Nobody needs to sign in: it's an internal tool for my team of four.

I want to search contracts by words in their title or notes (in any order, upper or lower case), and find them by
supplier, by status, by a range of end dates, a range of notice days and a range of yearly values, soonest end first,
a page at a time. Every morning I want to open the list of contracts whose last notice day is in the next few weeks.
When something typed is wrong, tell us which field it was.

## The look

Build the screens with panel-frame-ui on the light, paper-like theme, with no motion.

## The judge uses

- Resources: suppliers at `/suppliers` (`name`, `website` optional, `phone` optional, `contractCount`, `activeValue`,
  the yearly value of its active contracts together); contracts at `/contracts` (`supplierId`, `title`, `annualValue`,
  `startDate` and `endDate` as `YYYY-MM-DD`, `noticeDays`, `renewalMonths`, `owner` (an email), `document` optional,
  `notes` optional, `reference`, `noticeBy`, `status`). Each has `id`, set by the server. Money is a JSON number of
  euros, like `1200.5`.
- `reference` and `noticeBy` (a `YYYY-MM-DD` date) are set by the server. `reference` looks like `CT-2026-0042` and is
  never changed.
- Signed copies: `POST /files`, a multipart form with the file under `file`, answers 201 with the upload's `id`;
  `GET /files/<id>` gives it back. A contract's `document` is that `id`.
- A contract's `status` is one of `draft`, `active`, `terminated`, `expired`; the server sets it, and a `status` sent
  when one is made or changed is ignored.
- Moves are `POST /contracts/<id>/<move>`, with no body, answering the contract: `/activate`, `/renew`, `/terminate`
  and `/expire`.
- Both collections have `GET`, `POST`, `GET /<path>/<id>`, `PATCH` and `DELETE`. `GET /suppliers/<id>/contracts` lists
  a supplier's contracts (404 for an unknown supplier).
- `/contracts` takes `q` (search words), and filters as query parameters: `supplierId`, `status`, `endDate.gte`,
  `endDate.lte`, `noticeBy.gte`, `noticeBy.lte`, `annualValue.gte` and `annualValue.lte`. It comes sorted by `endDate`,
  a page at a time as `{"items": [...], "total": <n>}`, with `limit` (10 when not given) and `offset`.
- Answers: 201 for a new row or upload, 200 for reads, changes and moves, 204 with no body for a delete. 400 for bad
  input (a missing or wrong field, a number or length out of range, an end not after the start, a website that isn't
  http or https, an unknown supplier or document, a document that isn't a PDF), 404 for an unknown id, 409 for a move
  or change the rules refuse (and for a supplier name already taken, a supplier that has contracts, deleting a contract
  that isn't a draft). Every error is JSON with its message under `error`; a 400 also names each bad field under
  `fields`, as `{"<field>": "<message>"}`.

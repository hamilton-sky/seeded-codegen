# Expense reports: requests

We are a 60-person engineering consultancy. Staff pay for travel and meals themselves and claim the money back. Today
it's a shared mailbox full of receipt photos. I want an app for it.

Every expense is charged to one of our cost centres. A cost centre has a code like CC-104 (two capital letters, a dash
and three digits; no two centres share one), a name, and a yearly budget in euros (zero up to 1,000,000). It shows how
much of its budget the approved and paid expenses already use. Only finance sets up, changes or removes cost centres,
and one that has expenses can't be removed.

Anyone on staff files an expense: what it was for (3 to 120 characters), the kind (travel, meals, lodging, equipment
or other), the amount in euros (more than zero and at most 5,000, in whole cents: 12.345 is not an amount), the day
the money was spent (not a day in the future), and optionally notes (up to 2000 characters) and the receipt, a photo or
a PDF. Receipts are uploaded first and then attached; a receipt that is not an image or a PDF is refused. The expense
belongs to whoever filed it.

An expense starts as a draft. Its owner sends it in when ready, but anything over 25 euros can't be sent in without
a receipt. A manager approves or rejects it, but never their own expense, and approving it may not take its cost
centre over budget. A rejected expense goes back to its owner, who can reopen it as a draft, fix it and send it in
again. Finance pays approved expenses. Nothing moves a paid expense. Each approved expense remembers who approved it.

Only the owner changes an expense or deletes it, and only while it is a draft. Nobody changes or deletes it after
that.

At the end of each month finance downloads the approved expenses as a spreadsheet (a CSV file) for the bank, for a
range of days; only finance and managers may download it.

People sign in with their user name; some have a role: manager or finance. Anyone may look at cost centres and
expenses. I'd like the expenses list as a board with a column per status. I want to find expenses by status, kind,
cost centre and owner, by a range of amounts and a range of days, a page at a time.

## The look

Build the screens with shadcn-style components (Tailwind) on the default theme, with subtle motion.

## The judge uses

- Resources: cost centres at `/cost-centres` (`code`, `name`, `budget`, `approvedTotal`, the sum of its approved and
  paid expenses); expenses at `/expenses` (`costCentreId`, `description`, `category` one of `travel`, `meals`,
  `lodging`, `equipment`, `other`, `amount`, `spentOn` as `YYYY-MM-DD`, `notes` optional, `receipt` optional, `status`,
  `claimantId`, `approvedBy`). Each has `id`, set by the server. Money is a JSON number of euros, like `12.5`.
- Receipts: `POST /files`, a multipart form with the file under `file`, answers 201 with the upload's `id`, `name`,
  `size` and `contentType`; `GET /files/<id>` gives the file back. An expense's `receipt` is that `id`.
- An expense's `status` is one of `draft`, `submitted`, `approved`, `rejected`, `paid`; the server sets it, and a
  `status` sent when one is made or changed is ignored. `claimantId` (who filed it) and `approvedBy` (who approved it,
  `null` until then) are set by the server, never taken from the body.
- Moves are `POST /expenses/<id>/<move>`, with no body, answering the expense: `/submit`, `/approve`, `/reject`,
  `/reopen` and `/pay`.
- Both collections have `GET`, `POST`, `GET /<path>/<id>`, `PATCH` and `DELETE`. `GET /cost-centres/<id>/expenses`
  lists a centre's expenses (404 for an unknown centre).
- Filters are query parameters: `/expenses?status=`, `category`, `costCentreId`, `claimantId`, `amount.gte`,
  `amount.lte`, `spentOn.gte` and `spentOn.lt`. `/expenses` comes a page at a time as `{"items": [...], "total": <n>}`,
  with `limit` (20 when not given) and `offset` query parameters.
- The download is `GET /expenses.csv`, taking the same filters: a header line naming the columns (at least
  `description`, `category`, `amount`, `spentOn` and `claimantId`), then one line per expense.
- Who is calling comes in two request headers: `x-user-id` (the user name) and `x-user-role` (the role, if any).
- Answers: 201 for a new row or upload, 200 for reads, changes and moves, 204 with no body for a delete. 400 for bad
  input (a missing or wrong field, an amount out of range or with more than two decimals, a day in the future, a code
  not like CC-104, an unknown cost centre or receipt, a receipt that is not an image or a PDF), 401 when the caller
  must say who they are and did not, 403 when they did but may not, 404 for an unknown id, 409 for a move or change
  the rules refuse (and for a code already taken, or a cost centre that has expenses). Every error is JSON with its
  message under `error`.

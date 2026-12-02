# Claims office: requests

We are a small insurance agency and we handle our customers' claims ourselves. I want a back-office app for it.

We sell car, home and travel policies. Each policy has its policy number, which is never shared by two policies, the
name of the holder and how much it covers at most. A policy can't be thrown away while it still has claims on it, and
only a manager may delete one at all.

A customer opens a claim against one of their policies: what happened in a sentence, the cause (an accident, a theft,
the weather, or something else), the day it happened and, if we agree one, the date it must be filed by. They then
list what they lost or what was damaged, item by item: what it is, how many and what one costs. Each item's amount is
the number times the price, and the claim shows how many items it has and what they come to in total. Once a claim has
been sent in, its items are frozen: nobody adds, changes or removes an item after that.

A claim starts as a draft. The customer sends it in when it is ready, and it can't be sent in with nothing on it. They
can pull it back while it is still a draft or has been sent in, but not once we have started looking at it. An
adjuster picks it up and starts the review. Before anyone approves or denies a claim an adjuster has to write down an
assessment: what they recommend (pay, decline, or pay part of it), how much, and a note if they like. Assessments are
written only while the claim is under review: not on a draft or a claim nobody has picked up, and not once it is
decided. The claim shows how many it has. Adjusters and managers approve
or deny. A denied claim can be appealed by the customer, which puts it back under review. Only our finance people pay
out an approved claim. Nothing else moves a claim: a paid claim stays paid.

People are known by a user name. Staff also have a role: adjuster, finance or manager. Customers have no role. Anyone
may look at policies and claims, but you have to say who you are to open a claim, add items or write an assessment.
A claim belongs to the person who opened it: only they may change its details or its items, send it in, pull it back
or appeal it, and only a manager may delete a claim. Deleting a claim deletes its items and assessments with it.
Assessments are for adjusters only, and only the adjuster who wrote one (or a manager) may take it back.

Every night, drafts whose file-by date has passed should lapse; a manager can also lapse a draft by hand. Tell our
payments system whenever a claim is approved or paid.

I want to find claims by status, by cause and by policy, and see them a page at a time because there will be many. I
want to find policies by product and an assessment by its recommendation.

## The look

Build the screens with Material UI (MUI) components on a light, paper-like theme, with subtle motion.

## The judge uses

- Resources: policies at `/policies` (`number`, `holder`, `product` one of `car`, `home`, `travel`,
  `coverageLimit`, and `claimCount`, how many claims it has); claims at `/claims` (`policyId`, `summary`, `cause`
  one of `accident`, `theft`, `weather`, `other`, `incidentDate` and `fileBy` as `YYYY-MM-DD`, `status`,
  `claimantId`, `itemCount`, `claimedTotal`, `assessmentCount`); items at `/claim-items` (`claimId`, `description`,
  `quantity`, `unitPrice`, `amount`, `addedBy`); assessments at `/assessments` (`claimId`, `recommendation` one of
  `pay`, `decline`, `partial`, `amount`, `note`, `adjusterId`). Each has `id`, set by the server.
- A claim's `status` is one of `draft`, `submitted`, `in-review`, `approved`, `denied`, `paid`, `withdrawn`,
  `lapsed`; the server sets it, and a `status` sent when a claim is made or changed is ignored. `claimantId`,
  `addedBy` and `adjusterId` are the user who made the row, never taken from the body.
- Moves are `POST /claims/<id>/<move>`, with no body, answering the claim: `/submit`, `/withdraw`, `/review`,
  `/approve`, `/deny`, `/appeal`, `/pay` and `/lapse`.
- Every collection has `GET`, `POST` and `GET /<path>/<id>`; policies, claims and items also `PATCH` and `DELETE`,
  assessments `DELETE`. `GET /policies/<id>/claims`, `GET /claims/<id>/claim-items` and `GET /claims/<id>/assessments`
  list a row's children (404 for an unknown parent).
- Filters are query parameters: `/claims?status=`, `cause`, `policyId`; `/policies?product=`;
  `/assessments?recommendation=`. `/claims` comes a page at a time as `{"items": [...], "total": <n>}`, with `limit`
  (10 when not given) and `offset` query parameters.
- Who is calling comes in two request headers: `x-user-id` (the user name) and `x-user-role` (the role, if any).
- Answers: 201 for a new row, 200 for reads, changes and moves, 204 with no body for a delete. 400 for bad input
  (a missing or wrong field, an unknown policy or claim), 401 when the caller must say who they are and did not,
  403 when they did but may not, 404 for an unknown id, 409 for a move or change the rules refuse (and for a policy
  number already taken, or a policy that still has claims). Every error is JSON with its message under `error`.

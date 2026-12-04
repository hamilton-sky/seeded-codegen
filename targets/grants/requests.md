# Grant review panel: requests

We are a small arts foundation. Twice a year community groups apply for grants, and a panel of outside reviewers
scores each application. It runs on email and a spreadsheet, and last round a reviewer scored her own organisation's
application without anyone noticing. I want an app for the round.

Organisations apply: an organisation has a name (no two the same) and a website if it has one (a web address
starting with http:// or https://). Anyone may add an organisation. Only the panel chair changes or removes one, and
not one that has applications or reviewers. Each organisation shows how many applications it has made.

Our reviewers are people from the sector. The chair keeps the list: each reviewer has the user name they sign in with
(one reviewer per user name), their full name, and the organisation they belong to. A reviewer who has scored
anything can't be removed.

Anyone signed in can apply on behalf of an organisation: a title (5 to 150 characters), a summary of the project
(between 200 and 20,000 characters; applicants write it in Markdown, so keep it as written and show it formatted), and
the amount asked for in euros (from 1,000 to 250,000, in whole cents). The application belongs to whoever made it.
Each application shows how many reviews it has and their average score, to two decimals (nothing until the first
review).

An application is a draft until its applicant submits it. The chair then sends it for review. Reviewers score it while
it is under review: a whole number from 1 to 10, and comments if they like (up to 5000 characters). Only reviewers on
the chair's list score, never an application from their own organisation, once each, and an application gets three
scores and no more. A reviewer may change or take back their own score while the application is still under review.
Once it has its three scores the chair funds it or declines it, but only funds it if the average is at least 7.
Before review starts, the applicant can withdraw it. Nothing happens to an application after it is funded, declined
or withdrawn.

Only the applicant changes an application, and only while it is a draft; they can also delete a draft.

People sign in with their user name; the chair has the chair role and reviewers the reviewer role. Anyone may look at
organisations, applications and reviews.

The home page should be a dashboard for the panel: how many applications are in each stage, and the ones waiting for
reviews. I want to search applications by words in the title or summary (any order, any case), and find them by
status, organisation, a range of amounts and a lowest average score, a page at a time.

## The look

Build the screens with Material UI (MUI) on the light, paper-like theme, with subtle motion.

## The judge uses

- Resources: organisations at `/organisations` (`name`, `website` optional, `proposalCount`); reviewers at
  `/reviewers` (`userName`, `fullName`, `organisationId`); applications at `/proposals` (`organisationId`, `title`,
  `summary`, `amountRequested`, `status`, `applicantId`, `reviewCount`, `averageScore`); scores at `/reviews`
  (`proposalId`, `score`, `comments` optional, `reviewerId`). Each has `id`, set by the server. Money is a JSON number
  of euros, like `12500.5`.
- `applicantId` and `reviewerId` are the user who made the row, never taken from the body. `reviewCount` and
  `averageScore` are set by the server; `averageScore` is `null` with no reviews.
- An application's `status` is one of `draft`, `submitted`, `in-review`, `funded`, `declined`, `withdrawn`; the server
  sets it, and a `status` sent when one is made or changed is ignored.
- Moves are `POST /proposals/<id>/<move>`, with no body, answering the application: `/submit`, `/review`, `/fund`,
  `/decline` and `/withdraw`.
- Every collection has `GET`, `POST`, `GET /<path>/<id>`, `PATCH` and `DELETE`. `GET /proposals/<id>/reviews` lists
  an application's reviews (404 for an unknown one).
- `/proposals` takes `q` (search words) and filters as query parameters: `status`, `organisationId`,
  `amountRequested.gte`, `amountRequested.lte` and `averageScore.gte`. It comes a page at a time as
  `{"items": [...], "total": <n>}`, with `limit` (10 when not given) and `offset`.
- Who is calling comes in two request headers: `x-user-id` (the user name) and `x-user-role` (`chair` or `reviewer`,
  if they are one).
- Answers: 201 for a new row, 200 for reads, changes and moves, 204 with no body for a delete. 400 for bad input (a
  missing or wrong field, a number or length out of range, an unknown organisation or application), 401 when the
  caller must say who they are and did not, 403 when they did but may not (a reviewer not on the list, or scoring
  their own organisation), 404 for an unknown id, 409 for a move, score or change the rules refuse (a second score
  from the same reviewer, a fourth score, scoring outside review, deciding before three scores, funding below 7), and
  for a name or user name already taken, or removing an organisation or reviewer still in use. Every error is JSON
  with its message under `error`.

# Customer feedback inbox: requests

We run an online grocery. After every delivery we ask "how likely are you to recommend us, 0 to 10, and why?", and
answers also come in by email, phone and in our two shops. They pile up in a spreadsheet nobody reads. I want an inbox
where the customer team reads every answer, tags it, and sees which topics make people unhappy.

Each piece of feedback has a score from 0 to 10 (whole numbers), what the customer said (1 to 5000 characters), where
it came from (email, the app, the phone or a shop), the areas of the business it touches (none or up to five of
billing, delivery, product, support and website; naming one twice counts once), the customer's email if they gave one,
and when we got it (a date and time with its time zone, never in the future; now, if we don't say; the app answers
times in UTC). We group scores the usual way: 0 to 6 is a detractor, 7 or 8 passive, 9 or 10 a promoter, and each piece
of feedback shows which.

We tag feedback with topics that we make up as we go ("late driver", "bruised fruit"): a topic has a name, 2 to 40
characters, which we keep in lower case, and two topics can't have the same name whatever its case. A piece of
feedback has up to five topics, each once. We add and remove topics one at a time from the inbox as well as on the
form. Each topic shows how many pieces of feedback have it and their average score, to two decimals (nothing when none
have it). Deleting a topic takes it off every piece of feedback that had it.

New feedback is new. Someone on the team triages it once they've given it at least one topic, and closes it when it's
dealt with; closed feedback can be reopened, and goes back to triaged. Closed feedback is kept as it is: nothing about
it changes, its topics included. Only new feedback can be deleted (it is usually spam).

Nobody signs in; the inbox is on the office network.

The home page should be a dashboard: how many pieces of feedback are new, triaged and closed, and the average score of
each topic. I want to search the feedback by words in what customers said or their email (in any order, any case),
and find it by channel, areas (all the ones I pick), topic, status, group, a range of scores and a range of times,
newest first, a page at a time.

## The look

Build the screens with shadcn-style components (Tailwind) on the calm blue "ocean" theme, with subtle motion.

## The judge uses

- Resources: topics at `/topics` (`name`, `feedbackCount`, `averageScore`); feedback at `/feedback` (`score`,
  `comment`, `channel` one of `email`, `app`, `phone`, `store`, `areas`, `topicIds`, `customerEmail` optional,
  `receivedAt`, `sentiment`, `status`). Each has `id`, set by the server.
- `areas` is a list out of `billing`, `delivery`, `product`, `support`, `website`, and `topicIds` a list of topic ids;
  both are JSON arrays, answered without repeats, and a `PATCH` that sends one replaces the whole list. Either may be
  left out when feedback is made, and is then `[]`.
- `receivedAt` is a date-time with a zone, like `2026-11-28T18:20:00Z`; the server answers it in UTC, ending in `Z`.
  `sentiment` is one of `detractor`, `passive`, `promoter`, and with `feedbackCount` and `averageScore` (`null` when a
  topic has no feedback) is set by the server.
- Feedback's `status` is one of `new`, `triaged`, `closed`; the server sets it, and a `status` sent when feedback is
  made or changed is ignored.
- Moves are `POST /feedback/<id>/<move>`, with no body, answering the feedback: `/triage`, `/close` and `/reopen`.
- One topic at a time: `PUT /feedback/<id>/topics/<topicId>` adds it and `DELETE` on the same path takes it off; both
  answer 200 with the feedback, and 404 for an unknown feedback or topic. `GET /topics/<id>/feedback` lists a topic's
  feedback (404 for an unknown topic).
- Both collections have `GET`, `POST`, `GET /<path>/<id>`, `PATCH` and `DELETE`. `/topics` is a plain JSON array.
- `/feedback` takes `q` (search words) and filters as query parameters: `channel`, `areas` (repeat it,
  `areas=billing&areas=delivery`, for feedback that has every one), `topicIds` (has that topic), `status`,
  `sentiment`, `score.gte`, `score.lte`, `receivedAt.gte` and `receivedAt.lt`. It comes newest `receivedAt` first, a
  page at a time as `{"items": [...], "total": <n>}`, with `limit` (20 when not given) and `offset`.
- Answers: 201 for a new row, 200 for reads, changes, moves and topic links, 204 with no body for a delete. 400 for bad
  input (a missing or wrong field, a number, length or count out of range, a time with no zone or in the future, an
  unknown area, an unknown topic in the body), 404 for an unknown id, 409 for a move or change the rules refuse
  (triage with no topic, a sixth topic, any change to closed feedback, deleting feedback that isn't new), and for a
  topic name already taken. Every error is JSON with its message under `error`.

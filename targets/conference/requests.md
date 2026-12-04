# Conference planner: requests

We organise a three-day developer conference every autumn: about 120 sessions, 150 speakers and eight rooms. The
programme lives in a spreadsheet that three of us edit at once, and every year a room ends up with two talks at the same
time. I want an app for building the programme.

A speaker has a full name (2 to 100 characters), an email (one speaker per address), a short bio if they send one
(up to 3000 characters; they write it in Markdown, so keep it as written and show it formatted), and their website if
they have one (a web address starting with http:// or https://). Each speaker shows how many sessions they are in,
not counting cancelled ones.

A room has a name (no two the same) and how many people it seats, 10 to 2000. A room with sessions can't be removed.

A session has a title (5 to 150 characters), an abstract (Markdown, up to 5000 characters; it can wait while we draft
the programme), its room, when it starts and ends (it must end after it starts, and last from 15 minutes up to 3
hours), its level (intro, intermediate or advanced), one to three tracks out of ai, web, data, security and design,
and between one and four speakers. A session names each track or speaker once; saying one twice counts once.

A room never hosts two sessions at once, and no speaker is ever in two sessions at once. One session may start the
minute the last ends. Cancelled sessions don't count. These rules hold however a session gets its time, room or
speakers.

A session starts as a draft. We publish it when it's ready, but never without an abstract. We can cancel a draft or a
published session, and reopen a cancelled one as a draft, as long as its room and speakers are still free then. A
cancelled session can't be changed until it is reopened.

We add and remove speakers on a session one at a time from the speaker's page as well as from the session's form.
Adding a speaker who is already on it, or removing one who isn't, changes nothing. A session never has more than four
speakers, and never fewer than one. Removing a speaker from the conference takes them off their sessions, unless that
would leave a session that isn't cancelled with no speaker at all.

Nobody needs to sign in; the programme team is three people.

I want to search sessions by words in the title or abstract (in any order, upper or lower case), and find them by
room, speaker, track (all the tracks I pick), level, status and a range of start times, in time order, a page at a
time.

## The look

Build the screens with Material UI (MUI) on the default theme, with full motion.

## The judge uses

- Resources: speakers at `/speakers` (`fullName`, `email`, `bio` optional, `website` optional, `sessionCount`); rooms
  at `/rooms` (`name`, `capacity`); sessions at `/sessions` (`title`, `abstract` optional, `roomId`, `startsAt`,
  `endsAt`, `level` one of `intro`, `intermediate`, `advanced`, `tracks`, `speakerIds`, `status`). Each has `id`, set
  by the server.
- `tracks` is a list of track names out of `ai`, `web`, `data`, `security`, `design`; `speakerIds` is a list of speaker
  ids. Both are JSON arrays, answered without repeats, and a `PATCH` that sends one replaces the whole list.
- `startsAt` and `endsAt` are date-times with a zone, like `2031-09-15T09:30:00Z` or `2031-09-15T10:30:00+01:00`; the
  server answers them in UTC, ending in `Z`.
- A session's `status` is one of `draft`, `published`, `cancelled`; the server sets it, and a `status` sent when one
  is made or changed is ignored.
- Moves are `POST /sessions/<id>/<move>`, with no body, answering the session: `/publish`, `/cancel` and `/reopen`.
- One speaker at a time: `PUT /sessions/<id>/speakers/<speakerId>` adds them and `DELETE` on the same path takes them
  off; both answer 200 with the session, and 404 for an unknown session or speaker. `GET /speakers/<id>/sessions` lists
  a speaker's sessions (404 for an unknown speaker).
- All three collections have `GET`, `POST`, `GET /<path>/<id>`, `PATCH` and `DELETE`.
- `/sessions` takes `q` (search words) and filters as query parameters: `roomId`, `speakerIds` (has that speaker),
  `tracks` (repeat it, `tracks=ai&tracks=data`, for sessions that have every one), `level`, `status`, `startsAt.gte`
  and `startsAt.lt`. It comes sorted by `startsAt`, a page at a time as `{"items": [...], "total": <n>}`, with `limit`
  (20 when not given) and `offset`.
- Answers: 201 for a new row, 200 for reads, changes, moves and speaker links, 204 with no body for a delete. 400 for
  bad input (a missing or wrong field, a length or count out of range, a time with no zone, an unknown room or speaker
  in the body, an unknown track), 404 for an unknown id, 409 for a move or change the rules refuse (a clash in a room
  or for a speaker, a fifth or a missing last speaker, publishing with no abstract, changing a cancelled session), and
  for an email or room name already taken, or a room that has sessions. Every error is JSON with its message under
  `error`.

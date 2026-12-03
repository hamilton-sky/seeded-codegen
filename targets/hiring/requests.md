# Hiring pipeline: requests

We're a growing software company and our hiring lives in spreadsheets. Replace them with an app.

Hiring managers open a role when a team needs people: the job title, which department (engineering, sales, design or
support), where it's based, how many people we want for it and, if we set one, the date applications close. A role is
open from the moment it's posted. Recruiters can put a role on hold and pick it back up. A manager closes a role when
we stop looking, and can reopen a closed one. When we have hired as many people as the role asked for, it is filled by
itself; a manager can also mark it filled early, but only once at least one person has been hired for it. Every night,
roles whose closing date has passed should close.

Candidates are people: their full name, their email (one candidate per email address), how they found us (a referral,
a job board, an agency or our careers site) and a phone number if they give one. Anyone can add themselves as a
candidate and apply to a role, with a cover note if they like, but only while the role is open, and only once per role: someone can apply again only after their earlier
application there was turned down or withdrawn. Each role and each
candidate shows how many applications it has, and each role how many people it has hired.

An application goes through our stages. It starts as applied; a recruiter starts screening it and then invites the
candidate to interview. People on the interview panel write up each interview they hold: a score from 1 to 5, whether
they'd pass the candidate, and notes. Interview write-ups belong to whoever wrote them; only they may change one, and
they or a manager may remove it. Write-ups can be added, changed or removed only until an offer is made. The
application shows how many interviews it had, how many passed the candidate and the average score. We never make an
offer unless at least two interviews passed the candidate, and only a manager makes offers and hires. You can only hire
into a role that is still open. Recruiters or managers can reject an application at any stage before it is decided,
and candidates can withdraw theirs the same way (candidates don't sign in, so anyone may withdraw an application); hired, rejected and withdrawn applications don't move again.

Recruiters and managers may edit a candidate or an application; only managers delete anything. Removing a candidate
removes their applications and interview write-ups too, but a role that still has applications can't be deleted.
People say who they are with a user name and, if they're staff, a role: recruiter, interviewer or manager. Anyone may
look at everything.

Let our HR system know whenever someone applies and whenever someone is hired.

I want to find roles by department, status and location; candidates by how they found us; applications by stage, by
role and by candidate, a page at a time; and interview write-ups by whether they passed the candidate.

## The look

Build the screens with panel-frame-ui on a green-on-black terminal theme, with full motion.

## The judge uses

- Resources: roles at `/openings` (`title`, `department` one of `engineering`, `sales`, `design`, `support`,
  `location`, `headcount`, `closesOn` as `YYYY-MM-DD`, `status`, `applicationCount`, `hiredCount`); candidates at
  `/candidates` (`fullName`, `email`, `source` one of `referral`, `job-board`, `agency`, `careers-site`, `phone`,
  `applicationCount`); applications at `/applications` (`openingId`, `candidateId`, `coverNote`, `stage`,
  `interviewCount`, `passCount`, `averageScore`); interview write-ups at `/interviews` (`applicationId`, `score`,
  `passed`, `notes`, `interviewerId`). Each has `id`, set by the server.
- A role's `status` is one of `open`, `on-hold`, `filled`, `closed`; an application's `stage` is one of `applied`,
  `screening`, `interview`, `offer`, `hired`, `rejected`, `withdrawn`. The server sets both; a value sent when a row
  is made or changed is ignored. `interviewerId` is the user who wrote the write-up, never taken from the body.
- Moves are `POST /<path>/<id>/<move>` with no body, answering the moved row. Roles: `/hold`, `/resume`, `/fill`,
  `/close`, `/reopen`. Applications: `/screen`, `/invite`, `/offer`, `/hire`, `/reject`, `/withdraw`.
- Every collection has `GET`, `POST`, `GET /<path>/<id>`, `PATCH /<path>/<id>` and `DELETE /<path>/<id>`.
  `GET /openings/<id>/applications`, `GET /candidates/<id>/applications` and `GET /applications/<id>/interviews` list
  a row's children (404 for an unknown parent).
- Filters are query parameters: `/openings?department=`, `status`, `location`; `/candidates?source=`;
  `/applications?stage=`, `openingId`, `candidateId`; `/interviews?passed=true` (or `false`). `/applications` comes a
  page at a time as `{"items": [...], "total": <n>}`, with `limit` (20 when not given) and `offset` query parameters.
- Who is calling comes in two request headers: `x-user-id` (the user name) and `x-user-role` (the role, if any).
- Answers: 201 for a new row, 200 for reads, changes and moves, 204 with no body for a delete. 400 for bad input (a
  missing or wrong field, an unknown role, candidate or application), 401 when the caller must say who they are and
  did not, 403 when they did but may not, 404 for an unknown id, 409 for a move or change the rules refuse (and for an
  email already taken, or a role that still has applications). Every error is JSON with its message under `error`.

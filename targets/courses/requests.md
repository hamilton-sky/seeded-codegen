# Course registrar: requests

I'm the registrar of a small college. Students sign up for courses each term, and seats are limited, so we keep
waiting lists. I'd like an app for the registry office.

A course has a code that no other course uses (like MATH-201), a title, its department (math, physics, history or
art), its level (a number from 100 to 499), how many credits it is worth (1 to 6) and how many seats it has (at least one). A course
is open for sign-ups when we add it. We close sign-ups when term starts and can reopen them; once a closed course is
over we archive it, but not while anyone is still on its waiting list. Archived courses are finished. Courses are
listed by their code, a page at a time.

Students have a full name, an email (one student per address) and their year, 1 to 4.

A student signs up for an open course; a closed or archived course takes no sign-ups. While the course has a free
seat the student gets it; when it's full they go on its waiting list instead. When someone with a seat drops out, the
first person on the waiting list (whoever has waited longest) gets the seat. Someone on the waiting list can drop out
too, which gives nobody a seat. If we give a course more seats, people on its waiting list fill them, in the order they
signed up; if we give it fewer, nobody loses a seat they have, but nobody new gets one until enough people have
dropped. A dropped sign-up stays on record but counts for nothing, and can't be dropped again.

A student may carry at most 18 credits at once, counting the courses they have a seat in and the ones they're waiting
for. 400-level courses are only for students in their third or fourth year. Each course shows how many students have a
seat and how many are waiting, and each student shows the same for themselves.

A course that anyone has ever signed up for can't be deleted. Removing a student removes their sign-ups too.

I want to find courses by department, status and level, students by year, and sign-ups by status, course and student.

## The look

Build the screens with panel-frame-ui on a calm blue "ocean" theme, with no motion.

## The judge uses

- Resources: courses at `/courses` (`code`, `title`, `department` one of `math`, `physics`, `history`, `art`,
  `level`, `credits`, `capacity`, `status`, `enrolledCount`, `waitlistCount`); students at `/students` (`fullName`,
  `email`, `year`, `enrolledCount`, `waitlistCount`); sign-ups at `/enrolments` (`courseId`, `studentId`, `status`).
  Each has `id`, set by the server.
- A course's `status` is one of `open`, `closed`, `archived`; a sign-up's is one of `enrolled` (has a seat),
  `waitlisted`, `dropped`. The server sets both; a `status` sent when a row is made or changed is ignored.
- Moves are `POST /<path>/<id>/<move>` with no body, answering the moved row. Courses: `/close`, `/reopen`, `/archive`.
  Sign-ups: `/drop`.
- Courses and students have `GET`, `POST`, `GET /<path>/<id>`, `PATCH /<path>/<id>` and `DELETE /<path>/<id>`;
  sign-ups `GET`, `POST`, `GET /enrolments/<id>` and `DELETE /enrolments/<id>`. `GET /courses/<id>/enrolments` and
  `GET /students/<id>/enrolments` list a row's sign-ups, oldest first (404 for an unknown parent).
- Filters are query parameters: `/courses?department=`, `status`, `level`; `/students?year=`;
  `/enrolments?status=`, `courseId`, `studentId`. `/courses` comes a page at a time as `{"items": [...], "total": <n>}`,
  sorted by `code`, with `limit` (10 when not given) and `offset` query parameters.
- Answers: 201 for a new row, 200 for reads, changes and moves, 204 with no body for a delete. 400 for bad input (a
  missing or wrong field, an unknown course or student), 404 for an unknown id, 409 for a move or sign-up the rules
  refuse (and for a code or email already taken, or a course that has sign-ups). Every error is JSON with its message
  under `error`.

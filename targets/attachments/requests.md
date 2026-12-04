# Claims desk: requests

We are a small firm that reimburses what our staff spend on projects, and we want a simple back-office app for it.
It speaks JSON, except for file uploads and spreadsheets, which are described below.

- I keep a list of projects. A project has a `name`, which no other project shares (a clash is a conflict, 409), at
  most 80 characters. I can add one (`POST /projects`), list them (`GET /projects`), look one up
  (`GET /projects/<id>`), change one and delete one. A project that still has claims can't be deleted (409).
- Staff file a claim against a project with `POST /claims`: the `projectId`, a one-line `summary` (3 to 120
  characters), the `kind` (`travel`, `meals` or `other`; `other` unless they say otherwise), the `amount`, which must
  be more than 0 and at most 100000, and optionally some `notes`. I can list claims (`GET /claims`, with `kind` and
  `projectId` as filters), look one up (`GET /claims/<id>`), change one and delete one. A project's own claims are
  at `GET /projects/<id>/claims`.
- A claim may have a `receipt`, a PDF or a picture, up to 2 MB, and a `photo`, which has to be a picture. Neither is
  required. Both hold the `id` of a file that was uploaded first.
- I upload a file with `POST /files`, as multipart form data with the file in the part called `file`. The answer is
  201 with its `id`, `name`, `size` and `contentType`. Nothing but a file part is bad input (400); a file that is not
  what it claims to be is 400; one over the largest size any field takes (10 MB) is too large (413). I get a file
  back with `GET /files/<id>`, and its details with `GET /files/<id>/info`; a file that isn't there is not found (404).
- Naming a file that was never uploaded, a file of a type the field doesn't take, or one over the field's size is 400
  with the `field` named in the answer.
- I can download the claims as a spreadsheet with `GET /claims.csv`, narrowed the way the list is (`kind`,
  `projectId`), and the projects with `GET /projects.csv`. The first line names the columns, `id` first.
- I can load rows from a spreadsheet: `POST /projects/import` and `POST /claims/import`, sent as `text/csv`. The first
  line names the columns. A claim's `projectId` may hold the project's `name` instead of its id. The answer is 201 with
  the number `imported`. If any line is wrong, nothing at all is loaded, and the answer is 400 (or 409 for a name
  that is taken) whose `error` starts with `Line <n>` and, when it is about one value, whose `field` names it.
- We also keep signed contracts: `POST /contracts` with a `title` (at most 120 characters) and the `document`, the
  signed PDF, which is required and at most 1 MB; list, look up, change and delete them at `GET /contracts`,
  `GET /contracts/<id>`, and so on.

General rules:

- When something goes wrong I get a JSON answer with an error message under `error`.
- The server picks every `id`. Adding something answers 201 with what was added; listing, looking up and changing
  answer 200; a delete answers 204.
- Asking for something that doesn't exist says "not found" (404). Bad input says "bad request" (400).

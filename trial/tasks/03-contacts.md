# Task 3: Contacts API with paging

I need an address book.

- A contact has `id`, `name` (required, non-blank), `email` (required, must look like an email: something@something.tld), and `phone` (optional string).
- `POST /contacts` creates one (201). `GET /contacts/:id`, `DELETE /contacts/:id` (204).
- `GET /contacts` returns `{"items": [...], "total": N}` sorted by name A to Z (case-insensitive). It accepts `limit` (default 20, max 100) and `offset` (default 0). A limit or offset that isn't a non-negative integer, or a limit over 100, returns 400.

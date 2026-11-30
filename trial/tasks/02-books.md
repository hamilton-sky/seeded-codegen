# Task 2: Bookstore catalog API

I need a catalog of books.

- A book has `id`, `title`, `author`, `isbn`, and `price` (a number, 0 or more). All fields except `id` are required on create.
- `POST /books` creates a book (201). ISBNs must be unique: creating a second book with the same ISBN returns 409.
- `GET /books` lists books. `GET /books?author=Name` returns only that author's books (exact match).
- `GET /books/:id`, `PATCH /books/:id` (update any subset of fields, same validation, ISBN still unique), `DELETE /books/:id` (204).

# Books: requests

I need a catalog of books for a bookstore, at `/books`.

- A book has a `title`, an `author`, an ISBN (`isbn`) and a `price`. The price is a number, 0 or more. All
  of them are required when I add a book. The server gives each book its own `id`.
- No two books may share an ISBN. Adding a second book with an ISBN that is already taken is refused as a
  conflict (409).
- I can list all books, or only the books by one author when I name that author exactly, with the query
  parameter `author` (`/books?author=<name>`).
- I can look up one book, change any of its details (the same rules apply, and the ISBN must still be
  unique), and delete it.

General rules:

- Requests and answers are JSON. When something goes wrong I get a JSON answer with an error message under
  `error`.
- Adding a book answers 201 with the new book. Listing, looking up and changing answer 200.
- A delete that succeeds answers 204 with no body.
- Asking for a book that doesn't exist says "not found" (404). Bad input says "bad request" (400).

# Library tags: requests

I run a small library and want a catalog I can search. Books sit on shelves and carry tags.

- A shelf has a `code` (unique, 20 characters at most) and a `room`. Shelves live at `/shelves`.
- A tag has a `name`, unique, 1 to 40 characters. Tags live at `/tags`.
- A book, at `/books`, has a `title`, an `author`, a number of `pages` (1 to 5000), a `price` (0 to 1000), an
  optional date it was `publishedOn`, and a `status`: available, reserved or lost (available when I say
  nothing). Every book sits on one shelf (`shelfId`), and a shelf that still has books cannot be deleted.
- A book can have any number of tags, and a tag can be on any number of books. When I add or change a book I
  give the ids of its tags as `tagIds`; changing it replaces the whole set. An id that is not a tag is
  refused, naming `tagIds`. Every book I get back shows its `tagIds`.
- Deleting a tag takes it off its books; deleting a book takes it off its tags. Neither deletes the other.
- I can ask for the books of one tag, and the tags of one book.

Finding books:

- A search box: `/books?q=` finds the books whose title or author contains what I typed, whatever the case.
  Several words must all be found. What I type is plain text: `50%` or `a_b` mean exactly that.
- Filters on the list: by status (one or several), by shelf, by tag, by a range of pages, of price, or of
  publication date (both ends included, and either end may be left out), and by part of the author's name.
- Sorting the list by title, author, pages, price or publication date, either way. Books without a value sort
  last. Anything else is refused.
- The books page has a search box, these filters and a sort, and showing no matches says so and offers to clear
  the filters. A book's form picks its tags from a list, and its page and table show them.

General rules:

- Requests and answers are JSON. When something goes wrong I get a JSON answer with an error message under
  `error`, and the field it is about under `field` when there is one.
- Adding answers 201, listing, looking up and changing 200, a delete 204 with no body. Unknown ids are 404; bad
  input is 400.

Lists, the way the API says them:

- A list answers `{ items, total }`, where `total` counts the books that matched. `limit` and `offset` page it,
  as everywhere.
- The parameters: `q` (search), `status` (repeat it for several), `shelfId`, `tagIds`, `pagesMin` and `pagesMax`,
  `priceMin` and `priceMax`, `publishedOnMin` and `publishedOnMax`, `authorContains`, and `sort` (`title`,
  `-pages`). A value that is not a number or a date where one is needed is a 400 whose `field` is that parameter.

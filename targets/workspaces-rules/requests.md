# A venue, a library and a volunteer rota for several companies: requests

Several companies use one app for their rooms and bookings, their books and their volunteer shifts. Each company has its
own workspace and must never see another company's rows, not in a list, not through a search, a filter, a sort or a CSV
export, not by guessing an address. People sign up with their email and a password and get a workspace of their own, where
they are the admin.

A room has a name (a company cannot have two rooms called the same, whatever the case; two companies may both have a
"Blue") and a number of seats. A room can be archived and restored, and archived rooms are out of the list. Rooms can be
exported to and imported from a spreadsheet.

A booking is for a guest in a room, from one date to a later one, and gets a number like BK-0001 that counts up inside
each company (every company starts at 1). A room cannot be booked twice for dates that overlap, and a guest cannot book
two stays that start on the same day. A room of another company cannot be booked.

A shift has a title and a number of places. Volunteers sign up for a shift, and a shift that is full takes nobody else.

A book has a title, an author, a number of pages, a status (available or lost) and an optional cover image. Books are
found by a word of the title or the author, filtered by status, by author and by a range of pages, sorted by title or
pages, and put under tags. A tag belongs to the company that made it, and a book cannot carry another company's tag.
Books can be exported to and imported from a spreadsheet.

Every change is kept in a history, with who did it and what the fields were before and after: archiving and restoring a
room, a change of a book's tags and a spreadsheet import are in it too.

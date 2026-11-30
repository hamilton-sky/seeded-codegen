# Contacts: requests

I need an address book, at /contacts.

- A contact has a name, an email address and, if I want, a phone number. The name is required and can't
  be blank. The email is required and must look like an email address (something@something.tld). The server
  gives each contact its own id.
- I can add a contact, look one up and delete one.
- The list of contacts is sorted by name from A to Z, without caring about upper or lower case. It comes in
  pages: I can say how many contacts I want (20 if I don't say, never more than 100) and how many to skip
  (none if I don't say). Each page tells me the total number of contacts too. Asking for a page size or a
  skip that isn't a whole number of 0 or more, or a page size over 100, is bad input.

General rules:

- Requests and answers are JSON. When something goes wrong I get a JSON answer with an error message.
- Asking for a contact that doesn't exist says "not found" (404). Bad input says "bad request" (400).

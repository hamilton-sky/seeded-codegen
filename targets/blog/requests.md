# Blog: requests

I need a small blog backend with authors (at /authors) and posts (at /posts).

- An author has a name, which is required. I can add an author, list all authors, look one up and delete
  one.
- A post belongs to an author and has a title and a body, all required, and says whether it is published
  (not published unless I say so). A post must name an author who exists; if not, it is bad input.
- I can add a post, look one up, change parts of it and delete it.
- I can list all posts, or only the published ones.
- I can list one author's posts. Asking for the posts of an author who doesn't exist says "not found".
- Deleting an author who still has posts is refused as a conflict (409). An author with no posts can be
  deleted.

General rules:

- Requests and answers are JSON. When something goes wrong I get a JSON answer with an error message.
- The server picks every id. Asking for something that doesn't exist says "not found" (404). Bad input
  says "bad request" (400).

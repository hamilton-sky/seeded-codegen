# Task 5: Blog API with authors and posts

I need a small blog backend with two related resources.

- An author has `id` and `name` (required). `POST /authors` (201), `GET /authors`, `GET /authors/:id`, `DELETE /authors/:id`.
- A post has `id`, `authorId` (required, must be an existing author), `title` (required), `body` (required), and `published` (boolean, default false). `POST /posts` (201; 400 if the author doesn't exist), `GET /posts/:id`, `PATCH /posts/:id`, `DELETE /posts/:id` (204).
- `GET /posts` lists posts; `GET /posts?published=true` returns only published ones.
- `GET /authors/:id/posts` lists that author's posts (404 if the author doesn't exist).
- Deleting an author who still has posts returns 409. Deleting an author with no posts returns 204.

# Task 1: Todo list API

I need a simple todo API.

- `POST /todos` with `{"title": "..."}` creates a todo. Title is required and can't be blank. It returns 201 and the todo: `id`, `title`, `completed` (false by default).
- `GET /todos` lists all todos. `GET /todos/:id` gets one.
- `PUT /todos/:id` replaces title and completed. Both are required.
- `DELETE /todos/:id` deletes it and returns 204.

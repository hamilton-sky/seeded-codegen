# Todo: requests

I need a simple todo list I can use over HTTP, at /todos.

- I can add a todo by giving it a title. The title is required and can't be blank. A new todo is not
  completed unless I say so. I get back the todo with an id the server picked, its title and whether it is
  completed.
- I can see all my todos, and look up one todo by its id.
- I can replace a todo's title and completed state. I must give both.
- I can delete a todo. After that it is gone.

General rules:

- Requests and answers are JSON. When something goes wrong I get a JSON answer with an error message.
- Asking for a todo that doesn't exist says "not found" (404). Bad input says "bad request" (400).

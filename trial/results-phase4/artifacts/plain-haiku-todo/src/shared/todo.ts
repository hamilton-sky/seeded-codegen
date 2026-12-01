import { z } from "zod";

export interface Todo {
  id: string;
  title: string;
  completed: boolean;
}

const title = z
  .string({
    error: (issue) => (issue.input === undefined ? "title is required" : "title must be text"),
  })
  .trim()
  .min(1, { error: "title can't be blank" });

const completed = z.boolean({ error: "completed must be true or false" });

// A new todo is not completed unless the request says so.
export const createTodoSchema = z.object({
  title,
  completed: completed.default(false),
});

// Replacing a todo needs both fields.
export const replaceTodoSchema = z.object({
  title,
  completed,
});

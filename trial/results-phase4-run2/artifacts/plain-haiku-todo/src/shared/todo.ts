import { z } from "zod";

export const todoTitleSchema = z.string().trim().min(1, "must not be blank");

// POST /todos: completed is optional and defaults to false.
export const createTodoSchema = z.object({
  title: todoTitleSchema,
  completed: z.boolean().default(false),
});

// PUT /todos/:id: both fields are required.
export const replaceTodoSchema = z.object({
  title: todoTitleSchema,
  completed: z.boolean(),
});

export interface Todo {
  id: string;
  title: string;
  completed: boolean;
}

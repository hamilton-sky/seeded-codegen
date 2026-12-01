import { z } from "zod";

const title = z
  .string({ error: "Title is required" })
  .refine((value) => value.trim().length > 0, { message: "Title must not be blank" });

export const createTodoSchema = z.object({
  title,
  completed: z.boolean({ error: "Completed must be true or false" }).optional().default(false),
});

export const replaceTodoSchema = z.object({
  title,
  completed: z.boolean({ error: "Completed is required and must be true or false" }),
});

export type CreateTodo = z.input<typeof createTodoSchema>;
export type ReplaceTodo = z.infer<typeof replaceTodoSchema>;

export type Todo = {
  id: string;
  title: string;
  completed: boolean;
};

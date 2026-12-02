import { z } from "zod";

const title = z
  .string({ error: "Title is required" })
  .refine((value) => value.trim().length > 0, { message: "Title can't be blank" });

export const createTodoSchema = z.object({
  title,
  completed: z.boolean({ error: "Completed must be true or false" }).optional(),
});

export const replaceTodoSchema = z.object({
  title,
  completed: z.boolean({ error: "Completed is required and must be true or false" }),
});

export type CreateTodo = z.infer<typeof createTodoSchema>;
export type ReplaceTodo = z.infer<typeof replaceTodoSchema>;

export type Todo = {
  id: string;
  title: string;
  completed: boolean;
};

import { z } from "zod";
import { requiredText } from "./text.ts";

export const authorInput = z.object({
  name: requiredText("Name is required"),
});

export type AuthorInput = z.output<typeof authorInput>;

import { z } from "zod";

export const projectStatuses = ["open", "closed"] as const;
export type ProjectStatus = (typeof projectStatuses)[number];

/** Body of POST /projects. A `status` sent here is ignored: every project starts open. */
export const projectCreateSchema = z.object({
  name: z
    .string({ error: "name is required" })
    .trim()
    .min(1, { error: "name is required" }),
});
export type ProjectCreate = z.infer<typeof projectCreateSchema>;

export type Project = {
  id: string;
  name: string;
  status: ProjectStatus;
};

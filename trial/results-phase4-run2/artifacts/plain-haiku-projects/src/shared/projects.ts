import { z } from "zod";

export const PROJECT_STATUSES = ["open", "closed"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export interface Project {
  id: string;
  name: string;
  status: ProjectStatus;
}

// A `status` sent when creating a project is ignored, so the schema does not name it.
export const createProjectSchema = z.object({
  name: z.string({ error: "Name is required" }).trim().min(1, "Name is required"),
});

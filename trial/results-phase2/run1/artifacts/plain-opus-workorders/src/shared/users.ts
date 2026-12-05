export const ROLES = ["technician", "supervisor"] as const;
export type Role = (typeof ROLES)[number];

export interface Caller {
  userId: string | null;
  role: Role | null;
}

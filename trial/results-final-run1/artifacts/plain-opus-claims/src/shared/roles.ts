export const ROLES = ["adjuster", "finance", "manager"] as const;
export type Role = (typeof ROLES)[number];

export type Caller = { userId: string; role: Role | null };

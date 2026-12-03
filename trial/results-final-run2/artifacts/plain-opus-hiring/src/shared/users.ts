export const staffRoles = ["recruiter", "interviewer", "manager"] as const;
export type StaffRole = (typeof staffRoles)[number];

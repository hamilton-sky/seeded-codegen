export const departments = ["engineering", "sales", "design", "support"] as const;
export type Department = (typeof departments)[number];

export const openingStatuses = ["open", "on-hold", "filled", "closed"] as const;
export type OpeningStatus = (typeof openingStatuses)[number];

export const sources = ["referral", "job-board", "agency", "careers-site"] as const;
export type Source = (typeof sources)[number];

export const stages = [
  "applied",
  "screening",
  "interview",
  "offer",
  "hired",
  "rejected",
  "withdrawn",
] as const;
export type Stage = (typeof stages)[number];

export const staffRoles = ["recruiter", "interviewer", "manager"] as const;
export type StaffRole = (typeof staffRoles)[number];

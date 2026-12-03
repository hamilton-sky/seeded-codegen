import { departments, sources } from "../shared/enums.ts";

// "server" fields are set by the API and are never sent from a form.
export type FieldKind = "text" | "email" | "longtext" | "number" | "boolean" | "enum" | "ref" | "server";

export interface FieldDef {
  name: string;
  kind: FieldKind;
  options?: readonly string[];
  ref?: string;
  optional?: boolean;
  immutable?: boolean;
}

export interface FilterDef {
  name: string;
  kind: "text" | "boolean";
}

export interface ActionDef {
  name: string;
  label: string;
}

export interface ChildDef {
  path: string;
  parentField: string;
}

export interface ResourceDef {
  path: string;
  display?: string;
  fields: FieldDef[];
  filters: FilterDef[];
  actions: ActionDef[];
  children: ChildDef[];
  paginated: boolean;
}

const openings: ResourceDef = {
  path: "openings",
  display: "title",
  paginated: false,
  fields: [
    { name: "title", kind: "text" },
    { name: "department", kind: "enum", options: departments },
    { name: "location", kind: "text" },
    { name: "headcount", kind: "number" },
    { name: "closesOn", kind: "text", optional: true },
    { name: "status", kind: "server" },
    { name: "applicationCount", kind: "server" },
    { name: "hiredCount", kind: "server" },
  ],
  filters: [
    { name: "department", kind: "text" },
    { name: "status", kind: "text" },
    { name: "location", kind: "text" },
  ],
  actions: [
    { name: "hold", label: "Hold" },
    { name: "resume", label: "Resume" },
    { name: "fill", label: "Fill" },
    { name: "close", label: "Close" },
    { name: "reopen", label: "Reopen" },
  ],
  children: [{ path: "applications", parentField: "openingId" }],
};

const candidates: ResourceDef = {
  path: "candidates",
  display: "fullName",
  paginated: false,
  fields: [
    { name: "fullName", kind: "text" },
    { name: "email", kind: "email" },
    { name: "source", kind: "enum", options: sources },
    { name: "phone", kind: "text", optional: true },
    { name: "applicationCount", kind: "server" },
  ],
  filters: [{ name: "source", kind: "text" }],
  actions: [],
  children: [{ path: "applications", parentField: "candidateId" }],
};

const applications: ResourceDef = {
  path: "applications",
  paginated: true,
  fields: [
    { name: "openingId", kind: "ref", ref: "openings", immutable: true },
    { name: "candidateId", kind: "ref", ref: "candidates", immutable: true },
    { name: "coverNote", kind: "text", optional: true },
    { name: "stage", kind: "server" },
    { name: "interviewCount", kind: "server" },
    { name: "passCount", kind: "server" },
    { name: "averageScore", kind: "server" },
  ],
  filters: [
    { name: "stage", kind: "text" },
    { name: "openingId", kind: "text" },
    { name: "candidateId", kind: "text" },
  ],
  actions: [
    { name: "screen", label: "Screen" },
    { name: "invite", label: "Invite" },
    { name: "offer", label: "Offer" },
    { name: "hire", label: "Hire" },
    { name: "reject", label: "Reject" },
    { name: "withdraw", label: "Withdraw" },
  ],
  children: [{ path: "interviews", parentField: "applicationId" }],
};

const interviews: ResourceDef = {
  path: "interviews",
  paginated: false,
  fields: [
    { name: "applicationId", kind: "ref", ref: "applications", immutable: true },
    { name: "score", kind: "number" },
    { name: "passed", kind: "boolean" },
    { name: "notes", kind: "longtext", optional: true },
    { name: "interviewerId", kind: "server" },
  ],
  filters: [{ name: "passed", kind: "boolean" }],
  actions: [],
  children: [],
};

export const resources: ResourceDef[] = [openings, candidates, applications, interviews];

export function findResource(path: string): ResourceDef | undefined {
  return resources.find((resource) => resource.path === path);
}

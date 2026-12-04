// The workspace calls of the UI: /api/workspaces and GET /audit, as JSON over fetch. No DOM here, so node --test can
// run it. Copied as is into a --ui app (src/web/runtime/workspaces.ts) only when the spec says `auth.workspaces` or `audit`.
import { request } from "./api.ts";

/** Where the Workspaces page lives, under the UI. */
export const WORKSPACES_PATH = "/ui/workspaces";

/** One workspace the person is in, with their role there. */
export type WorkspaceItem = { id: string; name: string; role: string | null };
/** The person's workspaces and the one open now (null: none). */
export type MyWorkspaces = { active: string | null; items: WorkspaceItem[] };
/** A person in the open workspace. */
export type Member = { userId: string; name?: string; email?: string; role: string | null };

/** One entry of the audit log, as GET /audit answers it. */
export type AuditEntry = {
  id?: string;
  at: string;
  actorId: string | null;
  actorRole: string | null;
  workspaceId: string | null;
  resource: string;
  rowId: string;
  action: string;
  changed: string[];
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

const call = <T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> => request<T>(method, path, body);

export const fetchWorkspaces = (): Promise<MyWorkspaces> => call("GET", "/api/workspaces");
export const createWorkspace = (name: string): Promise<WorkspaceItem> => call("POST", "/api/workspaces", { name });
export const switchWorkspace = (workspaceId: string): Promise<void> => call("POST", "/api/workspaces/switch", { workspaceId });
export const fetchMembers = (): Promise<Member[]> => call("GET", "/api/workspaces/members");
export const addMember = (email: string, role?: string): Promise<Member> => call("POST", "/api/workspaces/members", role === undefined || role === "" ? { email } : { email, role });

/** The entries of one row, newest first. 403 for someone the audit rule does not let read the log. */
export async function fetchHistory(resource: string, id: string): Promise<AuditEntry[]> {
  const body = await call<{ items: AuditEntry[] }>("GET", `/audit?resource=${encodeURIComponent(resource)}&id=${encodeURIComponent(id)}&limit=200`);
  return body.items;
}

/** "title: Plan -> Plan it" lines for an entry: each changed field with its value before and after. */
export function describeChange(e: AuditEntry): string {
  const show = (v: unknown): string => (v === null || v === undefined ? "none" : typeof v === "string" ? v : JSON.stringify(v));
  if (e.action === "create") return "created";
  if (e.action === "delete") return "deleted";
  return e.changed.map((k) => `${k}: ${show(e.before?.[k])} -> ${show(e.after?.[k])}`).join("; ");
}

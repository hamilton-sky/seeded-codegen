// The workspace and audit tests, decided once from the model: which tests an app with `auth.workspaces` or `audit`
// gets and what each is called. Both backends' test renderers (src/backend/render-workspace-tests.ts,
// render-tests-workspaces.ts, render-tests-workspace-rules.ts and the Python counterparts in
// src/backend/python/render-pytest-workspaces.ts) write the cases this module lists, so the two apps carry the same
// tests under the same titles and a case added here appears in both. What a case does is each renderer's: only the
// decision and the title live here.
import { hasWorkspaces, isAudited, type ApiModel, type ModelField, type ModelResource } from "./api-model";
import { fileFieldsOf } from "./files";
import { numberRule } from "./rules";
import { ruleScenarios, type Scenario, type Step } from "./rule-scenarios";

/** The titles of the tests of the workspace routes (test/workspaces.test.ts, tests/test_workspaces.py). */
export const WORKSPACE_TITLES = {
  nobody: "nobody signed in can neither list, create, switch nor add people",
  create: "a person creates a workspace, becomes its admin, and it is the one they have open",
  switching: "switching opens a workspace the person is in, for that session only, and never one they are not in",
  members: "an admin adds a person by the email of their account; nobody else can, and the role must be one the app has",
  signUp: "a person who signs up gets a workspace of their own, as its admin, already open",
} as const;

export type WorkspaceCaseId = keyof typeof WORKSPACE_TITLES;

/** The tests of the workspace routes, in order: the sign-up one only when the app has the password provider. */
export function workspaceCases(model: ApiModel): { id: WorkspaceCaseId; title: string }[] {
  const ids: WorkspaceCaseId[] = ["nobody", "create", "switching", "members", ...(model.auth?.providers?.includes("password") ? (["signUp"] as const) : [])];
  return ids.map((id) => ({ id, title: WORKSPACE_TITLES[id] }));
}

/** The titles of the guard that reads the generated routers (test/workspace-scope.test.ts, tests/test_workspace_scope.py). */
export const SCOPE_TITLES = {
  everyQuery: "every query on a resource's rows goes through scoped(), in every router",
  byId: "no router reads a row by id alone",
  jobs: "the one query that is not in a workspace is the jobs' list of rows to move, and each row is worked on in its own",
} as const;

/** The titles of the audit log's own tests (test/audit.test.ts, tests/test_audit.py). */
export const AUDIT_TITLES = {
  entry: "an entry holds who, when, which row and what changed, and an update keeps only the changed fields",
  transaction: "an entry is written in the change's transaction: a change that is undone leaves none, one that commits keeps it",
  appendOnly: "the database refuses to change or remove an entry, from any query",
  route: "the audit route has no way to change an entry, and only a reader may read the log",
  filters: "the log can be filtered by resource, row, user and action, newest first",
  workspace: "a workspace's reader sees that workspace's entries only",
} as const;

export type AuditCaseId = keyof typeof AUDIT_TITLES;

/** The audit log's own tests, in order: the workspace one only for an app with workspaces. */
export function auditCases(model: ApiModel): { id: AuditCaseId; title: string }[] {
  const ids: AuditCaseId[] = ["entry", "transaction", "appendOnly", "route", "filters", ...(hasWorkspaces(model) ? (["workspace"] as const) : [])];
  return ids.map((id) => ({ id, title: AUDIT_TITLES[id] }));
}

/** The names of the routes that act on one row (`POST /:id/<name>`). */
export const actionNames = (r: ModelResource): string[] => [...(r.sm?.transitions ?? []).map((t) => t.name), ...(r.actions ?? []).map((a) => a.name), ...r.counters.map((c) => c.action)];

type Join = ModelResource["joins"][number];
type Filter = ModelResource["filterSpecs"][number];
type Transition = NonNullable<ModelResource["sm"]>["transitions"][number];
type Aggregate = ModelResource["aggs"][number];

/** One workspace test of one resource, with what a renderer needs to write it. */
export type WorkspaceCase = { title: string } & (
  | { id: "isolateRow" }
  | { id: "isolateList" }
  | { id: "isolateFilter"; field: string }
  | { id: "isolateRef"; field: ModelField; parent: ModelResource; onUpdate: boolean }
  | { id: "isolateAggregate"; aggregate: Aggregate; child: ModelResource }
  | { id: "isolateUnique" }
  | { id: "search" }
  | { id: "filter"; filter: Filter }
  | { id: "sort" }
  | { id: "csvExport" }
  | { id: "csvImport" }
  | { id: "csvImportRef"; field: ModelField; parent: ModelResource }
  | { id: "csvImportAudit" }
  | { id: "linkRefused"; join: Join; target: ModelResource }
  | { id: "linkListed"; join: Join; target: ModelResource }
  | { id: "linkAudit"; join: Join; target: ModelResource }
  | { id: "file"; field: ModelField }
  | { id: "number"; field: ModelField }
  | { id: "rule"; scenario: Scenario; index: number; away: string[] }
  | { id: "archive" }
  | { id: "archiveAudit" }
  | { id: "auditCreate" }
  | { id: "auditUpdate" }
  | { id: "auditDelete" }
  | { id: "auditTransition"; transition: Transition }
);

/** Names the rows (`as`) that a scenario's steps made of resource `name`, before step `i`. */
function earlierRows(steps: Step[], i: number, name: string): string[] {
  const out: string[] = [];
  for (const s of steps.slice(0, i)) if ((s.kind === "make" || s.kind === "create") && s.resource === name && s.as) out.push(s.as);
  return out;
}

/**
 * Every scenario whose rule refuses a create (409 or 400: unique, no overlap, capacity) that can be rerun with the rows it
 * conflicts with in another workspace: the same create then succeeds, because a rule looks only at its own workspace's rows.
 */
function ruleCases(r: ModelResource, model: ApiModel): WorkspaceCase[] {
  const out: WorkspaceCase[] = [];
  for (const sc of ruleScenarios(r, model)) {
    const i = sc.steps.findIndex((s) => s.kind === "create" && s.resource === r.name && (s.expect.status === 409 || s.expect.status === 400) && s.expect.message !== undefined);
    if (i < 0) continue;
    const away = earlierRows(sc.steps, i, r.name);
    if (!away.length || sc.steps.slice(0, i + 1).some((x) => !["make", "create", "dbset"].includes(x.kind))) continue;
    out.push({ id: "rule", title: `${sc.title} (in another workspace's rows the same data is no conflict)`, scenario: sc, index: i, away });
  }
  return out;
}

/** The workspace tests of one resource: isolation, the Phase 2 features at the workspace boundary, then the audit entries, in order. */
export function workspaceResourceCases(r: ModelResource, model: ApiModel): WorkspaceCase[] {
  const T = r.name;
  const ops = new Set(r.operations);
  const find = (name: string): ModelResource => model.resources.find((x) => x.name === name)!;
  const out: WorkspaceCase[] = [];
  if (hasWorkspaces(model)) {
    if (ops.has("get") || ops.has("update") || ops.has("delete") || actionNames(r).length)
      out.push({ id: "isolateRow", title: `${T}: a row of another workspace is not found to get, update, replace, delete or act on, and is left as it was` });
    if (ops.has("list")) {
      out.push({ id: "isolateList", title: `${T}: the list holds only the open workspace's rows, and each workspace sees its own` });
      for (const f of r.filterSpecs.filter((x) => x.match === "exact" && x.link !== true).map((x) => x.field)) out.push({ id: "isolateFilter", field: f, title: `${T}: filtering by ${f} never finds a row of another workspace` });
    }
    for (const f of r.allFields.filter((x) => x.isRef)) {
      const parent = find(f.isRef!.resource);
      const onUpdate = ops.has("update") && !f.immutable;
      out.push({ id: "isolateRef", field: f, parent, onUpdate, title: `${T}: a ${f.name} naming a ${parent.name} of another workspace is 400, on create${onUpdate ? " and on update" : ""}` });
    }
    for (const a of r.aggs) {
      const child = find(a.child);
      out.push({ id: "isolateAggregate", aggregate: a, child, title: `${T}: the ${a.name} aggregate does not count a ${child.name} of another workspace` });
    }
    if (r.allFields.some((x) => x.unique) && (r.hooks ?? []).length === 0) out.push({ id: "isolateUnique", title: `${T}: a unique value taken in another workspace is free in this one, and taken once used here` });

    // The Phase 2 features at the workspace boundary.
    if (ops.has("list")) {
      if (r.searchFields.length) out.push({ id: "search", title: `${T}: ?q= never finds a row of another workspace` });
      for (const f of r.filterSpecs.filter((x) => !x.link && x.match !== "exact")) out.push({ id: "filter", filter: f, title: `${T}: the ${f.match} filter on ${f.field} never finds a row of another workspace` });
      if (r.sortFields.length) out.push({ id: "sort", title: `${T}: sorting never brings in a row of another workspace` });
    }
    if (r.csv) {
      if (r.csv.export) out.push({ id: "csvExport", title: `${T}: the CSV export holds only the open workspace's rows` });
      if (r.csv.import && !r.hooks?.length && !r.sm) {
        out.push({ id: "csvImport", title: `${T}: a CSV import creates its rows in the open workspace only` });
        for (const f of r.allFields.filter((x) => x.isRef)) {
          const parent = find(f.isRef!.resource);
          out.push({ id: "csvImportRef", field: f, parent, title: `${T}: a CSV import cannot name a ${parent.name} of another workspace in ${f.name}` });
        }
        if (isAudited(model, r)) out.push({ id: "csvImportAudit", title: `${T}: a CSV import leaves an audit entry for every row it created` });
      }
    }
    for (const j of r.joins) {
      const target = find(j.target);
      out.push(
        { id: "linkRefused", join: j, target, title: `${T}: ${j.field} cannot link a ${target.name} of another workspace, on create or on update` },
        { id: "linkListed", join: j, target, title: `${T}: the ${j.field} of a row lists only the open workspace's ${target.path}` },
      );
      if (isAudited(model, r)) out.push({ id: "linkAudit", join: j, target, title: `${T}: a change of ${j.field} leaves an audit entry with the ids before and after` });
    }
    for (const f of fileFieldsOf(r)) out.push({ id: "file", field: f, title: `${T}: ${f.name} cannot name a file uploaded in another workspace, which is not served here either` });
    // Another workspace's row is made through its own API, so the resource must not need a parent the open workspace made.
    const rule = numberRule(r);
    if (rule && !r.allFields.some((f) => f.isRef) && !(r.hooks ?? []).length) out.push({ id: "number", field: rule.field, title: `${T}: each workspace numbers its own ${rule.field.name} from the start` });
    out.push(...ruleCases(r, model));
    if (r.archive) {
      out.push({ id: "archive", title: `${T}: a row of another workspace cannot be archived or restored, and its archive is not listed here` });
      if (isAudited(model, r)) out.push({ id: "archiveAudit", title: `${T}: archive and restore leave audit entries` });
    }
  }
  if (isAudited(model, r)) {
    out.push({ id: "auditCreate", title: `${T}: a create leaves one audit entry with who, where and the whole row` });
    if (ops.has("update")) out.push({ id: "auditUpdate", title: `${T}: an update leaves an entry with only the fields it changed, before and after` });
    if (ops.has("delete")) out.push({ id: "auditDelete", title: `${T}: a delete leaves an entry with the row as it was, and the entries of the row stay` });
    for (const t of r.sm?.transitions ?? [])
      if (t.from.includes(r.sm!.initial) && t.guards.length === 0) out.push({ id: "auditTransition", transition: t, title: `${T}: ${t.name} leaves an entry named ${t.name} that changed ${r.sm!.field}` });
  }
  return out;
}

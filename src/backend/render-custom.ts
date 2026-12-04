// Renders the stub of src/server/<kebab>.custom.ts for each resource that declares hooks or custom actions: the
// hand-written half of the app. build.ts writes a stub only when the file does not exist yet, and never again.
// A stub hook does nothing; a stub action answers 501, so a rule nobody wrote fails visibly.
import { declaresCustom, type ApiModel, type ModelResource } from "../model/api-model";
import { exportName } from "../http/business";
import { actionExportName, HOOK_NAMES, type HookName } from "../http/spec";
import { kebab, tableSqlName } from "./names";
import { JOBS_CUSTOM, renderJobsStub } from "./render-jobs";

export { declaresCustom };

/** The custom file's path in the app. */
export const customPath = (r: ModelResource): string => `src/server/${kebab(r.name)}.custom.ts`;

/** The test stub's path in the app: `test/<kebab>.custom.test.ts`. */
export const customTestPath = (r: ModelResource): string => `test/${kebab(r.name)}.custom.test.ts`;

/** The line of a custom file's header that says what the hooks may set (nothing when `hookSets` is absent). */
const hookSetsNote = (r: ModelResource): string[] =>
  r.hookSets === undefined
    ? [`// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.`]
    : [`// hookSets: ${r.hookSets.length ? r.hookSets.join(", ") : "(none)"}. The generated tests assert these fields for presence and type only.`];

/** The routes the resource has that write the row: what beforeUpdate and afterUpdate run on. */
function updateRoutes(r: ModelResource): string {
  const routes = [
    ...(r.operations.includes("replace") ? [`PUT /${r.path}/:id`] : []),
    ...(r.operations.includes("update") ? [`PATCH /${r.path}/:id`] : []),
    ...r.counters.map((c) => `POST /${r.path}/:id/${c.action}`),
  ];
  return routes.join(", ");
}

/** One hook's doc comment and no-op body. */
function hook(name: HookName, r: ModelResource, inputs: string): string[] {
  const T = r.name;
  switch (name) {
    case "beforeCreate":
      return [
        `/**`,
        ` * Runs on POST /${r.path} after the body validated, before the insert. Return the input to insert, as is or`,
        ` * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the`,
        ` * transaction this hook and the insert share.`,
        ` */`,
        `export async function beforeCreate(input: Create${T}, _ctx: HookContext): Promise<Create${T}> {`,
        `  return input;`,
        `}`,
      ];
    case "afterCreate":
      return [
        `/**`,
        ` * Runs on POST /${r.path} after the insert, with the stored row. For follow-up work, such as settling a field`,
        ` * only the server sets: the response is the row as stored after this hook, read again. An error thrown here`,
        ` * answers the request with it and undoes the insert: the hook and the insert run in one transaction (ctx.db).`,
        ` */`,
        `export async function afterCreate(_row: ${T}, _ctx: HookContext): Promise<void> {`,
        `}`,
      ];
    case "beforeUpdate":
      return [
        `/**`,
        ` * Runs on ${updateRoutes(r)}`,
        ` * after the body validated, before anything is written, with the current row and the change.`,
        ` * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction`,
        ` * this hook and the write share.`,
        ` */`,
        `export async function beforeUpdate(_row: ${T}, _change: Change<${inputs}>, _ctx: HookContext): Promise<void> {`,
        `}`,
      ];
    case "afterUpdate":
      return [
        `/**`,
        ` * Runs on ${updateRoutes(r)}`,
        ` * after the write, with the stored row and the row before. For follow-up work.`,
        ` * An error thrown here answers the request with it and undoes the write: the hook and the write run in one`,
        ` * transaction (ctx.db).`,
        ` */`,
        `export async function afterUpdate(_row: ${T}, _before: ${T}, _ctx: HookContext): Promise<void> {`,
        `}`,
      ];
    case "beforeDelete":
      return [
        `/**`,
        ` * Runs on DELETE /${r.path}/:id with the current row, before the delete. Throw new HttpError(status, message) to`,
        ` * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.`,
        ` */`,
        `export async function beforeDelete(_row: ${T}, _ctx: HookContext): Promise<void> {`,
        `}`,
      ];
  }
}

function renderStub(r: ModelResource): string {
  const T = r.name;
  const hooks = r.hooks ?? [];
  const actions = r.actions ?? [];
  const has = (h: HookName): boolean => hooks.includes(h);
  const updateInputs = [...(r.operations.includes("replace") ? [`Replace${T}`] : []), ...(r.operations.includes("update") ? [`Update${T}`] : [])];
  const inputs = updateInputs.length ? updateInputs.join(" | ") : "never";

  const shared = [...(has("beforeCreate") ? [`Create${T}`] : []), ...(has("beforeUpdate") ? updateInputs : [])];
  const effects = r.sm?.transitions.filter((t) => t.effect) ?? [];
  const usesRow = actions.length > 0 || effects.length > 0 || hooks.some((h) => h !== "beforeCreate");
  const runtime = [...(has("beforeUpdate") ? ["Change"] : []), "HookContext"];

  const out: string[] = [
    `// Hand-written rules for ${T}: the hooks the generated router calls and the handlers of its custom actions.`,
    `// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown`,
    `// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.`,
    ...(hooks.length ? hookSetsNote(r) : []),
  ];
  if (usesRow) out.push(`import type { ${T} } from "../db/${kebab(T)}-schema.ts";`);
  if (shared.length) out.push(`import type { ${shared.join(", ")} } from "../shared/${kebab(T)}.ts";`);
  // Every before* hook's comment and every action's body says to throw it; an after*-only stub never mentions it.
  if (actions.length || effects.length || hooks.some((h) => h.startsWith("before"))) out.push(`import { HttpError } from "./http.ts";`);
  out.push(`import type { ${runtime.join(", ")} } from "./hooks.ts";`);

  for (const h of HOOK_NAMES.filter(has)) out.push(``, ...hook(h, r, inputs));
  for (const a of actions) {
    out.push(
      ``,
      `/**`,
      ` * POST /${r.path}/:id/${a.name}${a.label === undefined ? "" : ` (${JSON.stringify(a.label).replace(/\*\//g, "*\\/")})`}: runs with the row (404 before this when there is none),`,
      ` * the request body and the context (ctx.db is the transaction the action runs in; a throw undoes its writes);`,
      ` * the response is the row it returns.`,
      ` */`,
      `export async function ${actionExportName(a.name)}(_row: ${T}, _body: unknown, _ctx: HookContext): Promise<${T}> {`,
      `  throw new HttpError(501, ${JSON.stringify(`${a.name} is not implemented: write it in ${customPath(r)}`)});`,
      `}`,
    );
  }
  for (const t of effects) {
    out.push(
      ``,
      `/**`,
      ` * The effect of the transition POST /${r.path}/:id/${t.name} (${t.from.join(" or ")} -> ${t.to}): runs after the row moved, in the same`,
      ` * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other`,
      ` * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.`,
      ` */`,
      `export async function ${exportName(t.name)}(_row: ${T}, _before: ${T}, _body: unknown, _ctx: HookContext): Promise<${T}> {`,
      `  throw new HttpError(501, ${JSON.stringify(`the ${t.name} effect is not implemented: write it in ${customPath(r)}`)});`,
      `}`,
    );
  }
  return `${out.join("\n")}\n`;
}

/** The stub of test/<kebab>.custom.test.ts: the harness and one smoke test; pin what your hooks do here. */
function renderTestStub(r: ModelResource): string {
  const T = r.name;
  return `${[
    `// Hand-written tests for ${T}'s hooks (${(r.hooks ?? []).join(", ")}). seeded-codegen wrote this file once and never touches it`,
    `// again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what no hook can change`,
    `// (${r.hookSets === undefined ? "every server-set and defaulted field is treated as hook-settable, because hookSets is absent" : `hookSets: ${r.hookSets.join(", ") || "none"}`}): pin here what your hooks do.`,
    `import { after, before, beforeEach, test } from "node:test";`,
    `import assert from "node:assert/strict";`,
    `import { once } from "node:events";`,
    `import type { Server } from "node:http";`,
    `import type { AddressInfo } from "node:net";`,
    `import { openDb, type Db } from "../src/db/client.ts";`,
    `import { createApp } from "../src/server/app.ts";`,
    ``,
    `let db: Db;`,
    `let server: Server;`,
    `let base: string;`,
    ``,
    `before(async () => {`,
    `  db = await openDb();`,
    `  server = createApp(db).listen(0, "127.0.0.1");`,
    `  await once(server, "listening");`,
    `  base = \`http://127.0.0.1:\${(server.address() as AddressInfo).port}\`;`,
    `});`,
    ``,
    `after(async () => {`,
    `  server.close();`,
    `  await db.$client.close();`,
    `});`,
    ``,
    `beforeEach(async () => {`,
    `  await db.$client.exec(${JSON.stringify(`TRUNCATE "${tableSqlName(r.path)}" CASCADE`)});`,
    `});`,
    ``,
    `/** Calls the app and reads the JSON answer. */`,
    `export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {`,
    `  const r = await fetch(base + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });`,
    `  const text = await r.text();`,
    `  return { status: r.status, body: text ? JSON.parse(text) : undefined };`,
    `}`,
    ``,
    `test(${JSON.stringify(`${T}: the app starts with its hooks loaded`)}, async () => {`,
    `  assert.equal((await call("GET", ${JSON.stringify(`/${r.path}`)})).status, 200);`,
    `});`,
    ``,
    `// Example: a request your before-hook refuses answers its status and { error }, and writes nothing.`,
    `// test(${JSON.stringify(`${T}: <what the hook does>`)}, async () => {`,
    `//   const r = await call("POST", ${JSON.stringify(`/${r.path}`)}, { /* a body the hook refuses */ });`,
    `//   assert.equal(r.status, 409);`,
    `// });`,
  ].join("\n")}\n`;
}

/** The stub of src/server/auth.custom.ts: identify(req), starting from the header default. */
function renderAuthStub(roles: string[]): string {
  return `${[
    `// Hand-written: who is calling. The app calls identify(req) on every request; a rule's "user", "owner" and role names`,
    `// are checked against what it returns. seeded-codegen wrote this stub once and never touches this file again.`,
    `// It starts as the default (the x-user-id and x-user-role headers): replace it, e.g. to verify a token.`,
    `import type { Request } from "express";`,
    `import { headerUser, type User } from "./auth.ts";`,
    ``,
    `/** The app's roles, from the spec. */`,
    `export const ROLES: readonly string[] = ${JSON.stringify(roles)};`,
    ``,
    `/** The caller, or null for nobody. A thrown HttpError(401, message) answers 401. */`,
    `export async function identify(req: Request): Promise<User | null> {`,
    `  return headerUser(req, ROLES);`,
    `}`,
  ].join("\n")}\n`;
}

/** One stub per resource with hooks, actions or effects, keyed by its app-relative path; and the auth and jobs stubs. */
export function renderCustomStubs(model: ApiModel): Map<string, string> {
  const stubs = new Map<string, string>();
  for (const r of model.resources) {
    if (declaresCustom(r)) stubs.set(customPath(r), renderStub(r));
    if ((r.hooks?.length ?? 0) > 0) stubs.set(customTestPath(r), renderTestStub(r));
  }
  if (model.auth?.custom) stubs.set("src/server/auth.custom.ts", renderAuthStub(model.auth.roles));
  const jobs = renderJobsStub(model);
  if (jobs !== null) stubs.set(JOBS_CUSTOM, jobs);
  return stubs;
}

/** The functions a custom file exports: `export [async] function f`, `export const f = [async] (...) =>` or `= [async] function`. */
export function exportedFunctions(text: string): string[] {
  const names = new Set<string>();
  for (const m of text.matchAll(/^\s*export\s+(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/gm)) names.add(m[1]!);
  for (const m of text.matchAll(/^\s*export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=]+)?=>|[A-Za-z_$][\w$]*\s*=>)/gm))
    names.add(m[1]!);
  for (const m of text.matchAll(/^\s*export\s*\{([^}]*)\}/gm))
    for (const part of m[1]!.split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name && !name.startsWith("type ")) names.add(name);
    }
  return [...names];
}

/** What each custom file must export, keyed by path: a resource's hooks, actions and transition effects; the custom jobs. */
export function expectedExports(model: ApiModel): Map<string, { owner: string; names: Map<string, string> }> {
  const out = new Map<string, { owner: string; names: Map<string, string> }>();
  for (const r of model.resources) {
    if (!declaresCustom(r)) continue;
    const names = new Map<string, string>();
    for (const h of r.hooks ?? []) names.set(h, `the ${h} hook`);
    for (const a of r.actions ?? []) names.set(actionExportName(a.name), `the action "${a.name}"`);
    for (const t of r.sm?.transitions ?? []) if (t.effect) names.set(exportName(t.name), `the effect of the transition "${t.name}"`);
    out.set(customPath(r), { owner: r.name, names });
  }
  const jobs = new Map<string, string>();
  for (const j of model.jobs) if (j.custom) jobs.set(exportName(j.name, "Job"), `the custom job "${j.name}"`);
  if (jobs.size) out.set(JOBS_CUSTOM, { owner: "jobs", names: jobs });
  return out;
}

/**
 * Where the custom files and the spec disagree: a function a custom file exports that nothing in the spec calls. The
 * router only calls what the spec declares, so such a function is a rule that never runs: a handler written for an
 * action the spec forgot (seeded Opus on booking, trial run 2) or a misspelt name. A declared export that is missing is
 * left to tsc, which already fails on the router's import. `read` returns a file's text, or null when it is not there.
 */
export function customExportProblems(model: ApiModel, read: (path: string) => string | null): string[] {
  const problems: string[] = [];
  for (const [path, { owner, names }] of expectedExports(model)) {
    const text = read(path);
    if (text === null) continue;
    for (const fn of exportedFunctions(text)) {
      if (names.has(fn)) continue;
      const where = owner === "jobs" ? `no custom job is exported as ${fn}` : `no hook, action or transition effect of ${owner} is exported as ${fn}`;
      const declare = owner === "jobs"
        ? `declare the job in the spec's jobs with "custom": true`
        : `declare it in the spec (an action in ${owner}'s "actions", a hook in its "hooks", or a transition with "effect": true)`;
      problems.push(`${path} exports ${fn}, but ${where}, so it never runs. Either ${declare}, or stop exporting it (keep helpers unexported). The file's exports the spec calls: ${[...names.keys()].join(", ") || "none"}.`);
    }
  }
  return problems;
}

// Renders the stub of src/server/<kebab>.custom.ts for each resource that declares hooks or custom actions: the
// hand-written half of the app. build.ts writes a stub only when the file does not exist yet, and never again.
// A stub hook does nothing; a stub action answers 501, so a rule nobody wrote fails visibly.
import type { ApiModel } from "../http/generate";
import { actionExportName, HOOK_NAMES, type HookName } from "../http/spec";
import { kebab } from "./names";

type ModelResource = ApiModel["resources"][number];

/** Whether the resource declares any hook or action (and so has a custom file the router imports). */
export const declaresCustom = (r: ModelResource): boolean => (r.hooks?.length ?? 0) > 0 || (r.actions?.length ?? 0) > 0;

/** The custom file's path in the app. */
export const customPath = (r: ModelResource): string => `src/server/${kebab(r.name)}.custom.ts`;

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
        ` * Runs on POST /${r.path} after the insert, with the stored row; the response is that row. For follow-up work.`,
        ` * An error thrown here answers the request with it and undoes the insert: the hook and the insert run in one`,
        ` * transaction (ctx.db).`,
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
  const usesRow = actions.length > 0 || hooks.some((h) => h !== "beforeCreate");
  const runtime = [...(has("beforeUpdate") ? ["Change"] : []), "HookContext"];

  const out: string[] = [
    `// Hand-written rules for ${T}: the hooks the generated router calls and the handlers of its custom actions.`,
    `// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown`,
    `// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.`,
  ];
  if (usesRow) out.push(`import type { ${T} } from "../db/${kebab(T)}-schema.ts";`);
  if (shared.length) out.push(`import type { ${shared.join(", ")} } from "../shared/${kebab(T)}.ts";`);
  // Every before* hook's comment and every action's body says to throw it; an after*-only stub never mentions it.
  if (actions.length || hooks.some((h) => h.startsWith("before"))) out.push(`import { HttpError } from "./http.ts";`);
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
  return `${out.join("\n")}\n`;
}

/** One stub per resource with hooks or actions, keyed by its app-relative path. */
export function renderCustomStubs(model: ApiModel): Map<string, string> {
  const stubs = new Map<string, string>();
  for (const r of model.resources) if (declaresCustom(r)) stubs.set(customPath(r), renderStub(r));
  return stubs;
}

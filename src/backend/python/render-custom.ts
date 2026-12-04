// Renders the stub of server/<module>_custom.py for each resource that declares hooks, custom actions or transition
// effects: the hand-written half of the Python app (src/backend/render-custom.ts is the TypeScript counterpart).
// build.ts writes a stub only when the file does not exist yet, and never again. A stub hook does nothing; a stub
// action or effect answers 501, so a rule nobody wrote fails visibly. Every stub passes the app's ruff and strict mypy
// as written.
import type { ApiModel, ModelResource } from "../../model/api-model";
import { HOOK_NAMES, type HookName } from "../../http/spec";
import { declaresCustom } from "../render-custom";
import { PYTHON_JOBS_CUSTOM, renderPyJobsStub } from "./render-jobs";
import { importNames, moduleName, pyStr, safe } from "./names";

/** The custom file's path in the Python app: `server/<module>_custom.py`. */
export const pythonCustomPath = (r: Pick<ModelResource, "name">): string => `server/${moduleName(r)}_custom.py`;

/** The test stub's path in the Python app: `tests/test_<module>_custom.py`. */
export const pythonCustomTestPath = (r: Pick<ModelResource, "name">): string => `tests/test_${moduleName(r)}_custom.py`;

/** The custom module the router imports: `server.<module>_custom`. */
export const customModule = (r: Pick<ModelResource, "name">): string => `${moduleName(r)}_custom`;

/** An action's Python function: its name in snake case, `mark-done` -> `mark_done`, `pass` -> `pass_`. */
export const actionFunctionName = (name: string): string => safe(name.replace(/-/g, "_"));

/** Each hook's Python function name (§ Interfaces). */
export const HOOK_FUNCTIONS: Readonly<Record<HookName, string>> = {
  beforeCreate: "before_create",
  afterCreate: "after_create",
  beforeUpdate: "before_update",
  afterUpdate: "after_update",
  beforeDelete: "before_delete",
};

/** Names a stub imports from the runtime and typing: a model class named like one is imported through its module. */
const RUNTIME_NAMES: ReadonlySet<string> = new Set(["Change", "CounterChange", "HookContext", "HttpError", "InputChange", "Never"]);

/** The routes the resource has that write the row: what before_update and after_update run on. */
function updateRoutes(r: ModelResource): string[] {
  return [
    ...(r.operations.includes("replace") ? [`PUT /${r.path}/:id`] : []),
    ...(r.operations.includes("update") ? [`PATCH /${r.path}/:id`] : []),
    ...r.counters.map((c) => `POST /${r.path}/:id/${c.action}`),
  ];
}

/** A docstring of `text`, its lines wrapped at 116 columns inside a function (4 spaces in). */
function docstring(text: string): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line !== "" && 4 + line.length + 1 + word.length > 116) {
      lines.push(line);
      line = word;
    } else {
      line = line === "" ? word : `${line} ${word}`;
    }
  }
  if (line !== "") lines.push(line);
  return [`    """`, ...lines.map((l) => `    ${l}`), `    """`];
}

/** One hook's `def`, docstring and no-op body; `t` names the stub's types (plain or module-qualified). */
function hook(name: HookName, r: ModelResource, t: (n: string) => string, inputs: string): string[] {
  const T = t(r.name);
  const routes = updateRoutes(r).join(", ");
  switch (name) {
    case "beforeCreate":
      return [
        `def before_create(input: ${t(`Create${r.name}`)}, ctx: HookContext) -> ${t(`Create${r.name}`)}:`,
        ...docstring(
          `Runs on POST /${r.path} after the body validated, before the insert. Return the input to insert, as is or ` +
            `changed (input.model_copy(update={...})). Raise HttpError(status, message) to refuse the request: nothing ` +
            `is written. ctx.db is the transaction this hook and the insert share.`,
        ),
        `    return input`,
      ];
    case "afterCreate":
      return [
        `def after_create(row: ${T}, ctx: HookContext) -> None:`,
        ...docstring(
          `Runs on POST /${r.path} after the insert, with the stored row. For follow-up work, such as settling a field only ` +
            `the server sets: the response is the row as stored after this hook, read again. ` +
            `An error raised here answers the request with it and undoes the insert: the hook and the insert run in one ` +
            `transaction (ctx.db).`,
        ),
      ];
    case "beforeUpdate":
      return [
        `def before_update(row: ${T}, change: Change[${inputs}], ctx: HookContext) -> None:`,
        ...docstring(
          `Runs on ${routes} after the body validated, before anything is written, with the current row and the change ` +
            `(change.op is "replace", "update" or "counter"). Raise HttpError(status, message) to refuse the request: ` +
            `nothing is written. ctx.db is the transaction this hook and the write share.`,
        ),
      ];
    case "afterUpdate":
      return [
        `def after_update(row: ${T}, before: ${T}, ctx: HookContext) -> None:`,
        ...docstring(
          `Runs on ${routes} after the write, with the stored row and the row before. For follow-up work. An error ` +
            `raised here answers the request with it and undoes the write: the hook and the write run in one ` +
            `transaction (ctx.db).`,
        ),
      ];
    case "beforeDelete":
      return [
        `def before_delete(row: ${T}, ctx: HookContext) -> None:`,
        ...docstring(
          `Runs on DELETE /${r.path}/:id with the current row, before the delete. Raise HttpError(status, message) to ` +
            `refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.`,
        ),
      ];
  }
}

function renderStub(r: ModelResource): string {
  const hooks = r.hooks ?? [];
  const actions = r.actions ?? [];
  const effects = r.sm?.transitions.filter((t) => t.effect) ?? [];
  const has = (h: HookName): boolean => hooks.includes(h);
  const updateInputs = [...(r.operations.includes("replace") ? [`Replace${r.name}`] : []), ...(r.operations.includes("update") ? [`Update${r.name}`] : [])];

  // The model classes the signatures use, imported by name unless one is named like a runtime name.
  const models = new Set<string>();
  if (has("beforeCreate")) models.add(`Create${r.name}`);
  if (has("beforeUpdate")) for (const i of updateInputs) models.add(i);
  if (actions.length > 0 || effects.length > 0 || hooks.some((h) => h !== "beforeCreate")) models.add(r.name);
  const qualified = [...models].some((n) => RUNTIME_NAMES.has(n));
  const alias = `${moduleName(r)}_model`;
  const t = (n: string): string => (qualified ? `${alias}.${n}` : n);
  const inputs = updateInputs.length ? updateInputs.map(t).join(" | ") : "Never";

  const out: string[] = [
    `"""Hand-written rules for ${r.name}: the hooks the generated router calls and the handlers of its custom actions.`,
    ``,
    `seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised`,
    `HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way`,
    `every write of the request is undone.`,
    ...((r.hooks?.length ?? 0) > 0
      ? [
          ``,
          r.hookSets === undefined
            ? `hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.`
            : `hookSets: ${r.hookSets.length ? r.hookSets.join(", ") : "(none)"}. The generated tests assert these fields for presence and type only.`,
        ]
      : []),
    `"""`,
    ``,
  ];
  if (has("beforeUpdate") && !updateInputs.length) out.push(`from typing import Never`, ``);
  out.push(`from server.hooks import ${importNames([...(has("beforeUpdate") ? ["Change"] : []), "HookContext"])}`);
  // Every before_* hook's docstring and every action's body says to raise it; an after_*-only stub never mentions it.
  // Only an action's or an effect's stub body raises it, so a stub of before_* hooks alone imports it for the code
  // still to be written, marked for ruff: the generator gates its own stub before anyone has written that code.
  if (actions.length || effects.length) out.push(`from server.http import HttpError`);
  else if (hooks.some((h) => h.startsWith("before"))) out.push(`from server.http import HttpError  # noqa: F401 (a before_* hook raises it to refuse)`);
  if (qualified) out.push(`from server.models import ${moduleName(r)} as ${alias}`);
  else if (models.size) out.push(`from server.models.${moduleName(r)} import ${importNames(models)}`);

  for (const h of HOOK_NAMES.filter(has)) out.push(``, ``, ...hook(h, r, t, inputs));
  for (const a of actions) {
    const label = a.label === undefined ? "" : ` (${JSON.stringify(a.label)})`;
    out.push(
      ``,
      ``,
      `def ${actionFunctionName(a.name)}(row: ${t(r.name)}, body: object, ctx: HookContext) -> ${t(r.name)}:`,
      ...docstring(
        `POST /${r.path}/:id/${a.name}${label}: runs with the row (404 before this when there is none), the request ` +
          `body (any JSON value; {} when none was sent) and the context (ctx.db is the transaction the action runs in; ` +
          `a raise undoes its writes). The response is the row it returns: ${t(r.name)}.model_validate(result._mapping) ` +
          `builds one from a query result.`,
      ),
      `    raise HttpError(501, ${pyStr(`${a.name} is not implemented: write it in ${pythonCustomPath(r)}`)})`,
    );
  }
  for (const e of effects) {
    out.push(
      ``,
      ``,
      `def ${actionFunctionName(e.name)}(row: ${t(r.name)}, before: ${t(r.name)}, body: object, ctx: HookContext) -> ${t(r.name)}:`,
      ...docstring(
        `The effect of the transition POST /${r.path}/:id/${e.name} (${e.from.join(" or ")} -> ${e.to}): runs after the ` +
          `row moved, in the same transaction (ctx.db), with the moved row, the row before and the request body. Do ` +
          `what else the move means (other fields, other tables) and return the row to answer with. A raise (e.g. ` +
          `HttpError(409, ...)) undoes the move too.`,
      ),
      `    raise HttpError(501, ${pyStr(`the ${e.name} effect is not implemented: write it in ${pythonCustomPath(r)}`)})`,
    );
  }
  return `${out.join("\n")}\n`;
}

/** The stub of tests/test_<module>_custom.py: a TestClient fixture and one smoke test; pin what your hooks do here. */
function renderTestStub(r: ModelResource, model: ApiModel): string {
  const login = model.auth?.providers !== undefined;
  const T = r.name;
  const sets = r.hookSets === undefined ? "every server-set and defaulted field is treated as hook-settable, because hookSets is absent" : `hookSets: ${r.hookSets.join(", ") || "none"}`;
  return `${[
    `"""Hand-written tests for ${T}'s hooks (${(r.hooks ?? []).join(", ")}).`,
    ``,
    `seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in`,
    `tests/test_app.py only assert what no hook can change (${sets}): pin here what your hooks do.`,
    `"""`,
    ``,
    `from collections.abc import Iterator`,
    ``,
    `import pytest`,
    `from fastapi.testclient import TestClient`,
    ``,
    `from server.app import create_app`,
    `from server.db import open_db`,
    ...(login ? [`from tests.support.env import app_env`] : []),
    ``,
    ``,
    `@pytest.fixture(scope="module")`,
    `def client() -> Iterator[TestClient]:`,
    `    """The app on its own in-memory database."""`,
    `    database = open_db(None)`,
    `    with TestClient(create_app(database${login ? ", app_env()" : ""}), raise_server_exceptions=False) as test_client:`,
    `        yield test_client`,
    `    database.close()`,
    ``,
    ``,
    `def test_hooks_loaded(client: TestClient) -> None:`,
    `    ${pyStr(`${T}: the app starts with its hooks loaded`)}`,
    `    assert client.get(${pyStr(`/${r.path}`)}).status_code == 200`,
    ``,
    ``,
    `# Example: a request your before-hook refuses answers its status and {"error": ...}, and writes nothing.`,
    `# def test_hook_refuses(client: TestClient) -> None:`,
    `#     r = client.post(${pyStr(`/${r.path}`)}, json={})  # a body the hook refuses`,
    `#     assert r.status_code == 409`,
  ].join("\n")}\n`;
}

/** The path of the person's identify(): server/auth_custom.py. */
export const PYTHON_AUTH_CUSTOM = "server/auth_custom.py";

/** The stub of server/auth_custom.py: identify(request), starting from the header default. */
function renderAuthStub(roles: readonly string[]): string {
  return `${[
    `"""`,
    `Hand-written: who is calling. The app calls identify(request) on every request; a rule's "user", "owner" and role names`,
    `are checked against what it returns. seeded-codegen wrote this stub once and never touches this file again.`,
    `It starts as the default (the x-user-id and x-user-role headers): replace it, e.g. to verify a token. Raise`,
    `HttpError(401, message) to answer 401.`,
    `"""`,
    ``,
    `from fastapi import Request`,
    ``,
    `from server.auth import User, header_user`,
    ``,
    `#: The app's roles, from the spec.`,
    `ROLES: tuple[str, ...] = (${roles.map(pyStr).join(", ")}${roles.length === 1 ? "," : ""})`,
    ``,
    ``,
    `def identify(request: Request) -> User | None:`,
    `    """The caller, or None for nobody."""`,
    `    return header_user(request, ROLES)`,
  ].join("\n")}\n`;
}

/** One stub per resource with hooks, actions or transition effects, keyed by its app-relative path; a test stub for each with hooks. */
export function renderPythonCustomStubs(model: ApiModel): Map<string, string> {
  const stubs = new Map<string, string>();
  for (const r of model.resources) {
    if (declaresCustom(r)) stubs.set(pythonCustomPath(r), renderStub(r));
    if ((r.hooks?.length ?? 0) > 0) stubs.set(pythonCustomTestPath(r), renderTestStub(r, model));
  }
  if (model.auth?.custom) stubs.set(PYTHON_AUTH_CUSTOM, renderAuthStub(model.auth.roles));
  const jobs = renderPyJobsStub(model);
  if (jobs !== null) stubs.set(PYTHON_JOBS_CUSTOM, jobs);
  return stubs;
}

// Acceptance fixture for the escape-hatches tests: hand-written rules for Book (fixtures/shelf spec).
// Every hook and handler records its call in `calls`, which the `journal` action returns, so a test can see
// from outside, over HTTP, what ran and with which arguments. Titles starting "zz-" trigger the refusals;
// the generated tests never use them, so the gate passes.
import { HttpError } from "./http.ts";

const calls: unknown[] = [];

export async function beforeCreate(input: any, _ctx: any): Promise<any> {
  calls.push({ hook: "beforeCreate", input });
  if (input.title === "zz-refuse-create") throw new HttpError(409, "beforeCreate refused zz-refuse-create");
  if (input.title === "zz-explode-create") throw new Error("secret beforeCreate failure");
  if (typeof input.title === "string" && input.title.startsWith("zz-rewrite:")) return { ...input, title: input.title.slice("zz-rewrite:".length).toUpperCase() };
  return input;
}

export async function afterCreate(row: any, _ctx: any): Promise<void> {
  calls.push({ hook: "afterCreate", row });
}

export async function beforeUpdate(row: any, change: any, _ctx: any): Promise<void> {
  calls.push({ hook: "beforeUpdate", row, change });
  if (String(row.title).startsWith("zz-locked")) throw new HttpError(409, `beforeUpdate refused ${row.title}`);
  if (String(row.title).startsWith("zz-explode-update")) throw new Error("secret beforeUpdate failure");
}

export async function afterUpdate(row: any, before: any, _ctx: any): Promise<void> {
  calls.push({ hook: "afterUpdate", row, before });
}

export async function beforeDelete(row: any, _ctx: any): Promise<void> {
  calls.push({ hook: "beforeDelete", row });
  if (String(row.title).startsWith("zz-keep")) throw new HttpError(409, `beforeDelete refused ${row.title}`);
  if (String(row.title).startsWith("zz-explode-delete")) throw new Error("secret beforeDelete failure");
}

export async function journal(row: any, _body: unknown, _ctx: any): Promise<any> {
  return { ...row, journal: calls };
}

export async function echo(row: any, body: unknown, ctx: any): Promise<any> {
  calls.push({ action: "echo", id: row.id });
  return { ...row, received: body, hasDb: typeof ctx?.db?.select === "function" };
}

export async function failHttp(row: any, _body: unknown, _ctx: any): Promise<any> {
  calls.push({ action: "fail-http", id: row.id });
  throw new HttpError(422, `fail-http refused ${row.title}`);
}

export async function failOther(row: any, _body: unknown, _ctx: any): Promise<any> {
  calls.push({ action: "fail-other", id: row.id });
  throw new Error("secret action failure");
}

// ui-pages.json (spec.md § Interfaces): every page URL pattern of a --ui app, and one valid sample body per
// resource (parents first, ref fields named in `refs` and filled with the parent's id by whoever creates the row).
// The screenshots read it; ticket 04's smoke workflow reuses sampleBody.
import type { ApiModel } from "../http/generate";
import { editMethod, label } from "./render-pages";

type ModelResource = ApiModel["resources"][number];
type ModelField = ModelResource["allFields"][number];

export type UiPage = { resource: string; page: "list" | "new" | "new-invalid" | "detail" | "edit" | "delete"; url: string };
export type Sample = { resource: string; body: Record<string, string | number | boolean>; refs: Record<string, string> };
export type UiPages = { pages: UiPage[]; samples: Sample[] };

/** The pages a resource's operations allow, in the order a person meets them. */
export function resourcePages(r: ModelResource): UiPage[] {
  const ops = new Set(r.operations);
  const at = (page: UiPage["page"], url: string): UiPage => ({ resource: r.path, page, url });
  const base = `/ui/${r.path}`;
  return [
    ...(ops.has("list") ? [at("list", base)] : []),
    at("new", `${base}/new`),
    at("new-invalid", `${base}/new`),
    ...(ops.has("get") ? [at("detail", `${base}/:id`)] : []),
    ...(ops.has("get") && editMethod(r) ? [at("edit", `${base}/:id/edit`)] : []),
    ...(ops.has("get") && ops.has("delete") ? [at("delete", `${base}/:id`)] : []),
  ];
}

/**
 * A value the field accepts: `<Label> <n>` for text (so unique fields differ by `n`), `user<n>@example.com` for
 * an email, `true` for a boolean, and for a number its min (or 1) kept within max, whole for an integer.
 */
export function sampleValue(f: ModelField, n: number): string | number | boolean {
  switch (f.type) {
    case "string":
      if (f.format === "email") return `user${n}@example.com`;
      return `${label(f.name)} ${n}`;
    case "boolean":
      return true;
    case "number":
    case "integer": {
      const whole = f.type === "integer";
      let v = whole ? Math.ceil(f.min ?? 1) : (f.min ?? 1);
      if (f.max !== undefined && v > f.max) v = whole ? Math.floor(f.max) : f.max;
      return v;
    }
  }
}

/** The `n`th sample body of a resource: every field but its refs, which `refs` names with the parent's path. */
export function sampleBody(r: ModelResource, model: ApiModel, n = 1): Sample {
  const body: Sample["body"] = {};
  const refs: Sample["refs"] = {};
  for (const f of r.allFields) {
    if (f.isRef) refs[f.name] = model.resources.find((p) => p.name === f.isRef!.resource)!.path;
    else body[f.name] = sampleValue(f, n);
  }
  return { resource: r.path, body, refs };
}

/** The contents of ui-pages.json, in model order (parents first). */
export function uiPages(model: ApiModel): UiPages {
  return { pages: model.resources.flatMap(resourcePages), samples: model.resources.map((r) => sampleBody(r, model)) };
}

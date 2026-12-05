// How a resource is laid out in the UI: its `ui` block (view, detail, childTabs) against what each choice needs. One of
// HOUSE_VALIDATORS (src/http/spec.ts). Tolerates any shape (a message, never a crash). The `ui` of the whole spec is
// ui-options.ts's; the rules that only warn (a board of two states) are the book's lints.
import type { ApiSpec, Resource } from "./spec";
import { DETAIL_IDS, VIEW_IDS } from "./ui-options";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const KEYS = ["view", "detail", "childTabs", "icon"];

/** Why one resource's `ui` cannot be built, as messages. */
function resourceUiErrors(r: Resource, spec: ApiSpec): string[] {
  const raw = (r as unknown as { ui?: unknown }).ui;
  if (raw === undefined) return [];
  if (!isObject(raw)) return [`${r.name}.ui must be an object { view?, detail?, childTabs?, icon? }.`];
  const errors: string[] = [];
  for (const key of Object.keys(raw)) if (!KEYS.includes(key)) errors.push(`${r.name}.ui.${key} is not a resource ui option (${KEYS.join(", ")}).`);
  const ops = Array.isArray(r.operations) ? r.operations : [];
  if (raw.view !== undefined && !(VIEW_IDS as readonly unknown[]).includes(raw.view)) errors.push(`${r.name}.ui.view must be one of ${VIEW_IDS.join(", ")}.`);
  if (raw.detail !== undefined && !(DETAIL_IDS as readonly unknown[]).includes(raw.detail)) errors.push(`${r.name}.ui.detail must be one of ${DETAIL_IDS.join(", ")}.`);
  if (raw.childTabs !== undefined && typeof raw.childTabs !== "boolean") errors.push(`${r.name}.ui.childTabs must be true or false.`);
  if (raw.view === "board") {
    if (!isObject(r.stateMachine)) errors.push(`${r.name}.ui.view is "board", but ${r.name} has no stateMachine: a board has one column per state. Add a stateMachine, or use view "table".`);
    if (!ops.includes("list")) errors.push(`${r.name}.ui.view is "board", but ${r.name} has no list operation: the board is the list page.`);
  }
  if (raw.detail === "sheet") {
    if (!ops.includes("get")) errors.push(`${r.name}.ui.detail is "sheet", but ${r.name} has no get operation: a sheet shows one row.`);
    if (!ops.includes("list")) errors.push(`${r.name}.ui.detail is "sheet", but ${r.name} has no list operation: the sheet opens over the list.`);
  }
  if (raw.childTabs === true) {
    const resources = Array.isArray(spec.resources) ? spec.resources : [];
    const nested = resources.some((c) => Array.isArray(c.refs) && c.refs.some((ref) => ref.resource === r.name && ref.nestedList === true));
    if (!nested) errors.push(`${r.name}.ui.childTabs is true, but no resource has a ref to ${r.name} with nestedList: true, so the detail page has no list to turn into a tab.`);
    if (!ops.includes("get")) errors.push(`${r.name}.ui.childTabs is true, but ${r.name} has no get operation: the tabs are on its detail page.`);
  }
  return errors;
}

/** The `ui` of every resource. */
export function layoutErrors(spec: ApiSpec): string[] {
  return (Array.isArray(spec.resources) ? spec.resources : []).flatMap((r) => (isObject(r) ? resourceUiErrors(r, spec) : []));
}

// src/web/ui/icons.ts of a --ui app: the Lucide glyphs it draws, imported one by one (lucide-react/icons/<name>) so the
// bundle holds only those. They are the runtime's own (BUILTIN_ICONS: the New, Edit and Delete buttons, the Overview
// link, the empty lists) and every icon the spec names (a resource's ui.icon, an action's or transition's icon).
// The names were checked against the pinned release by the spec's validator (src/http/icons.ts).
import type { ApiModel } from "../model/api-model";
import { UI_KIT_NOTICE as HEADER } from "../shared/headers";

/** The icons web-runtime/ and main.tsx name themselves; render-ui.test.ts holds this list equal to what they use. */
export const BUILTIN_ICONS = {
  new: "plus",
  edit: "pencil",
  delete: "trash-2",
  export: "download",
  import: "upload",
  board: "kanban",
  table: "table",
  archive: "archive",
  restore: "archive-restore",
  overview: "layout-dashboard",
  workspaces: "building-2",
  empty: "inbox",
  noMatch: "search-x",
  notFound: "compass",
} as const;

/**
 * What a resource with no `ui.icon` is drawn with: a Lucide icon picked from its name (the first rule whose word the
 * name contains), else `calendar-days` for a resource that has a date-time field, else `folder`. A person who wants
 * another says so in the spec. Every name here is in web-ui/lucide-icons.json (icons.test.ts holds it).
 */
const ICON_RULES: [RegExp, string][] = [
  [/volunteer|person|people|user|member|employee|staff|speaker|reviewer|claimant|technician|patient|practitioner|contact|customer|client|author|student|teacher|supplier|vendor/, "users"],
  [/shift|appointment|session|booking|reservation|event|schedule|meeting/, "calendar-days"],
  [/room|location|venue|site|building|facility|warehouse/, "map-pin"],
  [/expense|invoice|payment|receipt|cost|budget|price|order/, "receipt"],
  [/grant|proposal|application|organisation|organization|company|team|department/, "building-2"],
  [/review|score|rating|feedback|comment|note|message/, "message-square"],
  [/sign-?up|signup|enrol|registration|attendance/, "clipboard-check"],
  [/work-?order|task|ticket|issue|job|request/, "wrench"],
  [/product|item|asset|stock|inventory|part|equipment|van|vehicle/, "package"],
  [/doc|file|attachment|contract|report|post|article|book/, "file-text"],
  [/track|tag|categor|label|topic/, "tag"],
];
export function iconOf(r: ApiModel["resources"][number]): string {
  if (r.ui?.icon) return r.ui.icon;
  const name = `${r.name} ${r.path}`.toLowerCase();
  for (const [re, icon] of ICON_RULES) if (re.test(name)) return icon;
  return r.fields.some((f) => f.type === "datetime") ? "calendar-days" : "folder";
}

/** Every icon name the app draws: the built-in ones and the spec's, sorted, each once. */
export function iconNamesOf(model: ApiModel): string[] {
  const names = new Set<string>(Object.values(BUILTIN_ICONS));
  for (const r of model.resources) {
    names.add(iconOf(r));
    for (const a of r.actions ?? []) if (a.icon) names.add(a.icon);
    for (const t of r.sm?.transitions ?? []) if (t.icon) names.add(t.icon);
  }
  return [...names].sort();
}

/** `shopping-cart` -> `ShoppingCartIcon`, `trash-2` -> `Trash2Icon`: a unique, valid identifier per kebab name. */
const identifier = (name: string): string => `${name.replace(/(^|-)([a-z0-9])/g, (_, __, c: string) => c.toUpperCase())}Icon`;

/** src/web/ui/icons.ts for these names. */
export function iconsTs(names: readonly string[]): string {
  const ids = new Map<string, string>();
  for (const n of names) {
    let id = identifier(n);
    while ([...ids.values()].includes(id)) id = `${id}_`;
    ids.set(n, id);
  }
  return `// ${HEADER} The Lucide icons (ISC licence) this app draws, by the names the spec and the runtime use.
import type { LucideIcon } from "lucide-react";
${names.map((n) => `import ${ids.get(n)} from ${JSON.stringify(`lucide-react/icons/${n}`)};`).join("\n")}

export const ICONS: Record<string, LucideIcon> = {
${names.map((n) => `  ${JSON.stringify(n)}: ${ids.get(n)},`).join("\n")}
};
`;
}

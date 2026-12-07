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

/** Every icon name the app draws: the built-in ones and the spec's, sorted, each once. */
export function iconNamesOf(model: ApiModel): string[] {
  const names = new Set<string>(Object.values(BUILTIN_ICONS));
  for (const r of model.resources) {
    if (r.ui?.icon) names.add(r.ui.icon);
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

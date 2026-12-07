import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiModel } from "../http/generate";
import { isIconName } from "../http/icons";
import type { ApiSpec } from "../http/spec";
import { BUILTIN_ICONS, iconNamesOf, iconOf, iconsTs } from "./icons";
import { renderWeb } from "./render";
import { KIT_IDS } from "./kits";

const root = join(__dirname, "..", "..");
const spec = {
  resources: [
    {
      name: "Ticket",
      path: "tickets",
      fields: [
        { name: "title", type: "string" },
        { name: "status", type: "string", values: ["new", "done"], default: "new" },
      ],
      refs: [],
      operations: ["create", "list", "get", "update", "delete"],
      filters: [],
      counters: [],
      actions: [{ name: "remind", icon: "bell" }],
      stateMachine: { field: "status", transitions: [{ name: "finish", from: ["new"], to: "done", icon: "check" }] },
      ui: { icon: "ticket" },
    },
  ],
} as unknown as ApiSpec;

test("every built-in icon is a real Lucide icon", () => {
  for (const n of Object.values(BUILTIN_ICONS)) assert.ok(isIconName(n), n);
});

test("the icon names the runtime and main.tsx write are exactly the built-in ones", () => {
  const used = new Set<string>();
  const texts = [
    ...readdirSync(join(root, "web-runtime", "web")).map((f) => readFileSync(join(root, "web-runtime", "web", f), "utf8")),
    ...readdirSync(join(root, "web-runtime", "optional")).map((f) => readFileSync(join(root, "web-runtime", "optional", f), "utf8")),
    readFileSync(join(root, "src", "web", "render.ts"), "utf8"),
    readFileSync(join(root, "src", "web", "render-pages.ts"), "utf8"),
  ];
  for (const t of texts) for (const m of t.matchAll(/\bicon(?:=|: |=\{)"([a-z0-9-]+)"/g)) used.add(m[1]!);
  for (const t of texts) for (const m of t.matchAll(/\?\? "([a-z0-9-]+)"/g)) if (Object.values(BUILTIN_ICONS).includes(m[1] as never)) used.add(m[1]!);
  assert.deepEqual([...used].sort(), [...new Set(Object.values(BUILTIN_ICONS))].sort());
});

test("icons.ts imports the built-in icons and the spec's, one module each, and nothing else", () => {
  const names = iconNamesOf(buildApiModel(spec));
  for (const n of ["bell", "check", "ticket", "plus", "trash-2"]) assert.ok(names.includes(n), n);
  assert.deepEqual(names, [...names].sort());
  const ts = iconsTs(names);
  assert.equal((ts.match(/^import \w+ from "lucide-react\/icons\//gm) ?? []).length, names.length);
  assert.match(ts, /import ShoppingCartIcon from "lucide-react\/icons\/shopping-cart";|import TicketIcon from "lucide-react\/icons\/ticket";/);
  assert.match(ts, /"trash-2": Trash2Icon,/);
  assert.match(ts, /ISC/);
});

test("identifiers stay unique when two names would collide", () => {
  const ts = iconsTs(["a-b", "ab", "foo-1", "foo1"]);
  const ids = [...ts.matchAll(/^import (\w+) from/gm)].map((m) => m[1]);
  assert.equal(new Set(ids).size, 4, ids.join());
});

test("a generated app carries icons.ts, its spec icons in the page config, and the nav item's icon, in every kit", () => {
  for (const kit of KIT_IDS) {
    const files = renderWeb(buildApiModel(spec), "desk", [], { kit, home: "dashboard" });
    assert.match(files.get("src/web/ui/icons.ts")!, /"ticket": TicketIcon/, kit);
    const page = files.get("src/web/ticket.tsx")!;
    assert.match(page, /icon: "ticket",/);
    assert.match(page, /\{ name: "remind", label: "Remind", icon: "bell" \}/);
    assert.match(page, /to: "done", icon: "check" \}/);
    const main = files.get("src/web/main.tsx")!;
    assert.match(main, /icon: "layout-dashboard", label: "Overview"/);
    assert.match(main, /icon: r\.icon, label: r\.title/);
    assert.match(files.get("src/web/ui/index.tsx")!, /\n {2}Icon,\n/, `${kit} exports Icon in its kit`);
  }
});

test("a resource with no ui.icon gets one from its name, else a calendar for a date-time field, else a folder; every one is a real Lucide icon", () => {
  const res = (name: string, path: string, fields: { name: string; type: string }[] = [], icon?: string) =>
    ({ name, path, fields, ...(icon ? { ui: { icon } } : {}) }) as unknown as Parameters<typeof iconOf>[0];
  assert.equal(iconOf(res("Volunteer", "volunteers")), "users");
  assert.equal(iconOf(res("Shift", "shifts")), "calendar-days");
  assert.equal(iconOf(res("Room", "rooms")), "map-pin");
  assert.equal(iconOf(res("Gadget", "gadgets", [{ name: "at", type: "datetime" }])), "calendar-days");
  assert.equal(iconOf(res("Gadget", "gadgets", [{ name: "n", type: "string" }])), "folder");
  assert.equal(iconOf(res("Volunteer", "volunteers", [], "star")), "star");
  for (const n of ["users", "calendar-days", "map-pin", "receipt", "building-2", "message-square", "clipboard-check", "wrench", "package", "file-text", "tag", "folder"]) assert.ok(isIconName(n), n);
});

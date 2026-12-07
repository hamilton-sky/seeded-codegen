import { test } from "node:test";
import { strict as assert } from "node:assert";
import { iconErrors, iconSuggestions, isIconName, lucideIcons } from "./icons";
import { validateHouseSpec, type ApiSpec } from "./spec";
import { classify } from "../book/issues";
import { LUCIDE_VERSION } from "../web/kits";

const spec = (over: Record<string, unknown> = {}, actions?: unknown[], transitionIcon?: unknown): ApiSpec =>
  ({
    resources: [
      {
        name: "Booking",
        path: "bookings",
        fields: [
          { name: "title", type: "string" },
          { name: "status", type: "string", values: ["new", "done"], default: "new" },
        ],
        refs: [],
        operations: ["create", "list", "get", "update", "delete"],
        filters: [],
        counters: [],
        ...(actions ? { actions } : {}),
        stateMachine: { field: "status", transitions: [{ name: "finish", from: ["new"], to: "done", ...(transitionIcon !== undefined ? { icon: transitionIcon } : {}) }] },
        ...over,
      },
    ],
  }) as unknown as ApiSpec;

test("the names list is the release the apps pin, and holds the icons the runtime uses", () => {
  assert.equal(lucideIcons().version, LUCIDE_VERSION, "re-run scripts/lucide-icons.mjs after changing LUCIDE_VERSION");
  assert.equal(lucideIcons().license, "ISC");
  assert.ok(lucideIcons().names.length > 1000);
  for (const n of ["calendar", "shopping-cart", "trash-2", "plus", "layout-dashboard"]) assert.ok(isIconName(n), n);
  assert.equal(isIconName("Calendar"), false);
  assert.equal(isIconName("calender"), false);
});

test("a resource, an action and a transition may each name a real icon", () => {
  assert.deepEqual(validateHouseSpec(spec({ ui: { icon: "calendar" } }, [{ name: "remind", icon: "bell" }], "check")), []);
});

test("an unknown icon is refused, naming where and the nearest real names", () => {
  const [msg, ...rest] = iconErrors(spec({ ui: { icon: "calender" } }));
  assert.equal(rest.length, 0);
  assert.match(msg!, /^Booking\.ui\.icon: "calender" is not a Lucide icon \(lucide-react 1\.87\.0\)\. Did you mean "calendar"/);
  assert.equal(classify(msg!).code, "icon_unknown");
  const action = iconErrors(spec({}, [{ name: "remind", icon: "ShoppingCart" }]));
  assert.match(action[0]!, /^Booking: action "remind"\.icon: "ShoppingCart" is not a Lucide icon/);
  const transition = iconErrors(spec({}, undefined, "chek"));
  assert.match(transition[0]!, /^Booking\.stateMachine\.transitions\[0\]\.icon: "chek" is not a Lucide icon.*"check"/);
  assert.ok(validateHouseSpec(spec({ ui: { icon: "calender" } })).some((m) => m.includes('"calender" is not a Lucide icon')));
});

test("an icon that is not a string is refused as a shape error", () => {
  const [msg] = iconErrors(spec({ ui: { icon: 3 } }));
  assert.match(msg!, /^Booking\.ui\.icon must be the name of a Lucide icon/);
  assert.equal(classify(msg!).code, "icon_shape");
});

test("suggestions find a word inside a longer name and a near spelling", () => {
  assert.ok(iconSuggestions("cart").includes("shopping-cart") || iconSuggestions("cart").some((n) => n.includes("cart")), iconSuggestions("cart").join());
  assert.equal(iconSuggestions("calender")[0], "calendar");
  assert.ok(iconSuggestions("trash").includes("trash"));
});

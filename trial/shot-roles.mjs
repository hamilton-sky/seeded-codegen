// The roles trial/screenshots.py signs in with (its SCREENSHOT_ROLES), read from a spec's `auth`: "" for a spec with
// no sign-in, else its roles comma separated, the role its permissions name most often last (screenshots.py loads
// the pages as that role, so the pages show as much as the app lets anyone see). Ties keep the spec's order.
import { readFileSync } from "node:fs";

/** SCREENSHOT_ROLES for the spec at `specPath`; "" when it has no auth or cannot be read. */
export function shotRoles(specPath) {
  let spec;
  try {
    spec = JSON.parse(readFileSync(specPath, "utf8"));
  } catch {
    return "";
  }
  const roles = Array.isArray(spec?.auth?.roles) ? spec.auth.roles.filter((r) => typeof r === "string") : [];
  if (!roles.length) return "";
  const count = Object.fromEntries(roles.map((r) => [r, 0]));
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === "string") { if (Object.hasOwn(count, v)) count[v]++; }
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  for (const r of spec.resources ?? []) walk(r?.permissions);
  return roles.map((r, i) => [r, i]).sort((a, b) => count[a[0]] - count[b[0]] || a[1] - b[1]).map(([r]) => r).join(",");
}

// The options a spec's `ui` block picks from, declared on the spec side so the spec's validators need nothing from
// src/web/. src/web/kits.ts re-exports them beside what each kit needs in the app; src/web/themes.ts holds each
// theme's tokens under these ids (ui-options.test.ts holds the two lists equal, in order).

export type KitId = "panel-frame-ui" | "shadcn" | "mui";
export type MotionLevel = "none" | "subtle" | "full";
/** Where the navigation sits. `auto` lets the generator choose; Phase 1 has the side panel only, so `auto` is `sidebar`. */
export type LayoutId = "auto" | "sidebar";

/** What a spec's `ui` asks for, every part filled in. */
export type UiOptions = { kit: KitId; theme: string; motion: MotionLevel; layout: LayoutId };

export const KIT_IDS: readonly KitId[] = ["panel-frame-ui", "shadcn", "mui"];
export const MOTION_LEVELS: readonly MotionLevel[] = ["none", "subtle", "full"];
/** The themes of src/web/themes.ts, in its order: the order `ui.theme`'s message lists them in. */
export const THEME_IDS: readonly string[] = ["default", "dark-compact", "ocean", "paper", "terminal"];
export const LAYOUT_IDS: readonly LayoutId[] = ["auto", "sidebar"];
export const DEFAULT_UI: UiOptions = { kit: "panel-frame-ui", theme: "default", motion: "subtle", layout: "auto" };

/** The layout the app is built with: `auto` resolved at generate time, so the app never decides at run time. */
export function resolveLayout(layout: LayoutId): "sidebar" {
  return layout === "auto" ? "sidebar" : layout;
}

/** The spec's `ui` (any part may be left out) with the defaults filled in. */
export function uiOptions(ui: Partial<UiOptions> | undefined): UiOptions {
  return { ...DEFAULT_UI, ...(ui ?? {}) };
}

/** Why a spec's `ui` is not usable, as messages (none when it is). */
export function uiOptionErrors(raw: unknown): string[] {
  if (raw === undefined) return [];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return [`ui must be an object { kit?, theme?, motion?, layout? }.`];
  const errors: string[] = [];
  const ui = raw as Record<string, unknown>;
  for (const key of Object.keys(ui)) if (!["kit", "theme", "motion", "layout"].includes(key)) errors.push(`ui.${key} is not a ui option (kit, theme, motion, layout).`);
  if (ui.kit !== undefined && !KIT_IDS.includes(ui.kit as KitId)) errors.push(`ui.kit must be one of ${KIT_IDS.join(", ")}.`);
  if (ui.theme !== undefined && (typeof ui.theme !== "string" || !THEME_IDS.includes(ui.theme))) errors.push(`ui.theme must be one of ${THEME_IDS.join(", ")}.`);
  if (ui.motion !== undefined && !MOTION_LEVELS.includes(ui.motion as MotionLevel)) errors.push(`ui.motion must be one of ${MOTION_LEVELS.join(", ")}.`);
  if (ui.layout !== undefined && !LAYOUT_IDS.includes(ui.layout as LayoutId)) errors.push(`ui.layout must be one of ${LAYOUT_IDS.join(", ")}.`);
  return errors;
}

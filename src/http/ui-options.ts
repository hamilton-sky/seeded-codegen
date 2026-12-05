// The options a spec's `ui` block picks from, declared on the spec side so the spec's validators need nothing from
// src/web/. src/web/kits.ts re-exports them beside what each kit needs in the app; src/web/themes.ts holds each
// theme's tokens under these ids (ui-options.test.ts holds the two lists equal, in order).

export type KitId = "panel-frame-ui" | "shadcn" | "mui";
export type MotionLevel = "none" | "subtle" | "full";
/** Where the navigation sits. `auto` lets the generator choose (see resolveUi). */
export type LayoutId = "auto" | "sidebar" | "topbar";
/** What `/ui/` shows: the first list, or a dashboard of counts and recent rows. `auto` lets the generator choose. */
export type HomeId = "auto" | "list" | "dashboard";

/** What a spec's `ui` asks for, every part filled in. */
export type UiOptions = { kit: KitId; theme: string; motion: MotionLevel; layout: LayoutId; home: HomeId };

export const KIT_IDS: readonly KitId[] = ["panel-frame-ui", "shadcn", "mui"];
export const MOTION_LEVELS: readonly MotionLevel[] = ["none", "subtle", "full"];
/** The themes of src/web/themes.ts, in its order: the order `ui.theme`'s message lists them in. */
export const THEME_IDS: readonly string[] = ["default", "dark-compact", "ocean", "paper", "terminal"];
export const LAYOUT_IDS: readonly LayoutId[] = ["auto", "sidebar", "topbar"];
export const HOME_IDS: readonly HomeId[] = ["auto", "list", "dashboard"];
export const DEFAULT_UI: UiOptions = { kit: "panel-frame-ui", theme: "default", motion: "subtle", layout: "auto", home: "auto" };

/**
 * What a resource's `ui` asks for (every part optional): how its rows are shown, how its detail opens, whether its
 * nested lists are tabs, and its icon (a Lucide name, on its navigation link and its empty list).
 */
export type ResourceUi = { view?: "table" | "board"; detail?: "page" | "sheet"; childTabs?: boolean; icon?: string };
export const VIEW_IDS: readonly NonNullable<ResourceUi["view"]>[] = ["table", "board"];
export const DETAIL_IDS: readonly NonNullable<ResourceUi["detail"]>[] = ["page", "sheet"];

/** The most links the `auto` layout puts in a top bar; more than this and the side panel is the better home. */
export const TOPBAR_MAX_LINKS = 4;
/** The fewest resources with a list page that make `auto` choose a dashboard home. */
export const DASHBOARD_MIN_LISTS = 3;
/** A status board has 3 to 7 columns: fewer is not worth a board, more scrolls sideways. */
export const BOARD_MIN_STATES = 3;
export const BOARD_MAX_STATES = 7;

/** What the layout rules read of a spec or a model: which resources have a list page and a state machine, and whether people sign in. */
export type LayoutFacts = { resources: readonly { operations: readonly string[]; stateMachine?: unknown }[]; auth?: unknown };

/** A layout and a home with no `auto` left: what the app is built with, decided at generate time so the app never decides at run time. */
export type ResolvedUi = { layout: "sidebar" | "topbar"; home: "list" | "dashboard" };

/**
 * `auto` resolved. The navigation sits in a top bar for 4 links or fewer when nobody signs in (the toolbar's sign-in
 * form needs the room), else in the side panel. The home is a dashboard from 3 resources with a list, or as soon as one
 * has a state machine, else the first list.
 */
export function resolveUi(options: Pick<UiOptions, "layout" | "home">, facts: LayoutFacts): ResolvedUi {
  const listed = facts.resources.filter((r) => r.operations.includes("list")).length;
  const layout = options.layout !== "auto" ? options.layout : listed <= TOPBAR_MAX_LINKS && facts.auth === undefined ? "topbar" : "sidebar";
  const home = options.home !== "auto" ? options.home : listed >= DASHBOARD_MIN_LISTS || facts.resources.some((r) => r.stateMachine !== undefined) ? "dashboard" : "list";
  return { layout, home };
}

/** The spec's `ui` (any part may be left out) with the defaults filled in. */
export function uiOptions(ui: Partial<UiOptions> | undefined): UiOptions {
  return { ...DEFAULT_UI, ...(ui ?? {}) };
}

/** Why a spec's `ui` is not usable, as messages (none when it is). */
export function uiOptionErrors(raw: unknown): string[] {
  if (raw === undefined) return [];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return [`ui must be an object { kit?, theme?, motion?, layout?, home? }.`];
  const errors: string[] = [];
  const ui = raw as Record<string, unknown>;
  for (const key of Object.keys(ui)) if (!["kit", "theme", "motion", "layout", "home"].includes(key)) errors.push(`ui.${key} is not a ui option (kit, theme, motion, layout, home).`);
  if (ui.kit !== undefined && !KIT_IDS.includes(ui.kit as KitId)) errors.push(`ui.kit must be one of ${KIT_IDS.join(", ")}.`);
  if (ui.theme !== undefined && (typeof ui.theme !== "string" || !THEME_IDS.includes(ui.theme))) errors.push(`ui.theme must be one of ${THEME_IDS.join(", ")}.`);
  if (ui.motion !== undefined && !MOTION_LEVELS.includes(ui.motion as MotionLevel)) errors.push(`ui.motion must be one of ${MOTION_LEVELS.join(", ")}.`);
  if (ui.layout !== undefined && !LAYOUT_IDS.includes(ui.layout as LayoutId)) errors.push(`ui.layout must be one of ${LAYOUT_IDS.join(", ")}.`);
  if (ui.home !== undefined && !HOME_IDS.includes(ui.home as HomeId)) errors.push(`ui.home must be one of ${HOME_IDS.join(", ")}.`);
  return errors;
}

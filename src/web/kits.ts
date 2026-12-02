// The UI kits a spec's `ui.kit` picks from. Each is an adapter in web-ui/<kit>/ implementing the component contract
// (web-ui/contract.ts) that the web runtime renders through; this file says what else a kit needs in the app: its
// npm packages, whether it ships the vendored panel-frame-ui tarball, and its vite plugins. Themes (themes.ts) and
// the motion level are kit-neutral: theme.ts and theme.css below carry them, and each kit maps them onto its styling.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { repoAsset } from "../shared/assets";
import { UI_KIT_NOTICE as HEADER } from "../shared/headers";
import { THEMES, themeById, type Theme, type ThemeColors } from "./themes";
import { PFU_TARBALL_NAME } from "./vendor";

export type KitId = "panel-frame-ui" | "shadcn" | "mui";
export type MotionLevel = "none" | "subtle" | "full";

/** What a spec's `ui` asks for, every part filled in. */
export type UiOptions = { kit: KitId; theme: string; motion: MotionLevel };

export const KIT_IDS: readonly KitId[] = ["panel-frame-ui", "shadcn", "mui"];
export const MOTION_LEVELS: readonly MotionLevel[] = ["none", "subtle", "full"];
export const DEFAULT_UI: UiOptions = { kit: "panel-frame-ui", theme: "default", motion: "subtle" };

/** The spec's `ui` (any part may be left out) with the defaults filled in. */
export function uiOptions(ui: Partial<UiOptions> | undefined): UiOptions {
  return { ...DEFAULT_UI, ...(ui ?? {}) };
}

/** Why a spec's `ui` is not usable, as messages (none when it is). */
export function uiOptionErrors(raw: unknown): string[] {
  if (raw === undefined) return [];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return [`ui must be an object { kit?, theme?, motion? }.`];
  const errors: string[] = [];
  const ui = raw as Record<string, unknown>;
  for (const key of Object.keys(ui)) if (!["kit", "theme", "motion"].includes(key)) errors.push(`ui.${key} is not a ui option (kit, theme, motion).`);
  if (ui.kit !== undefined && !KIT_IDS.includes(ui.kit as KitId)) errors.push(`ui.kit must be one of ${KIT_IDS.join(", ")}.`);
  if (ui.theme !== undefined && (typeof ui.theme !== "string" || themeById(ui.theme) === undefined))
    errors.push(`ui.theme must be one of ${THEMES.map((t) => t.id).join(", ")}.`);
  if (ui.motion !== undefined && !MOTION_LEVELS.includes(ui.motion as MotionLevel)) errors.push(`ui.motion must be one of ${MOTION_LEVELS.join(", ")}.`);
  return errors;
}

type Kit = {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  /** Ships vendor/<PFU_TARBALL_NAME> and depends on it. */
  tarball: boolean;
  /** Files from web-ui/shared/ the kit's adapter imports, copied beside it. */
  shared: string[];
  /** vite.config.ts: imports and plugin calls besides react(). */
  viteImports: string[];
  vitePlugins: string[];
};

const MOTION = "12.43.0";

export const KITS: Record<KitId, Kit> = {
  "panel-frame-ui": {
    // panel-frame-ui depends on motion itself; the app does not import it.
    dependencies: { "panel-frame-ui": `file:vendor/${PFU_TARBALL_NAME}` },
    devDependencies: {},
    tarball: true,
    shared: [],
    viteImports: [],
    vitePlugins: [],
  },
  shadcn: {
    dependencies: { "class-variance-authority": "0.7.1", clsx: "2.1.1", motion: MOTION, "tailwind-merge": "3.7.0" },
    devDependencies: { "@tailwindcss/vite": "4.3.5", tailwindcss: "4.3.5" },
    tarball: false,
    shared: ["mode.ts", "motion.tsx"],
    viteImports: [`import tailwindcss from "@tailwindcss/vite";`],
    vitePlugins: ["tailwindcss()"],
  },
  mui: {
    dependencies: { "@emotion/react": "11.14.0", "@emotion/styled": "11.14.1", "@mui/material": "9.5.0", motion: MOTION },
    devDependencies: {},
    tarball: false,
    shared: ["mode.ts", "motion.tsx"],
    viteImports: [],
    vitePlugins: [],
  },
};

const WEB_UI_DIR = repoAsset("web-ui");

/** The kit's adapter, the contract and the shared files the adapter uses, as app path -> text: everything under src/web/ui/ but the theme. */
export function kitFiles(kit: KitId): Map<string, string> {
  const files = new Map<string, string>();
  files.set("src/web/ui/contract.ts", readFileSync(join(WEB_UI_DIR, "contract.ts"), "utf8"));
  for (const f of KITS[kit].shared) files.set(`src/web/ui/${f}`, readFileSync(join(WEB_UI_DIR, "shared", f), "utf8"));
  for (const f of readdirSync(join(WEB_UI_DIR, kit)).sort()) {
    if (files.has(`src/web/ui/${f}`) || f === "theme.ts" || f === "theme.css") throw new Error(`web-ui/${kit}/${f} would overwrite a shared or generated file`);
    files.set(`src/web/ui/${f}`, readFileSync(join(WEB_UI_DIR, kit, f), "utf8"));
  }
  return files;
}

/** src/web/ui/theme.ts: the theme's tokens and the motion level, for the kit's provider. */
export function themeTs(options: UiOptions): string {
  const theme = themeById(options.theme)!;
  return `// ${HEADER}
import type { MotionLevel, Theme } from "./contract.ts";

export const THEME: Theme = ${JSON.stringify(theme, null, 2)};

export const MOTION: MotionLevel = ${JSON.stringify(options.motion)};
`;
}

const kebabKey = (k: string): string => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const colorVars = (c: ThemeColors, indent: string): string =>
  Object.entries(c)
    .map(([k, v]) => `${indent}--ui-${kebabKey(k)}: ${v};`)
    .join("\n");

/**
 * src/web/ui/theme.css: the theme as --ui-* custom properties on <html>, light by default and dark under
 * data-theme="dark" (or "system" when the browser prefers dark), plus the page's own background, text and font.
 * Every kit reads these: panel-frame-ui and shadcn in CSS, MUI from theme.ts.
 */
export function themeCss(theme: Theme): string {
  const dark = colorVars(theme.dark, "  ");
  return `/* ${HEADER} Theme: ${theme.id}. */
:root {
  color-scheme: light;
${colorVars(theme.light, "  ")}
  --ui-radius-sm: ${theme.radius.sm}px;
  --ui-radius-md: ${theme.radius.md}px;
  --ui-radius-lg: ${theme.radius.lg}px;
  --ui-density: ${theme.density};
  --ui-font: ${theme.font};
  --ui-shadow: 0 14px 38px rgb(0 0 0 / 8%);
}

:root[data-theme="dark"] {
  color-scheme: dark;
${dark}
  --ui-shadow: 0 14px 38px rgb(0 0 0 / 40%);
}

@media (prefers-color-scheme: dark) {
  :root[data-theme="system"] {
    color-scheme: dark;
${colorVars(theme.dark, "    ")}
    --ui-shadow: 0 14px 38px rgb(0 0 0 / 40%);
  }
}

body {
  margin: 0;
  font-family: var(--ui-font);
  background: var(--ui-background);
  color: var(--ui-text);
}
`;
}

/** The script that applies the stored light/dark choice before paint (the same rules as web-ui/mode.ts). */
export function modeBootstrapScript(initial: Theme["mode"]): string {
  return `(() => { let m = ${JSON.stringify(initial)}; try { const s = localStorage.getItem("panel-frame-theme"); if (s === "system" || s === "light" || s === "dark") m = s; } catch {} document.documentElement.dataset.theme = m; })();`;
}

/** vite.config.ts for a kit: React, the kit's plugins, and the light/dark bootstrap inlined in <head>. */
export function viteConfig(options: UiOptions, header: string): string {
  const kit = KITS[options.kit];
  const theme = themeById(options.theme)!;
  const bootstrap =
    options.kit === "panel-frame-ui"
      ? `getThemeBootstrapScript({ type: "localStorage", key: "panel-frame-theme" }, { initialTheme: ${JSON.stringify(theme.mode)} })`
      : JSON.stringify(modeBootstrapScript(theme.mode));
  return `${header}
import react from "@vitejs/plugin-react";
${options.kit === "panel-frame-ui" ? `import { getThemeBootstrapScript } from "panel-frame-ui";\n` : ""}${kit.viteImports.map((i) => `${i}\n`).join("")}import { defineConfig, type Plugin } from "vite";

/** Inlines the light/dark bootstrap in index.html's <head>, so the stored choice applies before paint. */
const themeBootstrap = (): Plugin => ({
  name: "theme-bootstrap",
  transformIndexHtml: () => [{ tag: "script", children: ${bootstrap}, injectTo: "head" }],
});

export default defineConfig({
  root: "src/web",
  base: "/ui/",
  plugins: [${["react()", ...kit.vitePlugins, "themeBootstrap()"].join(", ")}],
  build: { outDir: "../../dist/web", emptyOutDir: true },
});
`;
}

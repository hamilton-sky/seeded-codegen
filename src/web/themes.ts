// The themes a spec's `ui.theme` picks from, as kit-neutral tokens (web-ui/contract.ts `Theme`): colors per mode,
// radii, density and a font. Every kit maps the same tokens onto its own styling, so `theme: paper` looks like
// paper in panel-frame-ui, shadcn and MUI alike. themes.test.ts holds the contrast rules.

/** web-ui/contract.ts's ThemeColors and Theme, restated here (src/ cannot import web-ui/); the app's typecheck
 * compares the generated src/web/ui/theme.ts with the contract's own. */
export type ThemeColors = Record<
  "background" | "surface" | "raised" | "text" | "muted" | "border" | "accent" | "onAccent" | "danger" | "dangerSurface" | "success" | "successSurface" | "warning" | "warningSurface",
  string
>;
export type Theme = {
  id: string;
  label: string;
  mode: "system" | "light" | "dark";
  light: ThemeColors;
  dark: ThemeColors;
  radius: { sm: number; md: number; lg: number };
  density: number;
  font: string;
};

const SYSTEM_FONT = `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

export const THEMES: readonly Theme[] = [
  {
    id: "default",
    label: "Default",
    mode: "system",
    light: {
      background: "#f5f7f6",
      surface: "#ffffff",
      raised: "#ffffff",
      text: "#202b28",
      muted: "#5d6965",
      border: "#dfe6e2",
      accent: "#236b55",
      onAccent: "#ffffff",
      danger: "#a44040",
      dangerSurface: "#fff0ed",
      success: "#276147",
      successSurface: "#e7f3eb",
      warning: "#795920",
      warningSurface: "#fbf1d8",
    },
    dark: {
      background: "#111715",
      surface: "#18201d",
      raised: "#1f2925",
      text: "#e4ebe8",
      muted: "#9aa7a2",
      border: "#2e3a36",
      accent: "#5cc09f",
      onAccent: "#0c1512",
      danger: "#f08a80",
      dangerSurface: "#3a1f1c",
      success: "#74cf9f",
      successSurface: "#19302a",
      warning: "#e2c06e",
      warningSurface: "#352c17",
    },
    radius: { sm: 7, md: 11, lg: 16 },
    density: 1,
    font: SYSTEM_FONT,
  },
  {
    id: "dark-compact",
    label: "Dark compact",
    mode: "dark",
    light: {
      background: "#f3f5f9",
      surface: "#ffffff",
      raised: "#ffffff",
      text: "#161b26",
      muted: "#556075",
      border: "#d9dee8",
      accent: "#2f5bd3",
      onAccent: "#ffffff",
      danger: "#b3261e",
      dangerSurface: "#fdecea",
      success: "#1d6b3f",
      successSurface: "#e4f4ea",
      warning: "#7a5600",
      warningSurface: "#fdf3d7",
    },
    dark: {
      background: "#0d1017",
      surface: "#141925",
      raised: "#1b2130",
      text: "#e6e9f0",
      muted: "#9aa3b5",
      border: "#283044",
      accent: "#7aa2ff",
      onAccent: "#0b1020",
      danger: "#ff8a80",
      dangerSurface: "#3a1716",
      success: "#6fd69b",
      successSurface: "#13301f",
      warning: "#f2c14e",
      warningSurface: "#332812",
    },
    radius: { sm: 4, md: 6, lg: 8 },
    density: 0.78,
    font: `Inter, ${SYSTEM_FONT}`,
  },
  {
    id: "ocean",
    label: "Ocean",
    mode: "light",
    light: {
      background: "#eef6fb",
      surface: "#ffffff",
      raised: "#ffffff",
      text: "#0f2a3d",
      muted: "#47667a",
      border: "#cfe2ee",
      accent: "#0a6aa6",
      onAccent: "#ffffff",
      danger: "#b4232c",
      dangerSurface: "#fdeced",
      success: "#13734e",
      successSurface: "#e2f5ec",
      warning: "#80520a",
      warningSurface: "#fcf0d9",
    },
    dark: {
      background: "#06141f",
      surface: "#0b1f2e",
      raised: "#12293b",
      text: "#e2f0f8",
      muted: "#94b3c6",
      border: "#1d3a50",
      accent: "#4fb6ec",
      onAccent: "#04121c",
      danger: "#ff8f8f",
      dangerSurface: "#3a1519",
      success: "#5fd3a2",
      successSurface: "#0f3326",
      warning: "#f0c060",
      warningSurface: "#33270f",
    },
    radius: { sm: 999, md: 18, lg: 24 },
    density: 1.05,
    font: `ui-rounded, "SF Pro Rounded", Nunito, ${SYSTEM_FONT}`,
  },
  {
    id: "paper",
    label: "Paper",
    mode: "light",
    light: {
      background: "#f7f2e8",
      surface: "#fffdf8",
      raised: "#fffdf8",
      text: "#2b2419",
      muted: "#655a49",
      border: "#e3d9c6",
      accent: "#8a3b12",
      onAccent: "#fffdf8",
      danger: "#9e2a1e",
      dangerSurface: "#fbe9e4",
      success: "#3d6420",
      successSurface: "#ecf3e0",
      warning: "#76530c",
      warningSurface: "#f8eed3",
    },
    dark: {
      background: "#1b1814",
      surface: "#23201b",
      raised: "#2c2822",
      text: "#efe7da",
      muted: "#b5aa98",
      border: "#3d372e",
      accent: "#e39a6b",
      onAccent: "#1b1814",
      danger: "#f19484",
      dangerSurface: "#3b201b",
      success: "#a6cf7f",
      successSurface: "#263219",
      warning: "#e6c27a",
      warningSurface: "#362c17",
    },
    radius: { sm: 2, md: 3, lg: 4 },
    density: 1.2,
    font: `Charter, "Iowan Old Style", Georgia, "Times New Roman", serif`,
  },
  {
    id: "terminal",
    label: "Terminal",
    mode: "dark",
    light: {
      background: "#f2f5f0",
      surface: "#ffffff",
      raised: "#ffffff",
      text: "#14210f",
      muted: "#4f5f48",
      border: "#d3dccd",
      accent: "#1f6f1a",
      onAccent: "#ffffff",
      danger: "#a3261d",
      dangerSurface: "#fbe9e7",
      success: "#1f6f1a",
      successSurface: "#e3f2df",
      warning: "#735400",
      warningSurface: "#f7efd2",
    },
    dark: {
      background: "#050805",
      surface: "#0b110b",
      raised: "#111a11",
      text: "#c8f5c0",
      muted: "#86b07e",
      border: "#1f3320",
      accent: "#39ff6a",
      onAccent: "#031006",
      danger: "#ff6e6e",
      dangerSurface: "#2b0d0d",
      success: "#39ff6a",
      successSurface: "#0b2612",
      warning: "#ffd75e",
      warningSurface: "#2a2208",
    },
    radius: { sm: 0, md: 0, lg: 2 },
    density: 0.85,
    font: `ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`,
  },
];

/** The ids are declared on the spec side, which validates `ui.theme` against them; ui-options.test.ts holds them equal to THEMES' ids. */
export { THEME_IDS } from "../http/ui-options";

export function themeById(id: string): Theme | undefined {
  return THEMES.find((t) => t.id === id);
}

/** Relative luminance of a #rrggbb color (WCAG 2). */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two #rrggbb colors. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

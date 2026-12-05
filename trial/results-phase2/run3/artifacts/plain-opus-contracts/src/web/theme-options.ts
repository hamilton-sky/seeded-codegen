import type { Palette, PalettePersistence, ThemePersistence } from "panel-frame-ui";

export const themePersistence: ThemePersistence = { type: "localStorage", key: "panel-frame-theme" };

/** Light mode uses the built-in paper palette; dark mode uses the app's own dark tokens (theme.css). */
const own: readonly Palette[] = [
  {
    id: "ledger-night",
    mode: "dark",
    name: "Ledger night",
    preview: {
      background: "#16140f",
      surface: "#1f1c16",
      border: "#3a352b",
      text: "#ece6da",
      muted: "#b3ab9b",
      accent: "#e08a52",
      green: "#6fcf8f",
      red: "#f08a7e",
    },
  },
];

const persistence: PalettePersistence = { type: "localStorage", key: "contracts-palette" };

export const paletteOptions = {
  own,
  initial: { light: "paper", dark: "ledger-night" },
  persistence,
};

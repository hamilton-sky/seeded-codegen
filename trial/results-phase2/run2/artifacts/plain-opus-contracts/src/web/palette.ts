import { getPaletteBootstrapScript, type Palette, type PaletteChoice } from "panel-frame-ui";

/** The app's own dark look (its tokens live in theme.css); the light look is the built-in paper palette. */
export const ownPalettes: readonly Palette[] = [
  {
    id: "ledger-night",
    mode: "dark",
    name: "Ledger night",
    preview: {
      background: "#161513",
      surface: "#1f1d1a",
      border: "#3a3631",
      text: "#ece7df",
      muted: "#b3aca1",
      accent: "#e58a5a",
      green: "#5cc98a",
      red: "#f07a6e",
    },
  },
];

export const initialPalette: Partial<PaletteChoice> = { light: "paper", dark: "ledger-night" };
export const palettePersistence = { type: "localStorage", key: "vendor-contracts-palette" } as const;

export function paletteBootstrapScript(): string {
  return getPaletteBootstrapScript({ own: ownPalettes, initial: initialPalette, persistence: palettePersistence });
}

/** Theme settings shared by the inline bootstrap scripts (vite.config.ts) and the providers. */
export const themePersistence = { type: "localStorage", key: "panel-frame-theme" } as const;

/** The paper-like light theme unless someone picks otherwise. */
export const initialTheme = "light" as const;

/**
 * Light mode uses the paper palette. Dark mode uses the app's own palette, which leaves
 * `data-palette` unset so the dark tokens in theme.css apply.
 */
export const ownPalettes = [
  {
    id: "ledger-dark",
    mode: "dark",
    name: "Ledger",
    preview: {
      background: "#16140f",
      surface: "#1f1c16",
      border: "#3a352b",
      text: "#ece6d8",
      muted: "#a79f8d",
      accent: "#d9a95b",
      green: "#7fbf8e",
      red: "#e5857a",
    },
  },
] as const;

export const paletteOptions = {
  own: ownPalettes,
  initial: { light: "paper", dark: "ledger-dark" },
  persistence: { type: "localStorage", key: "contracts-palette" },
} as const;

// Light, dark or system: the choice the ModeControl offers, kept in localStorage "panel-frame-theme" and applied as
// <html data-theme>. Kits without their own (every kit but panel-frame-ui, which has ThemeProvider) use this.
// Copied as is beside such a kit's adapter (src/web/ui/mode.ts); vite.config.ts inlines the same rules in <head>
// (src/web/kits.ts modeBootstrapScript in the generator).
import { useCallback, useEffect, useState } from "react";
import type { ColorMode } from "./contract.ts";

export const MODE_STORAGE_KEY = "panel-frame-theme";

const isMode = (value: unknown): value is ColorMode => value === "system" || value === "light" || value === "dark";

/** The stored choice, or `fallback` when there is none (or storage is blocked). */
export function readMode(fallback: ColorMode): ColorMode {
  try {
    const stored = localStorage.getItem(MODE_STORAGE_KEY);
    return isMode(stored) ? stored : fallback;
  } catch {
    return fallback;
  }
}

/** `system` resolved against the browser's preference. */
export function resolveMode(mode: ColorMode): "light" | "dark" {
  if (mode !== "system") return mode;
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * The person's choice, the mode it resolves to now (following the system while the choice is `system`), and a
 * setter that stores the choice and applies it to <html data-theme>.
 */
export function useColorMode(initial: ColorMode): { mode: ColorMode; resolved: "light" | "dark"; setMode: (mode: ColorMode) => void } {
  const [mode, setModeState] = useState<ColorMode>(() => (typeof window === "undefined" ? initial : readMode(initial)));
  const [resolved, setResolved] = useState<"light" | "dark">(() => (typeof window === "undefined" ? (initial === "dark" ? "dark" : "light") : resolveMode(mode)));
  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    setResolved(resolveMode(mode));
    if (mode !== "system" || typeof matchMedia !== "function") return undefined;
    const query = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => setResolved(query.matches ? "dark" : "light");
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, [mode]);
  const setMode = useCallback((next: ColorMode) => {
    try {
      localStorage.setItem(MODE_STORAGE_KEY, next);
    } catch {
      // Storage blocked: the choice lasts until the page is left.
    }
    setModeState(next);
  }, []);
  return { mode, resolved, setMode };
}

export type Theme = "light" | "dark";

const STORAGE_KEY = "panel-frame-theme";

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function setTheme(theme: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // storage may be unavailable; the theme still applies for this page
  }
  document.documentElement.dataset.theme = theme;
}

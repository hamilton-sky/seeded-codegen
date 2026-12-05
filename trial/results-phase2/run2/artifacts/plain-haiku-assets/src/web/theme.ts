export type Theme = "light" | "dark";

const KEY = "panel-frame-theme";

export function currentTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function applyTheme(theme: Theme): void {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // storage unavailable: the theme still applies for this page
  }
  document.documentElement.dataset.theme = theme;
}

export function initTheme(): void {
  document.documentElement.dataset.theme = currentTheme();
}

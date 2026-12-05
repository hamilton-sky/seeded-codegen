// The theme is stored under panel-frame-theme, the key the screenshots set before the page loads.

const KEY = 'panel-frame-theme';

export type Theme = 'light' | 'dark';

export function currentTheme(): Theme {
  return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

export function setTheme(theme: Theme): void {
  localStorage.setItem(KEY, theme);
  applyTheme(theme);
}

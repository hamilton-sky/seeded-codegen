import { create } from "zustand";
import { ROLE_KEY, USER_KEY } from "./api.ts";

type Theme = "light" | "dark";
const THEME_KEY = "panel-frame-theme";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

interface SessionState {
  userId: string | null;
  role: string | null;
  theme: Theme;
  signIn: (userId: string, role: string | null) => void;
  signOut: () => void;
  setTheme: (t: Theme) => void;
}

const initialTheme = (): Theme => (read(THEME_KEY) === "light" ? "light" : "dark");

export function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  document.documentElement.style.colorScheme = t;
}

export const useSession = create<SessionState>((set) => ({
  userId: read(USER_KEY),
  role: read(ROLE_KEY),
  theme: initialTheme(),
  signIn: (userId, role) => {
    write(USER_KEY, userId);
    write(ROLE_KEY, role);
    set({ userId, role });
  },
  signOut: () => {
    write(USER_KEY, null);
    write(ROLE_KEY, null);
    set({ userId: null, role: null });
  },
  setTheme: (theme) => {
    write(THEME_KEY, theme);
    applyTheme(theme);
    set({ theme });
  },
}));

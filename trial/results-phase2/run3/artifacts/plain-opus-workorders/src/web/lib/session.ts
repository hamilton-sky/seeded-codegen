import { create } from "zustand";
import { ROLE_KEY, USER_KEY, queryClient } from "./api.ts";

type Session = {
  userId: string | null;
  role: string | null;
  signIn: (userId: string, role: string | null) => void;
  signOut: () => void;
};

export const useSession = create<Session>()((set) => ({
  userId: localStorage.getItem(USER_KEY),
  role: localStorage.getItem(ROLE_KEY),
  signIn: (userId, role) => {
    localStorage.setItem(USER_KEY, userId);
    if (role) localStorage.setItem(ROLE_KEY, role);
    else localStorage.removeItem(ROLE_KEY);
    set({ userId, role });
    void queryClient.invalidateQueries();
  },
  signOut: () => {
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(ROLE_KEY);
    set({ userId: null, role: null });
    void queryClient.invalidateQueries();
  },
}));

type Theme = "light" | "dark";
const THEME_KEY = "panel-frame-theme";

function readTheme(): Theme {
  const t = document.documentElement.dataset.theme ?? localStorage.getItem(THEME_KEY);
  return t === "light" ? "light" : "dark";
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

export const useTheme = create<{ theme: Theme; toggle: () => void }>()((set, get) => ({
  theme: readTheme(),
  toggle: () => {
    const theme: Theme = get().theme === "dark" ? "light" : "dark";
    localStorage.setItem(THEME_KEY, theme);
    applyTheme(theme);
    set({ theme });
  },
}));

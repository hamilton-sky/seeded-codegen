import { create } from "zustand";

export type ThemeMode = "light" | "dark";

const THEME_KEY = "panel-frame-theme";

function initialTheme(): ThemeMode {
  const current = document.documentElement.dataset.theme;
  return current === "dark" ? "dark" : "light";
}

export const useThemeStore = create<{ mode: ThemeMode; toggle: () => void }>((set, get) => ({
  mode: initialTheme(),
  toggle: () => {
    const mode: ThemeMode = get().mode === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch {
      /* storage may be unavailable */
    }
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
    set({ mode });
  },
}));

/** Filter drafts of the sessions list: what is typed but not yet applied. */
export type SessionFilters = {
  q: string;
  roomId: string;
  speakerIds: string;
  tracks: string[];
  level: string;
  status: string;
  startsFrom: string;
  startsBefore: string;
};

export const emptySessionFilters: SessionFilters = {
  q: "",
  roomId: "",
  speakerIds: "",
  tracks: [],
  level: "",
  status: "",
  startsFrom: "",
  startsBefore: "",
};

export const useSessionFilterStore = create<{
  draft: SessionFilters;
  set: (patch: Partial<SessionFilters>) => void;
  reset: (to: SessionFilters) => void;
}>((set) => ({
  draft: emptySessionFilters,
  set: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),
  reset: (to) => set({ draft: to }),
}));

/** The session picked on a speaker's page, to add the speaker to. */
export const useSpeakerPageStore = create<{ pick: string; setPick: (id: string) => void }>((set) => ({
  pick: "",
  setPick: (pick) => set({ pick }),
}));

/** The speaker picked on a session's page, to add to it. */
export const useSessionPageStore = create<{ pick: string; setPick: (id: string) => void }>((set) => ({
  pick: "",
  setPick: (pick) => set({ pick }),
}));

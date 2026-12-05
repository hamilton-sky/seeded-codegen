import { create } from "zustand";
import { ROLE_KEY, USER_KEY, storedSession } from "./api.ts";

type SessionState = {
  userId: string | null;
  role: string | null;
  signIn: (userId: string, role: string | null) => void;
  signOut: () => void;
};

export const useSession = create<SessionState>()((set) => ({
  ...storedSession(),
  signIn: (userId, role) => {
    try {
      window.localStorage.setItem(USER_KEY, userId);
      if (role) window.localStorage.setItem(ROLE_KEY, role);
      else window.localStorage.removeItem(ROLE_KEY);
    } catch {
      // ignore
    }
    set({ userId, role });
  },
  signOut: () => {
    try {
      window.localStorage.removeItem(USER_KEY);
      window.localStorage.removeItem(ROLE_KEY);
    } catch {
      // ignore
    }
    set({ userId: null, role: null });
  },
}));

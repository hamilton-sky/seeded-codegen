import { create } from "zustand";
import { ROLE_KEY, USER_KEY } from "./api.ts";

type Session = {
  userId: string | null;
  role: string | null;
  signIn: (userId: string, coordinator: boolean) => void;
  signOut: () => void;
};

/** Who the UI acts as, kept in localStorage so the API headers follow it. */
export const useSession = create<Session>((set) => ({
  userId: localStorage.getItem(USER_KEY),
  role: localStorage.getItem(ROLE_KEY),
  signIn: (userId, coordinator) => {
    localStorage.setItem(USER_KEY, userId);
    if (coordinator) localStorage.setItem(ROLE_KEY, "coordinator");
    else localStorage.removeItem(ROLE_KEY);
    set({ userId, role: coordinator ? "coordinator" : null });
  },
  signOut: () => {
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(ROLE_KEY);
    set({ userId: null, role: null });
  },
}));

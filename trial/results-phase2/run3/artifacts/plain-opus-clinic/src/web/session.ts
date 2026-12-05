import { create } from "zustand";

export const USER_KEY = "codegen-user-id";
export const ROLE_KEY = "codegen-user-role";
export const ROLES = ["reception", "practitioner", "manager"] as const;

function read(key: string): string | null {
  try {
    const v = window.localStorage.getItem(key);
    return v && v.trim() ? v : null;
  } catch {
    return null;
  }
}

interface SessionState {
  userId: string | null;
  role: string | null;
  signIn: (userId: string, role: string | null) => void;
  signOut: () => void;
}

/** Who the UI acts as. It starts with nobody unless localStorage says otherwise. */
export const useSession = create<SessionState>((set) => ({
  userId: read(USER_KEY),
  role: read(ROLE_KEY),
  signIn: (userId, role) => {
    window.localStorage.setItem(USER_KEY, userId);
    if (role) window.localStorage.setItem(ROLE_KEY, role);
    else window.localStorage.removeItem(ROLE_KEY);
    set({ userId, role });
  },
  signOut: () => {
    window.localStorage.removeItem(USER_KEY);
    window.localStorage.removeItem(ROLE_KEY);
    set({ userId: null, role: null });
  },
}));

export function authHeaders(): Record<string, string> {
  const userId = read(USER_KEY);
  if (!userId) return {};
  const role = read(ROLE_KEY);
  return role ? { "x-user-id": userId, "x-user-role": role } : { "x-user-id": userId };
}

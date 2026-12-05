import { create } from "zustand";

// The caller's identity lives in localStorage under these keys; the API reads it on every request.
export const STORAGE_KEYS = {
  userId: "codegen-user-id",
  role: "codegen-user-role",
} as const;

export function readStored(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeStored(key: string, value: string): void {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // Storage is unavailable; the session lasts for this page only.
  }
}

interface SessionState {
  userId: string;
  role: string;
  signIn: (userId: string, role: string) => void;
  signOut: () => void;
}

export const useSession = create<SessionState>((set) => ({
  userId: readStored(STORAGE_KEYS.userId),
  role: readStored(STORAGE_KEYS.role),
  signIn: (userId, role) => {
    writeStored(STORAGE_KEYS.userId, userId);
    writeStored(STORAGE_KEYS.role, role);
    set({ userId, role });
  },
  signOut: () => {
    writeStored(STORAGE_KEYS.userId, "");
    writeStored(STORAGE_KEYS.role, "");
    set({ userId: "", role: "" });
  },
}));

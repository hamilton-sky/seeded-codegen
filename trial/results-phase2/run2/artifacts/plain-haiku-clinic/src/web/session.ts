import { create } from "zustand";

// Who the UI acts as. The server never holds this; it lives in the browser under these keys.
const ID_KEY = "codegen-user-id";
const ROLE_KEY = "codegen-user-role";

interface SessionState {
  userId: string;
  role: string;
  setUserId: (value: string) => void;
  setRole: (value: string) => void;
}

function read(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function write(key: string, value: string): void {
  if (value) localStorage.setItem(key, value);
  else localStorage.removeItem(key);
}

export const useSession = create<SessionState>()((set) => ({
  userId: read(ID_KEY),
  role: read(ROLE_KEY),
  setUserId: (value) => {
    write(ID_KEY, value.trim());
    set({ userId: value });
  },
  setRole: (value) => {
    write(ROLE_KEY, value);
    set({ role: value });
  },
}));

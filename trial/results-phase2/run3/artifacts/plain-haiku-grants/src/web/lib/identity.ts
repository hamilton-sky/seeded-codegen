import { create } from "zustand";

// Who the UI acts as. Kept in localStorage under the keys the page objects set.
export interface IdentityState {
  userName: string;
  role: string;
  signIn: (userName: string, role: string) => void;
  signOut: () => void;
}

const USER_KEY = "codegen-user-id";
const ROLE_KEY = "codegen-user-role";

function readStored(): { userName: string; role: string } {
  try {
    return {
      userName: localStorage.getItem(USER_KEY) ?? "",
      role: localStorage.getItem(ROLE_KEY) ?? "",
    };
  } catch {
    return { userName: "", role: "" };
  }
}

export const useIdentity = create<IdentityState>()((set) => ({
  ...readStored(),
  signIn: (userName, role) => {
    localStorage.setItem(USER_KEY, userName);
    if (role) localStorage.setItem(ROLE_KEY, role);
    else localStorage.removeItem(ROLE_KEY);
    set({ userName, role });
  },
  signOut: () => {
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(ROLE_KEY);
    set({ userName: "", role: "" });
  },
}));

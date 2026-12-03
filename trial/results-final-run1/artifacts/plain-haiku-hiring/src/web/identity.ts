import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface IdentityState {
  name: string;
  role: string;
  setName: (name: string) => void;
  setRole: (role: string) => void;
}

// Who is signed in. Kept in localStorage so a reload keeps the user.
export const useIdentity = create<IdentityState>()(
  persist(
    (set) => ({
      name: "",
      role: "",
      setName: (name) => set({ name }),
      setRole: (role) => set({ role }),
    }),
    { name: "hiring-identity" },
  ),
);

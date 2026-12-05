import { create } from "zustand";

type IdentityState = {
  userId: string;
  coordinator: boolean;
  set: (userId: string, coordinator: boolean) => void;
};

/** Who the UI acts as. Starts with nobody signed in unless a user name is stored. */
export const useIdentity = create<IdentityState>()((set) => ({
  userId: localStorage.getItem("codegen-user-id") ?? "",
  coordinator: localStorage.getItem("codegen-user-role") === "coordinator",
  set: (userId, coordinator) => {
    if (userId) localStorage.setItem("codegen-user-id", userId);
    else localStorage.removeItem("codegen-user-id");
    if (userId && coordinator) localStorage.setItem("codegen-user-role", "coordinator");
    else localStorage.removeItem("codegen-user-role");
    set({ userId, coordinator: Boolean(userId) && coordinator });
  },
}));

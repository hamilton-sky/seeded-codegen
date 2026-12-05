import { create } from "zustand";

const ID_KEY = "codegen-user-id";
const ROLE_KEY = "codegen-user-role";

function store(key: string, value: string): void {
  if (value) localStorage.setItem(key, value);
  else localStorage.removeItem(key);
}

/** Who the desk is acting as. Starts as nobody; kept in localStorage for the API calls. */
export const useSession = create<{
  userId: string;
  role: string;
  setUserId: (userId: string) => void;
  setRole: (role: string) => void;
}>()((set) => ({
  userId: localStorage.getItem(ID_KEY) ?? "",
  role: localStorage.getItem(ROLE_KEY) ?? "",
  setUserId: (userId) => {
    store(ID_KEY, userId);
    set({ userId });
  },
  setRole: (role) => {
    store(ROLE_KEY, role);
    set({ role });
  },
}));

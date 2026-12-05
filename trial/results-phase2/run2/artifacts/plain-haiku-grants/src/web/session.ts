import { create } from 'zustand';

const USER_KEY = 'codegen-user-id';
const ROLE_KEY = 'codegen-user-role';

export function readStored(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeStored(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // Storage unavailable: the session lasts for this page only.
  }
}

interface SessionState {
  userId: string;
  role: string;
  save: (userId: string, role: string) => void;
}

// Who the UI acts as. Nobody is signed in until a user name is saved.
export const useSession = create<SessionState>()((set) => ({
  userId: readStored(USER_KEY),
  role: readStored(ROLE_KEY),
  save: (userId, role) => {
    writeStored(USER_KEY, userId);
    writeStored(ROLE_KEY, role);
    set({ userId, role });
  },
}));

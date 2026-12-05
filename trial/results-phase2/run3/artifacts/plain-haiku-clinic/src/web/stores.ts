import { create } from 'zustand';

function readItem(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeItem(key: string, value: string): void {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // storage unavailable: the sign-in lasts for this page only
  }
}

// Who the desk is acting as. Kept in the browser, sent with every request.
interface SignInState {
  userId: string;
  role: string;
  signIn: (userId: string, role: string) => void;
}

export const useSignIn = create<SignInState>()((set) => ({
  userId: readItem('codegen-user-id'),
  role: readItem('codegen-user-role'),
  signIn: (userId, role) => {
    writeItem('codegen-user-id', userId);
    writeItem('codegen-user-role', role);
    set({ userId, role });
  },
}));

// Filter drafts for one list page: the values typed into the filter form before Apply.
interface DraftState {
  values: Record<string, string>;
  setValue: (key: string, value: string) => void;
  replace: (values: Record<string, string>) => void;
}

function createDrafts() {
  return create<DraftState>()((set) => ({
    values: {},
    setValue: (key, value) => set((s) => ({ values: { ...s.values, [key]: value } })),
    replace: (values) => set({ values }),
  }));
}

export const draftStores = {
  practitioners: createDrafts(),
  patients: createDrafts(),
  appointments: createDrafts(),
};

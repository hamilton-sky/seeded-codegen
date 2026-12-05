import { create } from "zustand";
import { ROLE_KEY, USER_KEY } from "./api.ts";

/** Who the UI acts as; mirrors localStorage so the page objects can sign in before load. */
type Session = { userId: string; role: string; set: (userId: string, role: string) => void };
export const useSession = create<Session>((set) => ({
  userId: localStorage.getItem(USER_KEY) ?? "",
  role: localStorage.getItem(ROLE_KEY) ?? "",
  set: (userId, role) => {
    if (userId) localStorage.setItem(USER_KEY, userId);
    else localStorage.removeItem(USER_KEY);
    if (userId && role) localStorage.setItem(ROLE_KEY, role);
    else localStorage.removeItem(ROLE_KEY);
    set({ userId, role: userId ? role : "" });
  },
}));

/** A form draft: values typed so far, kept while the person moves around the app. */
type Draft<T> = { values: T; set: (patch: Partial<T>) => void; reset: () => void };
function draftStore<T extends object>(empty: T) {
  return create<Draft<T>>((set) => ({
    values: empty,
    set: (patch) => set((s) => ({ values: { ...s.values, ...patch } })),
    reset: () => set({ values: empty }),
  }));
}

export type VolunteerDraft = { fullName: string; phone: string; email: string; userName: string };
export const useVolunteerDraft = draftStore<VolunteerDraft>({ fullName: "", phone: "", email: "", userName: "" });

export type ShiftDraft = { title: string; startsAt: string; endsAt: string; cap: string };
export const useShiftDraft = draftStore<ShiftDraft>({ title: "", startsAt: "", endsAt: "", cap: "" });

export type SignupDraft = { shiftId: string; volunteerId: string };
export const useSignupDraft = draftStore<SignupDraft>({ shiftId: "", volunteerId: "" });

/** Filter drafts: what is typed in the filter form before Apply. */
export type ShiftFilters = { status: string; startsFrom: string; startsTo: string; spotsMin: string; spotsMax: string };
export const useShiftFilters = draftStore<ShiftFilters>({ status: "", startsFrom: "", startsTo: "", spotsMin: "", spotsMax: "" });

export type SignupFilters = { shiftId: string; volunteerId: string; status: string };
export const useSignupFilters = draftStore<SignupFilters>({ shiftId: "", volunteerId: "", status: "" });

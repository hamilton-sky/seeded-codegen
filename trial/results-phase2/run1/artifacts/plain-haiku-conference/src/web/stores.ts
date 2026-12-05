import { create } from "zustand";

/** The session filter form before Apply: UI state the server never sees. */
export type SessionFilters = {
  q: string;
  roomId: string;
  speakerIds: string;
  tracks: string[];
  level: string;
  status: string;
  from: string;
  to: string;
};

export const emptySessionFilters: SessionFilters = {
  q: "",
  roomId: "",
  speakerIds: "",
  tracks: [],
  level: "",
  status: "",
  from: "",
  to: "",
};

export const useSessionFilterDraft = create<{
  draft: SessionFilters;
  setDraft: (patch: Partial<SessionFilters>) => void;
  replaceDraft: (draft: SessionFilters) => void;
}>((set) => ({
  draft: emptySessionFilters,
  setDraft: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),
  replaceDraft: (draft) => set({ draft }),
}));

/** The session picked in the speaker page's "add to session" control. */
export const useSpeakerSessionPick = create<{
  sessionId: string;
  setSessionId: (id: string) => void;
}>((set) => ({
  sessionId: "",
  setSessionId: (sessionId) => set({ sessionId }),
}));

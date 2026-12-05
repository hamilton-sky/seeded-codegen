import { create } from "zustand";

// The session list's filter form, before Apply. Applied filters live in the URL.
export interface FilterDraft {
  q: string;
  roomId: string;
  speakerIds: string;
  tracks: string[];
  level: string;
  status: string;
  from: string;
  to: string;
}

export function blankFilters(): FilterDraft {
  return { q: "", roomId: "", speakerIds: "", tracks: [], level: "", status: "", from: "", to: "" };
}

interface FilterStore extends FilterDraft {
  patch: (change: Partial<FilterDraft>) => void;
  reset: () => void;
}

export const useSessionFilters = create<FilterStore>()((set) => ({
  ...blankFilters(),
  patch: (change) => set(change),
  reset: () => set(blankFilters()),
}));

export function filtersToParams(f: FilterDraft): URLSearchParams {
  const params = new URLSearchParams();
  const put = (key: string, value: string) => {
    if (value.trim() !== "") params.set(key, value.trim());
  };
  put("q", f.q);
  put("roomId", f.roomId);
  put("speakerIds", f.speakerIds);
  put("level", f.level);
  put("status", f.status);
  put("from", f.from);
  put("to", f.to);
  for (const track of f.tracks) params.append("tracks", track);
  return params;
}

export function paramsToFilters(params: URLSearchParams): FilterDraft {
  return {
    q: params.get("q") ?? "",
    roomId: params.get("roomId") ?? "",
    speakerIds: params.get("speakerIds") ?? "",
    tracks: params.getAll("tracks"),
    level: params.get("level") ?? "",
    status: params.get("status") ?? "",
    from: params.get("from") ?? "",
    to: params.get("to") ?? "",
  };
}

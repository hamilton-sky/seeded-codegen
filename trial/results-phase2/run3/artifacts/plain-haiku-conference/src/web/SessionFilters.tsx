import { Box, Button, Stack, TextField } from "@mui/material";
import { useEffect } from "react";
import { create } from "zustand";
import { LEVELS, STATUSES, TRACKS } from "../shared/constants";
import { useRefLists, type Lists } from "./lib";

/** The filter form's drafts. The URL holds the applied filters; this holds what is typed. */
export interface Draft {
  q: string;
  roomId: string;
  speakerIds: string;
  tracks: string[];
  level: string;
  status: string;
  from: string;
  to: string;
}

export const EMPTY_DRAFT: Draft = {
  q: "",
  roomId: "",
  speakerIds: "",
  tracks: [],
  level: "",
  status: "",
  from: "",
  to: "",
};

export const useSessionDraft = create<{
  draft: Draft;
  patch: (p: Partial<Draft>) => void;
  reset: (d: Draft) => void;
}>((set) => ({
  draft: EMPTY_DRAFT,
  patch: (p) => set((s) => ({ draft: { ...s.draft, ...p } })),
  reset: (d) => set({ draft: d }),
}));

export function draftFromParams(p: URLSearchParams): Draft {
  return {
    q: p.get("q") ?? "",
    roomId: p.get("roomId") ?? "",
    speakerIds: p.get("speakerIds") ?? "",
    tracks: p.getAll("tracks"),
    level: p.get("level") ?? "",
    status: p.get("status") ?? "",
    from: p.get("startsAt.gte") ?? "",
    to: p.get("startsAt.lt") ?? "",
  };
}

export function paramsFromDraft(d: Draft): URLSearchParams {
  const p = new URLSearchParams();
  const set = (k: string, v: string) => {
    if (v.trim()) p.set(k, v.trim());
  };
  set("q", d.q);
  set("roomId", d.roomId);
  set("speakerIds", d.speakerIds);
  for (const t of d.tracks) p.append("tracks", t);
  set("level", d.level);
  set("status", d.status);
  set("startsAt.gte", d.from);
  set("startsAt.lt", d.to);
  return p;
}

const selectProps = { native: true } as const;

export function SessionFilters({
  params,
  onApply,
  onClear,
}: {
  params: URLSearchParams;
  onApply: (p: URLSearchParams) => void;
  onClear: () => void;
}) {
  const lists: Lists = useRefLists();
  const draft = useSessionDraft((s) => s.draft);
  const patch = useSessionDraft((s) => s.patch);
  const reset = useSessionDraft((s) => s.reset);

  const urlKey = params.toString();
  useEffect(() => {
    reset(draftFromParams(new URLSearchParams(urlKey)));
  }, [urlKey, reset]);

  return (
    <Box
      component="form"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        onApply(paramsFromDraft(useSessionDraft.getState().draft));
      }}
      sx={{ mb: 2 }}
    >
      <Stack direction={{ xs: "column", md: "row" }} gap={2} flexWrap="wrap">
        <TextField
          id="sessions-search"
          type="search"
          label="Search"
          value={draft.q}
          onChange={(e) => patch({ q: e.target.value })}
          inputProps={{ "data-testid": "sessions-search" }}
        />
        <TextField
          id="sessions-filter-roomId"
          select
          label="Room"
          value={draft.roomId}
          onChange={(e) => patch({ roomId: e.target.value })}
          SelectProps={selectProps}
          inputProps={{ "data-testid": "sessions-filter-roomId" }}
        >
          <option value="" />
          {lists.rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </TextField>
        <TextField
          id="sessions-filter-speakerIds"
          select
          label="Speaker"
          value={draft.speakerIds}
          onChange={(e) => patch({ speakerIds: e.target.value })}
          SelectProps={selectProps}
          inputProps={{ "data-testid": "sessions-filter-speakerIds" }}
        >
          <option value="" />
          {lists.speakers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.fullName}
            </option>
          ))}
        </TextField>
        <TextField
          id="sessions-filter-tracks"
          select
          label="Tracks"
          value={draft.tracks}
          onChange={(e) =>
            patch({ tracks: Array.from((e.target as unknown as HTMLSelectElement).selectedOptions, (o) => o.value) })
          }
          SelectProps={{ native: true, multiple: true }}
          inputProps={{ "data-testid": "sessions-filter-tracks" }}
        >
          {TRACKS.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </TextField>
        <TextField
          id="sessions-filter-level"
          select
          label="Level"
          value={draft.level}
          onChange={(e) => patch({ level: e.target.value })}
          SelectProps={selectProps}
          inputProps={{ "data-testid": "sessions-filter-level" }}
        >
          <option value="" />
          {LEVELS.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </TextField>
        <TextField
          id="sessions-filter-status"
          select
          label="Status"
          value={draft.status}
          onChange={(e) => patch({ status: e.target.value })}
          SelectProps={selectProps}
          inputProps={{ "data-testid": "sessions-filter-status" }}
        >
          <option value="" />
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </TextField>
        <TextField
          id="sessions-filter-startsAt-min"
          label="Starts at from"
          value={draft.from}
          onChange={(e) => patch({ from: e.target.value })}
          inputProps={{ "data-testid": "sessions-filter-startsAt-min" }}
        />
        <TextField
          id="sessions-filter-startsAt-max"
          label="Starts at to"
          value={draft.to}
          onChange={(e) => patch({ to: e.target.value })}
          inputProps={{ "data-testid": "sessions-filter-startsAt-max" }}
        />
      </Stack>
      <Stack direction="row" gap={1} sx={{ mt: 2 }}>
        <Button type="submit" variant="contained">
          Apply
        </Button>
        <Button
          variant="outlined"
          data-testid="sessions-clear-filters"
          onClick={() => {
            reset({ ...EMPTY_DRAFT, tracks: [] });
            onClear();
          }}
        >
          Clear
        </Button>
      </Stack>
    </Box>
  );
}

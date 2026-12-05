import { Alert, Box, Chip, Skeleton, Stack } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { api } from "./api";
import type { Field } from "./config";

export type Row = Record<string, any>;
export interface Lists {
  speakers: Row[];
  rooms: Row[];
}

/** The speakers and rooms, for turning ids into names. One cached query each. */
export function useRefLists(): Lists {
  const speakers = useQuery({ queryKey: ["speakers"], queryFn: () => api<Row[]>("GET", "/speakers") });
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: () => api<Row[]>("GET", "/rooms") });
  return { speakers: speakers.data ?? [], rooms: rooms.data ?? [] };
}

export function nameOf(ref: "speakers" | "rooms", id: string, lists: Lists): string {
  const row = lists[ref].find((r) => r.id === id);
  if (!row) return id;
  return ref === "speakers" ? row.fullName : row.name;
}

/** A value as it is shown in a table cell or on a detail page. */
export function cellNode(field: Field, row: Row, lists: Lists): ReactNode {
  const v = row[field.name];
  if (v === null || v === undefined || v === "") return "";
  if (field.kind === "ref") return nameOf(field.ref!, v, lists);
  if (field.kind === "refMany") {
    return (
      <Stack direction="row" gap={0.5} flexWrap="wrap">
        {(v as string[]).map((id, i) => (
          <Chip key={`${id}-${i}`} size="small" label={nameOf(field.ref!, id, lists)} />
        ))}
      </Stack>
    );
  }
  if (field.kind === "enumMany") return (v as string[]).join(", ");
  return String(v);
}

export function ErrorAlert({ testid, error }: { testid: string; error: unknown }) {
  if (!error) return null;
  const message = error instanceof Error ? error.message : "Something went wrong";
  return (
    <Alert severity="error" data-testid={testid} sx={{ my: 2 }}>
      {message}
    </Alert>
  );
}

export function Loading() {
  return (
    <Box aria-busy="true" sx={{ py: 2 }}>
      <Skeleton height={40} />
      <Skeleton height={40} />
      <Skeleton height={40} />
    </Box>
  );
}

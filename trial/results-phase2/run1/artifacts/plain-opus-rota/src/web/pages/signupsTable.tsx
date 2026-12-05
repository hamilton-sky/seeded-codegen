import { useQuery } from "@tanstack/react-query";
import type { TableColumn } from "panel-frame-ui";
import { api, keys, type Shift, type Signup, type Volunteer } from "../api.ts";
import { RowTable, StatusBadge } from "../common.tsx";

export function useShifts() {
  return useQuery({ queryKey: keys.shifts, queryFn: () => api<Shift[]>("GET", "/shifts") });
}

export function useVolunteers() {
  return useQuery({ queryKey: keys.volunteers, queryFn: () => api<Volunteer[]>("GET", "/volunteers") });
}

/** Sign-up columns, with references shown by their display values. */
export function signupColumns(
  shifts: Shift[] | undefined,
  volunteers: Volunteer[] | undefined,
  omit?: "shiftId" | "volunteerId",
): TableColumn<Signup>[] {
  const title = new Map((shifts ?? []).map((s) => [s.id, s.title]));
  const name = new Map((volunteers ?? []).map((v) => [v.id, v.fullName]));
  const cols: TableColumn<Signup>[] = [
    { key: "id", header: "Id", cell: (r) => <code className="app-id">{r.id}</code> },
    { key: "shiftId", header: "Shift", cell: (r) => title.get(r.shiftId) ?? r.shiftId },
    { key: "volunteerId", header: "Volunteer", cell: (r) => name.get(r.volunteerId) ?? r.volunteerId },
    { key: "status", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
    { key: "signedUpBy", header: "Signed up by" },
  ];
  return cols.filter((c) => c.key !== omit);
}

export function ChildSignups({ rows, omit, caption }: { rows: Signup[]; omit: "shiftId" | "volunteerId"; caption: string }) {
  const shifts = useShifts();
  const volunteers = useVolunteers();
  if (rows.length === 0) return <p className="app-muted">No sign-ups yet.</p>;
  return <RowTable path="signups" caption={caption} rows={rows} columns={signupColumns(shifts.data, volunteers.data, omit)} />;
}

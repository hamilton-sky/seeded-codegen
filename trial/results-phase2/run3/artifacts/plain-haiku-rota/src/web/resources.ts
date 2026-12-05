export type Row = Record<string, unknown>;

export type FieldKind = "text" | "email" | "number" | "datetime" | "select";

export type Field = {
  name: string;
  label?: string;
  kind: FieldKind;
  required?: boolean;
  options?: readonly string[];
};

export type Filter = {
  key: string;
  label: string;
  /** The query parameter the API reads, e.g. startsAt.gte. */
  param: string;
  kind: "text" | "datetime" | "select" | "number";
  options?: readonly string[];
};

export type Resource = {
  path: string;
  singular: string;
  fields: Field[];
  columns: string[];
  filters: Filter[];
  editable: boolean;
  deletable: boolean;
  actions: { name: string; label: string }[];
};

/** "fullName" -> "Full name". */
export function labelOf(name: string, override?: string): string {
  if (override) return override;
  const s = name.replace(/([A-Z])/g, " $1").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const RESOURCES: Resource[] = [
  {
    path: "volunteers",
    singular: "Volunteer",
    fields: [
      { name: "fullName", kind: "text", required: true },
      { name: "phone", kind: "text", required: true },
      { name: "email", kind: "email" },
      { name: "userName", kind: "text", required: true },
    ],
    columns: ["fullName", "phone", "email", "userName", "shiftCount"],
    filters: [],
    editable: true,
    deletable: true,
    actions: [],
  },
  {
    path: "shifts",
    singular: "Shift",
    fields: [
      { name: "title", kind: "text", required: true },
      { name: "startsAt", label: "Starts at (UTC)", kind: "datetime", required: true },
      { name: "endsAt", label: "Ends at (UTC)", kind: "datetime", required: true },
      { name: "cap", label: "People needed", kind: "number", required: true },
    ],
    columns: ["title", "startsAt", "endsAt", "cap", "filled", "spotsLeft", "status"],
    filters: [
      { key: "status", label: "Status", param: "status", kind: "select", options: ["open", "cancelled"] },
      { key: "startsAt-min", label: "Starts from (UTC)", param: "startsAt.gte", kind: "datetime" },
      { key: "startsAt-max", label: "Starts before (UTC)", param: "startsAt.lt", kind: "datetime" },
      { key: "spotsLeft", label: "Spots left at least", param: "spotsLeft.gte", kind: "number" },
    ],
    editable: true,
    deletable: true,
    actions: [{ name: "cancel", label: "Cancel" }],
  },
  {
    path: "signups",
    singular: "Sign-up",
    fields: [
      { name: "shiftId", label: "Shift", kind: "text", required: true },
      { name: "volunteerId", label: "Volunteer", kind: "text", required: true },
    ],
    columns: ["shiftId", "volunteerId", "status", "signedUpBy"],
    filters: [
      { key: "shiftId", label: "Shift", param: "shiftId", kind: "text" },
      { key: "volunteerId", label: "Volunteer", param: "volunteerId", kind: "text" },
      { key: "status", label: "Status", param: "status", kind: "select", options: ["confirmed", "cancelled"] },
    ],
    editable: false,
    deletable: false,
    actions: [{ name: "cancel", label: "Cancel" }],
  },
];

/** "2031-05-03T09:00" from a datetime-local input becomes a UTC date-time with a Z. */
export function toZoned(raw: string): string {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw) ? `${raw}:00Z` : raw;
}

/** The API's UTC date-time as a datetime-local value. */
export function toLocalInput(iso: string): string {
  return iso.slice(0, 16);
}

export function show(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) {
    return v.map((x) => (x && typeof x === "object" && "title" in x ? String((x as Row).title) : String(x))).join(", ");
  }
  return String(v);
}

/** The form's text values as the JSON the API takes. */
export function toWire(res: Resource, values: Record<string, string>): Row {
  const out: Row = {};
  for (const f of res.fields) {
    const raw = (values[f.name] ?? "").trim();
    if (raw === "") {
      out[f.name] = f.required ? "" : null;
    } else if (f.kind === "number") {
      out[f.name] = /^-?\d+$/.test(raw) ? Number(raw) : raw;
    } else if (f.kind === "datetime") {
      out[f.name] = toZoned(raw);
    } else {
      out[f.name] = raw;
    }
  }
  return out;
}

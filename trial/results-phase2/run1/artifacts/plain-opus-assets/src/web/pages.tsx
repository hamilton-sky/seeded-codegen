import { useMutation, useQuery, type UseQueryResult } from "@tanstack/react-query";
import { Badge, Button, Pagination } from "panel-frame-ui";
import { laptopCreate, laptopMoves, type Laptop, type LaptopMove, type LaptopPage } from "../shared/laptops.ts";
import { licenceSeatCreate, type LicenceSeat } from "../shared/licence-seats.ts";
import { licenceCreate, type Licence } from "../shared/licences.ts";
import { departments, personCreate, type Person } from "../shared/people.ts";
import { api, queryClient } from "./api.ts";
import { Link, navigate, useRoute } from "./router.tsx";
import { filterStores, formStores } from "./stores.ts";
import { useState } from "react";
import {
  ChildTable,
  DetailView,
  FilterForm,
  FormView,
  ListView,
  message,
  nameOf,
  useLicences,
  usePeople,
  type Column,
} from "./ui.tsx";

const PAGE_SIZE = 20;

const personName = (p: Person) => p.fullName;
const licenceName = (l: Licence) => l.product;

/** Turns form text into the number the schema wants, leaving anything else as typed. */
function toNumber(v: string | undefined): unknown {
  const t = (v ?? "").trim();
  if (t === "") return undefined;
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : t;
}
const orNull = (v: string | undefined) => ((v ?? "").trim() === "" ? null : v);
const asStrings = (row: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, row[k] === null || row[k] === undefined ? "" : String(row[k])]));

function PersonLink({ id }: { id: string | null }) {
  const people = usePeople();
  if (!id) return null;
  return <Link to={`/ui/people/${id}`}>{nameOf(people.data, id, personName)}</Link>;
}
function LicenceLink({ id }: { id: string }) {
  const licences = useLicences();
  return <Link to={`/ui/licences/${id}`}>{nameOf(licences.data, id, licenceName)}</Link>;
}

const statusTone = { "in-stock": "neutral", assigned: "success", repair: "warning", retired: "danger" } as const;
function StatusBadge({ status }: { status: Laptop["status"] }) {
  return <Badge tone={statusTone[status]}>{status}</Badge>;
}

function useOne<T>(path: string, id: string) {
  return useQuery({ queryKey: [path, "one", id], queryFn: () => api<T>("GET", `/${path}/${id}`) });
}

/* ---------------- People ---------------- */

const personColumns: Column<Person>[] = [
  { key: "fullName", header: "Full name" },
  { key: "email", header: "Email" },
  { key: "department", header: "Department" },
  { key: "laptopCount", header: "Laptop count" },
  { key: "seatCount", header: "Seat count" },
];

export function PeopleList() {
  const { search } = useRoute();
  const department = search.get("department") ?? "";
  const query = useQuery({
    queryKey: ["people", "list", department],
    queryFn: () => api<Person[]>("GET", `/people${department ? `?department=${encodeURIComponent(department)}` : ""}`),
  });
  return (
    <ListView
      path="people"
      title="People"
      description="Everyone at the company, with their laptops and software seats."
      query={query}
      columns={personColumns}
      filtered={Boolean(department)}
      filters={
        <FilterForm
          path="people"
          store={filterStores.people}
          fields={[{ param: "department", testid: "people-filter-department", label: "Department" }]}
        />
      }
    />
  );
}

const personFields = [
  { name: "fullName", label: "Full name" },
  { name: "email", label: "Email", kind: "email" as const },
  {
    name: "department",
    label: "Department",
    kind: "select" as const,
    options: departments.map((d) => ({ value: d, label: d })),
  },
];
const personInput = (v: Record<string, string>) => ({ fullName: v.fullName, email: v.email, department: v.department });

export function PersonForm({ id }: { id?: string }) {
  const row = useQuery({ queryKey: ["people", "one", id], queryFn: () => api<Person>("GET", `/people/${id}`), enabled: !!id });
  return (
    <FormView
      path="people"
      title={id ? "Edit person" : "New person"}
      id={id}
      fields={personFields}
      schema={personCreate}
      toInput={personInput}
      initial={id ? (row.data ? asStrings(row.data, ["fullName", "email", "department"]) : undefined) : {}}
      loadError={row.isError ? message(row.error) : undefined}
      store={formStores.people}
    />
  );
}

export function PersonDetail({ id }: { id: string }) {
  const query = useOne<Person>("people", id);
  const laptops = useQuery({ queryKey: ["people", "laptops", id], queryFn: () => api<Laptop[]>("GET", `/people/${id}/laptops`) });
  const seats = useQuery({
    queryKey: ["licence-seats", "list", "", id],
    queryFn: () => api<LicenceSeat[]>("GET", `/licence-seats?personId=${encodeURIComponent(id)}`),
  });
  return (
    <DetailView
      path="people"
      query={query}
      title={personName}
      items={(p) => [
        { label: "Full name", value: p.fullName },
        { label: "Email", value: p.email },
        { label: "Department", value: p.department },
        { label: "Laptop count", value: String(p.laptopCount) },
        { label: "Seat count", value: String(p.seatCount) },
      ]}
    >
      {() => (
        <>
          <ChildTable path="laptops" title="Laptops" query={laptops} columns={laptopColumns.filter((c) => c.key !== "assignedToId")} />
          <ChildTable path="licence-seats" title="Software seats" query={seats} columns={seatColumns.filter((c) => c.key !== "personId")} />
        </>
      )}
    </DetailView>
  );
}

/* ---------------- Laptops ---------------- */

const laptopColumns: Column<Laptop>[] = [
  { key: "serial", header: "Serial" },
  { key: "model", header: "Model" },
  { key: "purchasedOn", header: "Purchased on" },
  { key: "warrantyEnds", header: "Warranty ends" },
  { key: "assignedToId", header: "Person", cell: (l) => <PersonLink id={l.assignedToId} /> },
  { key: "status", header: "Status", cell: (l) => <StatusBadge status={l.status} /> },
];

const laptopFilterParams = ["q", "status", "assignedToId", "warrantyEnds.gte", "warrantyEnds.lt"];

export function LaptopsList() {
  const { search } = useRoute();
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const params = new URLSearchParams();
  for (const p of laptopFilterParams) {
    const v = search.get(p);
    if (v) params.set(p, v);
  }
  const filtered = params.toString() !== "";
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String((page - 1) * PAGE_SIZE));
  const qs = params.toString();
  const query = useQuery({ queryKey: ["laptops", "list", qs], queryFn: () => api<LaptopPage>("GET", `/laptops?${qs}`) });
  const rows = {
    ...query,
    data: query.data?.items,
  } as unknown as UseQueryResult<Laptop[]>;
  const pageCount = Math.max(1, Math.ceil((query.data?.total ?? 0) / PAGE_SIZE));
  const goTo = (n: number) => {
    const next = new URLSearchParams(search);
    next.set("page", String(n));
    navigate(`/ui/laptops?${next.toString()}`);
  };
  return (
    <ListView
      path="laptops"
      title="Laptops"
      description={query.data ? `${query.data.total} laptop${query.data.total === 1 ? "" : "s"}` : undefined}
      query={rows}
      columns={laptopColumns}
      filtered={filtered}
      filters={
        <FilterForm
          path="laptops"
          store={filterStores.laptops}
          fields={[
            { param: "q", testid: "laptops-search", label: "Search", search: true },
            { param: "status", testid: "laptops-filter-status", label: "Status" },
            { param: "assignedToId", testid: "laptops-filter-assignedToId", label: "Person" },
            { param: "warrantyEnds.gte", testid: "laptops-filter-warrantyEnds-min", label: "Warranty ends from" },
            { param: "warrantyEnds.lt", testid: "laptops-filter-warrantyEnds-max", label: "Warranty ends to" },
          ]}
        />
      }
      footer={
        <div data-testid="laptops-pagination">
          <Pagination page={page} pageCount={pageCount} onPageChange={goTo} label="Laptop pages" />
        </div>
      }
    />
  );
}

const laptopKeys = ["serial", "model", "purchasedOn", "warrantyEnds", "assignedToId"];
const laptopInput = (v: Record<string, string>) => ({
  serial: v.serial,
  model: v.model,
  purchasedOn: v.purchasedOn,
  warrantyEnds: v.warrantyEnds,
  assignedToId: orNull(v.assignedToId),
});

export function LaptopForm({ id }: { id?: string }) {
  const people = usePeople();
  const row = useQuery({ queryKey: ["laptops", "one", id], queryFn: () => api<Laptop>("GET", `/laptops/${id}`), enabled: !!id });
  return (
    <FormView
      path="laptops"
      title={id ? "Edit laptop" : "New laptop"}
      id={id}
      fields={[
        { name: "serial", label: "Serial" },
        { name: "model", label: "Model" },
        { name: "purchasedOn", label: "Purchased on", placeholder: "YYYY-MM-DD" },
        { name: "warrantyEnds", label: "Warranty ends", placeholder: "YYYY-MM-DD" },
        {
          name: "assignedToId",
          label: "Person",
          kind: "select",
          options: (people.data ?? []).map((p) => ({ value: p.id, label: p.fullName })),
        },
      ]}
      schema={laptopCreate}
      toInput={laptopInput}
      initial={id ? (row.data ? asStrings(row.data, laptopKeys) : undefined) : {}}
      loadError={row.isError ? message(row.error) : undefined}
      store={formStores.laptops}
    />
  );
}

const moveLabel = (m: LaptopMove) => m.charAt(0).toUpperCase() + m.slice(1);

export function LaptopDetail({ id }: { id: string }) {
  const query = useOne<Laptop>("laptops", id);
  const [alert, setAlert] = useState<string | null>(null);
  const move = useMutation({
    mutationFn: (m: LaptopMove) => api<Laptop>("POST", `/laptops/${id}/${m}`),
    onMutate: () => setAlert(null),
    onSuccess: (row) => {
      queryClient.setQueryData(["laptops", "one", id], row);
      void queryClient.invalidateQueries({ predicate: (q) => !(q.queryKey[0] === "laptops" && q.queryKey[1] === "one") });
    },
    onError: (e) => setAlert(message(e)),
  });
  return (
    <DetailView
      path="laptops"
      query={query}
      title={(l) => `${l.serial} · ${l.model}`}
      alert={alert}
      items={(l) => [
        { label: "Serial", value: l.serial },
        { label: "Model", value: l.model },
        { label: "Purchased on", value: l.purchasedOn },
        { label: "Warranty ends", value: l.warrantyEnds },
        { label: "Person", value: <PersonLink id={l.assignedToId} /> },
        { label: "Status", value: l.status },
      ]}
      actions={() =>
        laptopMoves.map((m) => (
          <Button
            key={m}
            variant="secondary"
            data-testid={`laptops-action-${m}`}
            disabled={move.isPending}
            onClick={() => move.mutate(m)}
          >
            {moveLabel(m)}
          </Button>
        ))
      }
    />
  );
}

/* ---------------- Licences ---------------- */

const licenceColumns: Column<Licence>[] = [
  { key: "product", header: "Product" },
  {
    key: "vendorUrl",
    header: "Vendor url",
    cell: (l) => (l.vendorUrl ? <a href={l.vendorUrl} target="_blank" rel="noreferrer">{l.vendorUrl}</a> : ""),
  },
  { key: "seats", header: "Seats" },
  { key: "expiresOn", header: "Expires on" },
  { key: "seatsUsed", header: "Seats used" },
];

export function LicencesList() {
  const query = useLicences();
  return (
    <ListView
      path="licences"
      title="Licences"
      description="Software we pay for, and how many seats are in use."
      query={query}
      columns={licenceColumns}
    />
  );
}

const licenceKeys = ["product", "vendorUrl", "seats", "expiresOn"];
const licenceInput = (v: Record<string, string>) => ({
  product: v.product,
  vendorUrl: orNull(v.vendorUrl),
  seats: toNumber(v.seats),
  expiresOn: orNull(v.expiresOn),
});

export function LicenceForm({ id }: { id?: string }) {
  const row = useQuery({ queryKey: ["licences", "one", id], queryFn: () => api<Licence>("GET", `/licences/${id}`), enabled: !!id });
  return (
    <FormView
      path="licences"
      title={id ? "Edit licence" : "New licence"}
      id={id}
      fields={[
        { name: "product", label: "Product" },
        { name: "vendorUrl", label: "Vendor url", placeholder: "https://" },
        { name: "seats", label: "Seats" },
        { name: "expiresOn", label: "Expires on", placeholder: "YYYY-MM-DD" },
      ]}
      schema={licenceCreate}
      toInput={licenceInput}
      initial={id ? (row.data ? asStrings(row.data, licenceKeys) : undefined) : {}}
      loadError={row.isError ? message(row.error) : undefined}
      store={formStores.licences}
    />
  );
}

export function LicenceDetail({ id }: { id: string }) {
  const query = useOne<Licence>("licences", id);
  const seats = useQuery({
    queryKey: ["licences", "seats", id],
    queryFn: () => api<LicenceSeat[]>("GET", `/licences/${id}/licence-seats`),
  });
  return (
    <DetailView
      path="licences"
      query={query}
      title={licenceName}
      items={(l) => [
        { label: "Product", value: l.product },
        { label: "Vendor url", value: l.vendorUrl ?? "" },
        { label: "Seats", value: String(l.seats) },
        { label: "Expires on", value: l.expiresOn ?? "" },
        { label: "Seats used", value: String(l.seatsUsed) },
      ]}
    >
      {() => (
        <ChildTable path="licence-seats" title="Seats" query={seats} columns={seatColumns.filter((c) => c.key !== "licenceId")} />
      )}
    </DetailView>
  );
}

/* ---------------- Licence seats ---------------- */

const seatColumns: Column<LicenceSeat>[] = [
  { key: "licenceId", header: "Licence", cell: (s) => <LicenceName id={s.licenceId} /> },
  { key: "personId", header: "Person", cell: (s) => <PersonName id={s.personId} /> },
];

function LicenceName({ id }: { id: string }) {
  return <>{nameOf(useLicences().data, id, licenceName)}</>;
}
function PersonName({ id }: { id: string }) {
  return <>{nameOf(usePeople().data, id, personName)}</>;
}

export function SeatsList() {
  const { search } = useRoute();
  const licenceId = search.get("licenceId") ?? "";
  const personId = search.get("personId") ?? "";
  const params = new URLSearchParams();
  if (licenceId) params.set("licenceId", licenceId);
  if (personId) params.set("personId", personId);
  const qs = params.toString();
  const query = useQuery({
    queryKey: ["licence-seats", "list", licenceId, personId],
    queryFn: () => api<LicenceSeat[]>("GET", `/licence-seats${qs ? `?${qs}` : ""}`),
  });
  return (
    <ListView
      path="licence-seats"
      title="Licence seats"
      description="Who holds a seat on which licence."
      query={query}
      columns={seatColumns}
      filtered={qs !== ""}
      filters={
        <FilterForm
          path="licence-seats"
          store={filterStores["licence-seats"]}
          fields={[
            { param: "licenceId", testid: "licence-seats-filter-licenceId", label: "Licence" },
            { param: "personId", testid: "licence-seats-filter-personId", label: "Person" },
          ]}
        />
      }
    />
  );
}

export function SeatForm() {
  const people = usePeople();
  const licences = useLicences();
  return (
    <FormView
      path="licence-seats"
      title="New licence seat"
      fields={[
        {
          name: "licenceId",
          label: "Licence",
          kind: "select",
          options: (licences.data ?? []).map((l) => ({ value: l.id, label: l.product })),
        },
        {
          name: "personId",
          label: "Person",
          kind: "select",
          options: (people.data ?? []).map((p) => ({ value: p.id, label: p.fullName })),
        },
      ]}
      schema={licenceSeatCreate}
      toInput={(v) => ({ licenceId: v.licenceId ?? "", personId: v.personId ?? "" })}
      initial={{}}
      store={formStores["licence-seats"]}
    />
  );
}

export function SeatDetail({ id }: { id: string }) {
  const query = useOne<LicenceSeat>("licence-seats", id);
  return (
    <DetailView
      path="licence-seats"
      query={query}
      canEdit={false}
      title={() => "Licence seat"}
      items={(s) => [
        { label: "Licence", value: <LicenceLink id={s.licenceId} /> },
        { label: "Person", value: <PersonLink id={s.personId} /> },
      ]}
    />
  );
}

import { useCallback, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Alert,
  Button,
  EmptyState,
  FilterBar,
  PageHeader,
  Pagination,
  SelectField,
  Skeleton,
  Table,
  TextField,
  type TableColumn,
} from "panel-frame-ui";
import { api, errorMessage } from "./api.ts";
import { refPaths, useLookups, type Lookups } from "./data.ts";
import { Link, navigate, useLocation } from "./router.tsx";
import { fieldByName, fieldLabel, showValue, type ResourceDef, type Row } from "./resources.ts";
import { filterStore } from "./stores.ts";
import type { Page } from "../shared/applications.ts";

export const PAGE_SIZE = 20;

/** Marks the table row it sits in with the row's data-testid. */
function RowMark({ testId }: { testId: string }) {
  const ref = useCallback(
    (el: HTMLSpanElement | null) => {
      el?.closest("tr")?.setAttribute("data-testid", testId);
    },
    [testId],
  );
  return <span ref={ref} hidden />;
}

export function Busy({ label = "Loading" }: { label?: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="app-stack">
      <Skeleton style={{ height: 28 }} />
      <Skeleton style={{ height: 28 }} />
      <Skeleton style={{ height: 28 }} />
    </div>
  );
}

/** The table of a resource's rows; the first column links to each row's page. */
export function DataTable({
  def,
  rows,
  lookups,
  omit,
}: {
  def: ResourceDef;
  rows: Row[];
  lookups: Lookups;
  omit?: string;
}) {
  const fields = def.fields.filter((f) => f.name !== omit && f.kind !== "longtext");
  const first: TableColumn<Row> = def.displayField
    ? {
        key: def.displayField,
        header: fieldLabel(fieldByName(def, def.displayField)),
        cell: (row) => (
          <>
            <RowMark testId={`${def.path}-row-${row.id}`} />
            <Link to={`/${def.path}/${row.id}`}>{showValue(row[def.displayField!])}</Link>
          </>
        ),
      }
    : {
        key: "id",
        header: "Id",
        cell: (row) => (
          <>
            <RowMark testId={`${def.path}-row-${row.id}`} />
            <Link to={`/${def.path}/${row.id}`}>{row.id}</Link>
          </>
        ),
      };
  const rest: TableColumn<Row>[] = fields
    .filter((f) => f.name !== def.displayField)
    .map((f) => ({
      key: f.name,
      header: fieldLabel(f),
      align: f.kind === "number" ? "end" : "start",
      cell: (row) => {
        const v = row[f.name];
        if (f.kind === "ref" && f.ref && typeof v === "string") return lookups.name(f.ref, v);
        return showValue(v);
      },
    }));
  return (
    <Table
      data-testid={`${def.path}-table`}
      caption={def.title}
      hideCaption
      columns={[first, ...rest]}
      rows={rows}
      rowKey={(r) => r.id}
    />
  );
}

function Filters({ def }: { def: ResourceDef }) {
  const store = filterStore(def.path);
  const draft = store((s) => s.draft);
  const setDraft = store((s) => s.setDraft);
  const apply = store((s) => s.apply);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    apply();
    navigate(`/${def.path}`);
  };
  return (
    <FilterBar label={`Filter ${def.title.toLowerCase()}`} onSubmit={onSubmit} actions={<Button type="submit">Apply</Button>}>
      {def.filters.map((name) => {
        const f = fieldByName(def, name);
        const id = `${def.path}-filter-${name}`;
        if (f.kind === "boolean") {
          return (
            <SelectField
              key={name}
              id={id}
              data-testid={id}
              label={fieldLabel(f)}
              value={draft[name] ?? ""}
              onChange={(e) => setDraft(name, e.target.value)}
            >
              <option value="">Any</option>
              <option value="true">Yes</option>
              <option value="false">No</option>
            </SelectField>
          );
        }
        return (
          <TextField
            key={name}
            id={id}
            data-testid={id}
            type="text"
            label={fieldLabel(f)}
            value={draft[name] ?? ""}
            onChange={(e) => setDraft(name, e.target.value)}
          />
        );
      })}
    </FilterBar>
  );
}

export function ListPage({ def }: { def: ResourceDef }) {
  const { search } = useLocation();
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const applied = filterStore(def.path)((s) => s.applied);
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(applied)) if (v.trim() !== "") params.set(k, v.trim());
  if (def.paginated) {
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const qs = params.toString();
  const list = useQuery({
    queryKey: [def.path, "list", qs],
    queryFn: async (): Promise<Page<Row>> => {
      const data = await api<Row[] | Page<Row>>("GET", `/${def.path}${qs ? `?${qs}` : ""}`);
      return Array.isArray(data) ? { items: data, total: data.length } : data;
    },
  });
  const lookups = useLookups(refPaths(def));
  const pageCount = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE_SIZE));

  let body;
  if (list.isPending || (list.isSuccess && !lookups.ready)) body = <Busy />;
  else if (list.isError)
    body = (
      <Alert tone="error" data-testid={`${def.path}-alert`}>
        {errorMessage(list.error)}
      </Alert>
    );
  else if (list.data.items.length === 0)
    body = (
      <div data-testid={`${def.path}-empty`}>
        <EmptyState
          title={`No ${def.title.toLowerCase()} yet`}
          description={page > 1 ? "Nothing on this page." : "Nothing matches. Add one with New."}
          action={
            page > 1 ? (
              <Button variant="secondary" onClick={() => navigate(`/${def.path}`)}>
                First page
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  else
    body = (
      <>
        <DataTable def={def} rows={list.data.items} lookups={lookups} />
        {def.paginated ? (
          <div data-testid={`${def.path}-pagination`}>
            <Pagination
              page={page}
              pageCount={pageCount}
              onPageChange={(p) => navigate(p <= 1 ? `/${def.path}` : `/${def.path}?page=${p}`)}
            />
          </div>
        ) : null}
      </>
    );

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow="hiring"
        title={def.title}
        actions={
          <Button data-testid={`${def.path}-new`} onClick={() => navigate(`/${def.path}/new`)}>
            New
          </Button>
        }
      />
      {def.filters.length ? <Filters def={def} /> : null}
      {body}
    </div>
  );
}

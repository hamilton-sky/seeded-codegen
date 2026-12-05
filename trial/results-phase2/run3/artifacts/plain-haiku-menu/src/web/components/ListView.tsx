import { useEffect, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import type { createDraftStore } from "../lib/drafts";
import { DataTable, type Column } from "./DataTable";
import { Alert, Busy, Button, inputClass } from "./ui";

export interface FilterSpec {
  id: string;
  label: string;
  param: string;
  options?: { value: string; label: string }[];
}

type DraftStore = ReturnType<typeof createDraftStore>;

interface ListViewProps<T extends { id: string }> {
  path: string;
  title: string;
  columns: Column<T>[];
  filters: FilterSpec[];
  searchable: boolean;
  drafts: DraftStore;
  rows: T[] | undefined;
  isPending: boolean;
  error: Error | null;
  rowClass?: (row: T) => string | undefined;
}

export function ListView<T extends { id: string }>({
  path,
  title,
  columns,
  filters,
  searchable,
  drafts,
  rows,
  isPending,
  error,
  rowClass,
}: ListViewProps<T>) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const values = drafts((state) => state.values);
  const setValue = drafts((state) => state.setValue);
  const replace = drafts((state) => state.replace);
  const searchSpec: FilterSpec = { id: "q", label: "Search", param: "q" };
  const allSpecs = searchable ? [...filters, searchSpec] : filters;
  const filtered = searchParams.toString() !== "";

  // Start the draft controls from whatever the URL already says (direct loads, back button).
  useEffect(() => {
    const initial: Record<string, string> = {};
    for (const spec of allSpecs) {
      const value = searchParams.get(spec.param);
      if (value) {
        initial[spec.id] = value;
      }
    }
    replace(initial);
  }, []);

  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const spec of allSpecs) {
      const value = (values[spec.id] ?? "").trim();
      if (value !== "") {
        next.set(spec.param, value);
      }
    }
    setSearchParams(next);
  };

  const clear = () => {
    replace({});
    setSearchParams(new URLSearchParams());
  };

  const list = rows ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-2xl font-semibold tracking-tight">{title}</h1>
        <Button data-testid={`${path}-new`} onClick={() => navigate(`/${path}/new`)}>
          New
        </Button>
      </div>

      <form
        role={searchable ? "search" : undefined}
        onSubmit={apply}
        className="grid gap-3 rounded-xl border border-border bg-card p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4"
      >
        {filters.map((spec) => {
          const id = `${path}-filter-${spec.id}`;
          return (
            <div key={spec.id} className="space-y-1.5">
              <label htmlFor={id} className="text-sm font-medium">
                {spec.label}
              </label>
              {spec.options ? (
                <select
                  id={id}
                  data-testid={id}
                  className={inputClass}
                  value={values[spec.id] ?? ""}
                  onChange={(event) => setValue(spec.id, event.target.value)}
                >
                  {spec.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  inputMode="decimal"
                  id={id}
                  data-testid={id}
                  className={inputClass}
                  value={values[spec.id] ?? ""}
                  onChange={(event) => setValue(spec.id, event.target.value)}
                />
              )}
            </div>
          );
        })}
        {searchable && (
          <div className="space-y-1.5">
            <label htmlFor={`${path}-search`} className="text-sm font-medium">
              Search
            </label>
            <input
              type="search"
              id={`${path}-search`}
              data-testid={`${path}-search`}
              className={inputClass}
              value={values.q ?? ""}
              onChange={(event) => setValue("q", event.target.value)}
            />
          </div>
        )}
        <div className="flex items-end gap-2">
          <Button type="submit">Apply</Button>
          <Button type="button" variant="outline" data-testid={`${path}-clear-filters`} onClick={clear}>
            Clear
          </Button>
        </div>
      </form>

      <div aria-busy={isPending ? "true" : undefined}>
        {isPending ? (
          <Busy />
        ) : error ? (
          <Alert testid={`${path}-alert`}>{error.message}</Alert>
        ) : list.length === 0 ? (
          <div
            data-testid={`${path}-empty`}
            className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground"
          >
            {filtered ? (
              <>
                No rows match these filters.{" "}
                <button type="button" className="underline underline-offset-4" onClick={clear}>
                  Clear filters
                </button>
              </>
            ) : (
              "Nothing here yet."
            )}
          </div>
        ) : (
          <DataTable path={path} columns={columns} rows={list} rowClass={rowClass} />
        )}
      </div>
    </div>
  );
}

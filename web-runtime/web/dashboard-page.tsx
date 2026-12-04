// /ui/ as a dashboard (the spec's `ui.home`): a card per resource with its row count, the count per state for a
// resource with a state machine, the totals of its number aggregates, and the latest rows of each resource. Every
// number is worked out in the browser from the rows themselves (the shared cache every table and select reads), so
// nothing here asks the server for more than the lists it already has.
// Copied as is into every --ui app (src/web/runtime/dashboard-page.tsx).
import { useQueries } from "@tanstack/react-query";
import { Badge, PageHeader, StatCard, StatGrid, Table } from "../ui/index.tsx";
import { errorText } from "./api.ts";
import { keys } from "./cache.ts";
import { displayOf, homeUrl, type AggregateConfig, type ResourceConfig, type Row } from "./config.ts";
import { aggregateTotal, countsByState, LATEST_ROWS } from "./dashboard.ts";
import { FieldValue } from "./data-table.tsx";
import { Link } from "./navigation.tsx";
import { useRefOptions } from "./queries.tsx";
import { routeUrl } from "./router.ts";
import { ErrorAlert, Loading } from "./states.tsx";

/** What a total is called: a count or a sum keeps the aggregate's own label ("Total points"); the others say which one they are. */
const TOTAL_PREFIX: Record<AggregateConfig["op"], string> = { count: "", sum: "", min: "Lowest ", max: "Highest ", avg: "Average " };
const shown = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function DashboardPage({ resources }: { resources: ResourceConfig[] }) {
  const listed = resources.filter((r) => r.list);
  const results = useQueries({
    queries: listed.map((r) => ({ queryKey: keys.all(r.path), queryFn: () => r.api.listAll() })),
  });
  const failed = results.find((r) => r.status === "error");
  const loading = results.some((r) => r.status === "pending");
  const rowsOf = (i: number): Row[] => results[i]?.data ?? [];
  const totals = listed.flatMap((r, i) => (r.aggregates ?? []).map((agg) => ({ r, agg, total: aggregateTotal(rowsOf(i), agg) })));

  return (
    <>
      <PageHeader title="Overview" />
      {failed ? <ErrorAlert message={errorText(failed.error)} path="home" /> : null}
      {loading && !failed ? <Loading path="home" /> : null}
      {!loading ? (
        <>
          <h2 className="ui-section-title">At a glance</h2>
          <StatGrid data-testid="home-counts" label="Row counts">
            {listed.map((r, i) => {
              const rows = rowsOf(i);
              const field = r.stateField === undefined ? undefined : r.fields.find((f) => f.name === r.stateField);
              return (
                <StatCard
                  data-testid={`home-count-${r.path}`}
                  href={homeUrl(r)}
                  key={r.path}
                  label={r.title}
                  LinkComponent={Link}
                  value={<span data-testid={`home-count-${r.path}-value`}>{rows.length}</span>}
                >
                  {field?.options
                    ? countsByState(rows, field.name, field.options).map(({ value, count }) => (
                        <Badge data-testid={`home-state-${r.path}-${value}`} key={value} tone={field.tones?.[value] ?? "neutral"}>
                          {`${count} ${value}`}
                        </Badge>
                      ))
                    : null}
                </StatCard>
              );
            })}
          </StatGrid>
          {totals.length ? (
            <>
              <h2 className="ui-section-title">Totals</h2>
              <StatGrid data-testid="home-totals" label="Totals">
                {totals.map(({ r, agg, total }) => (
                  <StatCard data-testid={`home-total-${r.path}-${agg.name}`} key={`${r.path}-${agg.name}`} label={`${TOTAL_PREFIX[agg.op]}${TOTAL_PREFIX[agg.op] ? agg.label.toLowerCase() : agg.label} · ${r.title}`} value={<span data-testid={`home-total-${r.path}-${agg.name}-value`}>{total === null ? "–" : shown(total)}</span>} />
                ))}
              </StatGrid>
            </>
          ) : null}
          {listed.map((r, i) => (r.newestLast ? <Latest key={r.path} resource={r} resources={resources} rows={rowsOf(i)} /> : null))}
        </>
      ) : null}
    </>
  );
}

/** The last rows of one resource: its title (linking to the row) and its state or first short field. */
function Latest({ resource, resources, rows }: { resource: ResourceConfig; resources: ResourceConfig[]; rows: Row[] }) {
  const refs = useRefOptions(resource, resources);
  if (rows.length === 0) return null;
  const latest = rows.slice(-LATEST_ROWS).reverse();
  const extra = resource.fields.find((f) => f.name === resource.stateField) ?? resource.fields.find((f) => !resource.display.includes(f.name) && f.kind !== "textarea" && f.server !== "readOnly");
  const columns = [
    {
      key: "__title",
      header: resource.singular,
      align: "start" as const,
      cell: (row: Row) => {
        const title = displayOf(resource, row);
        return resource.get ? (
          <Link to={routeUrl({ page: "detail", path: resource.path, id: row.id })}>
            <span className="ui-clamp-2" title={title}>
              {title}
            </span>
          </Link>
        ) : (
          <span className="ui-clamp-2" title={title}>
            {title}
          </span>
        );
      },
    },
    ...(extra ? [{ key: extra.name, header: extra.label, align: "start" as const, cell: (row: Row) => <FieldValue clamp field={extra} refs={refs} resources={resources} row={row} /> }] : []),
  ];
  return (
    <>
      <h2 className="ui-section-title">{`Latest ${resource.title.toLowerCase()}`}</h2>
      <Table caption={`Latest ${resource.title.toLowerCase()}`} columns={columns} data-testid={`home-latest-${resource.path}`} hideCaption rowKey={(row) => row.id} rows={latest} />
    </>
  );
}

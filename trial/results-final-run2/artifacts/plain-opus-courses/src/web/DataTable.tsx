import { useAllRows } from "./api";
import { Link } from "./router";
import { displayOf, formatValue, labelFor, resources, type ResourceDef, type Row } from "./resources";

/** Reference lookups (id -> display value) a resource's cells need. */
export function useRefNames(def: ResourceDef) {
  const refs = def.fields.filter((f) => f.kind === "ref" && f.ref);
  const courses = useAllRows("courses", refs.some((f) => f.ref === "courses"));
  const students = useAllRows("students", refs.some((f) => f.ref === "students"));
  const queries = { courses, students };
  const loading = refs.some((f) => f.ref && f.ref !== "enrolments" && queries[f.ref].isPending);
  function name(field: string, value: unknown): string {
    const ref = def.fields.find((f) => f.name === field)?.ref;
    if (!ref || ref === "enrolments" || typeof value !== "string") return formatValue(value);
    const row = queries[ref].data?.find((r) => r.id === value);
    return row ? displayOf(resources[ref], row) : value;
  }
  return { loading, name };
}

/**
 * The rows of a resource as a panel-frame-ui styled table. The first column links to the detail page.
 * `omit` drops a column, such as the reference to the parent on a parent's page.
 */
export function DataTable({
  def,
  rows,
  name,
  omit,
}: {
  def: ResourceDef;
  rows: Row[];
  name: (field: string, value: unknown) => string;
  omit?: string;
}) {
  const fields = def.fields.filter((f) => f.name !== omit);
  const withId = def.display === null;
  return (
    <div className="pf-table-wrap">
      <table className="pf-table" data-testid={`${def.path}-table`}>
        <caption className="pf-visually-hidden">{def.title}</caption>
        <thead>
          <tr>
            {withId ? <th scope="col">Id</th> : null}
            {fields.map((f) => (
              <th scope="col" key={f.name} data-align={f.kind === "int" ? "end" : "start"}>
                {labelFor(f.name)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-testid={`${def.path}-row-${row.id}`}>
              {withId ? (
                <td>
                  <Link href={`/ui/${def.path}/${row.id}`}>{row.id}</Link>
                </td>
              ) : null}
              {fields.map((f, index) => {
                const text = name(f.name, row[f.name]);
                return (
                  <td key={f.name} data-align={f.kind === "int" ? "end" : "start"}>
                    {!withId && index === 0 ? <Link href={`/ui/${def.path}/${row.id}`}>{text}</Link> : text}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

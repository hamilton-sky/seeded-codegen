import { EmptyState, PageHeader } from "panel-frame-ui";
import { BASE, linkClick } from "../router.ts";

export function NotFound() {
  return (
    <div className="page-stack">
      <PageHeader title="Page not found" />
      <EmptyState
        title="There is nothing at this address."
        action={
          <a href={`${BASE}/books`} onClick={linkClick("/books")}>
            Go to the books
          </a>
        }
      />
    </div>
  );
}

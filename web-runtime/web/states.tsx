// The states every page shares: loading (Skeletons in an aria-busy block) and a refused or failed request (Alert).
// Copied as is into every --ui app (src/web/runtime/states.tsx).
import { Alert, Skeleton } from "../ui/index.tsx";

/** `<p>-loading`: shown while a page's request is pending, in place of what it will show. */
export function Loading({ path }: { path: string }) {
  return (
    <div aria-busy="true" data-testid={`${path}-loading`}>
      <Skeleton style={{ height: "2.5rem", marginBlockEnd: "0.5rem" }} />
      <Skeleton style={{ height: "2.5rem", marginBlockEnd: "0.5rem" }} />
      <Skeleton style={{ height: "2.5rem" }} />
    </div>
  );
}

/** `<p>-alert`: the server's message (or why the request failed). */
export function ErrorAlert({ path, message }: { path: string; message: string }) {
  return (
    <Alert data-testid={`${path}-alert`} tone="error">
      {message}
    </Alert>
  );
}

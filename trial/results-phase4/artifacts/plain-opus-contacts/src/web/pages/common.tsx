import { Skeleton } from "panel-frame-ui";

export function Loading() {
  return (
    <div className="app-loading" aria-busy="true" aria-label="Loading">
      <Skeleton />
      <Skeleton />
      <Skeleton />
    </div>
  );
}

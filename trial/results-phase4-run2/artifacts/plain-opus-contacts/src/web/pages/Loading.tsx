import { Skeleton } from "panel-frame-ui";

export function Loading({ label }: { label: string }) {
  return (
    <div className="app-loading" aria-busy="true" aria-label={label} role="status">
      <Skeleton />
      <Skeleton />
      <Skeleton />
    </div>
  );
}

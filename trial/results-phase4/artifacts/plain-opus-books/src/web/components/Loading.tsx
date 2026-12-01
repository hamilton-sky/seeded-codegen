import { Skeleton } from "panel-frame-ui";

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="page-stack">
      <Skeleton style={{ height: "2rem" }} />
      <Skeleton style={{ height: "2rem" }} />
      <Skeleton style={{ height: "2rem" }} />
    </div>
  );
}

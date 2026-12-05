import { Fragment } from "react";
import type { Sentiment, Status } from "./lib";
import { Badge } from "./ui";

export function SentimentBadge({ sentiment, score }: { sentiment: Sentiment; score?: number }) {
  const tone = sentiment === "detractor" ? "danger" : sentiment === "passive" ? "warning" : "success";
  return (
    <Badge tone={tone}>
      {score !== undefined ? <span className="tabular-nums">{score} · </span> : null}
      {sentiment}
    </Badge>
  );
}

export function StatusBadge({ status }: { status: Status }) {
  const tone = status === "new" ? "info" : status === "triaged" ? "warning" : "neutral";
  return <Badge tone={tone}>{status}</Badge>;
}

/** Chips separated by spaces, so the text reads "late driver bruised fruit". */
export function Chips({ values }: { values: string[] }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {values.map((value, index) => (
        <Fragment key={`${value}-${index}`}>
          {index > 0 ? " " : null}
          <Badge tone="info">{value}</Badge>
        </Fragment>
      ))}
    </span>
  );
}

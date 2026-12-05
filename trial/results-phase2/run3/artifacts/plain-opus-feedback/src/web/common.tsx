import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { api, Link, type Feedback, type Topic } from "./lib";
import { Badge, Button, tableCls } from "./ui";

export function useTopics() {
  return useQuery({ queryKey: ["topics"], queryFn: () => api<Topic[]>("/topics") });
}

export function useTopicNames(): Map<string, string> {
  const { data } = useTopics();
  return React.useMemo(() => new Map((data ?? []).map((t) => [t.id, t.name])), [data]);
}

export function SentimentBadge({ value }: { value: Feedback["sentiment"] }) {
  const tone = value === "promoter" ? "success" : value === "passive" ? "warning" : "danger";
  return <Badge tone={tone}>{value}</Badge>;
}

export function StatusBadge({ value }: { value: Feedback["status"] }) {
  const tone = value === "new" ? "info" : value === "triaged" ? "warning" : "neutral";
  return <Badge tone={tone}>{value}</Badge>;
}

export function Chips({ values }: { values: string[] }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {values.map((v, i) => (
        <React.Fragment key={v}>
          {i > 0 && " "}
          <Badge tone="info">{v}</Badge>
        </React.Fragment>
      ))}
    </span>
  );
}

export function FeedbackTable({ rows, hideTopics = false }: { rows: Feedback[]; hideTopics?: boolean }) {
  const names = useTopicNames();
  const heads = ["Score", "Comment", "Channel", "Areas", ...(hideTopics ? [] : ["Topics"]), "Customer email", "Received at", "Sentiment", "Status"];
  return (
    <div className={tableCls.wrap} data-testid="feedback-table">
      <table className={tableCls.table}>
        <thead>
          <tr>
            {heads.map((h) => (
              <th key={h} className={tableCls.th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((f, i) => (
            <motion.tr
              key={f.id}
              data-testid={`feedback-row-${f.id}`}
              className={tableCls.tr}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: Math.min(i * 0.015, 0.2) }}
            >
              <td className={tableCls.td}>
                <Link to={`/ui/feedback/${f.id}`} className="font-semibold text-primary hover:underline">
                  {f.score}
                </Link>
              </td>
              <td className={tableCls.td}>
                <span className="line-clamp-2 max-w-md">{f.comment}</span>
              </td>
              <td className={tableCls.td}>{f.channel}</td>
              <td className={tableCls.td}>
                <Chips values={f.areas} />
              </td>
              {!hideTopics && (
                <td className={tableCls.td}>
                  <Chips values={f.topicIds.map((t) => names.get(t) ?? t)} />
                </td>
              )}
              <td className={tableCls.td}>{f.customerEmail ?? ""}</td>
              <td className={`${tableCls.td} whitespace-nowrap tabular-nums`}>{f.receivedAt}</td>
              <td className={tableCls.td}>
                <SentimentBadge value={f.sentiment} />
              </td>
              <td className={tableCls.td}>
                <StatusBadge value={f.status} />
              </td>
            </motion.tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function DeleteDialog({ path, what, onConfirm, pending }: { path: string; what: string; onConfirm: () => void; pending: boolean }) {
  const ref = React.useRef<HTMLDialogElement>(null);
  return (
    <>
      <Button variant="destructive" data-testid={`${path}-delete`} onClick={() => ref.current?.showModal()}>
        Delete
      </Button>
      <dialog ref={ref} className="m-auto w-[min(92vw,26rem)] rounded-lg border bg-card p-6 text-card-foreground shadow-card">
        <h2 className="text-lg font-semibold">Delete {what}?</h2>
        <p className="mt-2 text-sm text-muted-foreground">This cannot be undone.</p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="outline" onClick={() => ref.current?.close()}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            data-testid={`${path}-confirm-delete`}
            disabled={pending}
            onClick={() => {
              ref.current?.close();
              onConfirm();
            }}
          >
            Delete
          </Button>
        </div>
      </dialog>
    </>
  );
}

export function DetailList({ path, items }: { path: string; items: [string, React.ReactNode][] }) {
  return (
    <dl data-testid={`${path}-detail`} className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-[10rem_1fr]">
      {items.map(([k, v]) => (
        <React.Fragment key={k}>
          <dt className="text-sm font-medium text-muted-foreground">{k}</dt>
          <dd className="text-sm break-words">{v}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

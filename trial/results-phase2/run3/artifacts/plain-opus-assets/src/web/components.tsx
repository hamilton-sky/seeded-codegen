import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Alert,
  Button,
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  Skeleton,
  Table,
  type TableColumn,
} from "panel-frame-ui";
import { api, errorMessage, get, queryClient } from "./api.ts";
import { Link, navigate } from "./router.tsx";
import type { Person } from "../../src/shared/people.ts";
import type { Licence } from "../../src/shared/licences.ts";

/** Something still loading. */
export function Busy({ lines = 4 }: { lines?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="skeleton-stack">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className="skeleton-line" />
      ))}
    </div>
  );
}

export function ErrorAlert({ path, message }: { path: string; message: string }) {
  return (
    <Alert tone="error" data-testid={`${path}-alert`}>
      {message}
    </Alert>
  );
}

/** panel-frame-ui's Table, with the row test ids the page objects look for. */
export function DataTable<Row extends { id: string }>({
  path,
  caption,
  columns,
  rows,
  empty,
}: {
  path: string;
  caption: string;
  columns: TableColumn<Row>[];
  rows: Row[];
  empty?: ReactNode;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [first, ...rest] = columns;
  const marked: TableColumn<Row>[] = first
    ? [
        {
          ...first,
          cell: (row: Row) => (
            <span data-row-id={row.id}>{first.cell ? first.cell(row) : String((row as Record<string, unknown>)[first.key] ?? "")}</span>
          ),
        },
        ...rest,
      ]
    : [];
  useLayoutEffect(() => {
    wrap.current?.querySelectorAll("tbody tr").forEach((tr) => {
      const id = tr.querySelector("[data-row-id]")?.getAttribute("data-row-id");
      if (id) tr.setAttribute("data-testid", `${path}-row-${id}`);
    });
  });
  return (
    <div ref={wrap}>
      <Table data-testid={`${path}-table`} caption={caption} hideCaption columns={marked} rows={rows} rowKey={(r) => r.id} empty={empty} />
    </div>
  );
}

export function EmptyBox({ path, title, description, action }: { path: string; title: string; description?: string; action?: ReactNode }) {
  return (
    <div data-testid={`${path}-empty`}>
      <EmptyState title={title} description={description} action={action} />
    </div>
  );
}

export function Detail({ path, items }: { path: string; items: { label: string; value: ReactNode }[] }) {
  return <DescriptionList data-testid={`${path}-detail`} items={items} />;
}

/** Delete with a confirm dialog. On success go to `after`; on refusal show the message in the page alert. */
export function DeleteControl({
  path,
  url,
  after,
  what,
  onError,
}: {
  path: string;
  url: string;
  after: string;
  what: string;
  onError: (message: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", url),
    onMutate: () => onError(null),
    onSuccess: () => {
      setOpen(false);
      navigate(after);
      queryClient.removeQueries({ queryKey: url.split("/").filter(Boolean) });
      void queryClient.invalidateQueries();
    },
    onError: (e) => {
      setOpen(false);
      onError(errorMessage(e));
    },
  });
  return (
    <>
      <Button variant="danger" data-testid={`${path}-delete`} onClick={() => setOpen(true)}>
        Delete
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete ${what}?`}
        description="This can't be undone."
        confirmLabel="Delete"
        confirmVariant="danger"
        confirmDisabled={del.isPending}
        onConfirm={() => del.mutate()}
        confirmButtonProps={{ "data-testid": `${path}-confirm-delete` }}
      />
    </>
  );
}

/** People and licences by id, for showing references by their display value. */
export function usePeople() {
  return useQuery({ queryKey: ["people", "list", ""], queryFn: () => get<Person[]>("/people") });
}

export function useLicences() {
  return useQuery({ queryKey: ["licences", "list"], queryFn: () => get<Licence[]>("/licences") });
}

export function byId<T extends { id: string }>(rows: T[] | undefined): Map<string, T> {
  return new Map((rows ?? []).map((r) => [r.id, r]));
}

export function RefLink({ to, label }: { to: string; label: string }) {
  return <Link to={to}>{label}</Link>;
}

export function NewButton({ path }: { path: string }) {
  return (
    <Button data-testid={`${path}-new`} onClick={() => navigate(`/${path}/new`)}>
      New
    </Button>
  );
}

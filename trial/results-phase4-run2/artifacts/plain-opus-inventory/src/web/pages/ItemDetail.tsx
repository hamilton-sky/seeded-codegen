import { useEffect, useLayoutEffect, useState, type FormEvent } from "react";
import { Alert, Badge, Button, Card, ConfirmDialog, DescriptionList, PageHeader, Skeleton, TextField } from "panel-frame-ui";
import type { Item } from "../../shared/items.ts";
import { api, errorMessage } from "../api.ts";
import { useRouter } from "../router.tsx";

/** A typed amount as sent to the server: whole numbers as numbers, anything else as typed. */
function toAmount(text: string): unknown {
  const t = text.trim();
  if (/^[+-]?\d+$/.test(t)) return Number(t);
  return t;
}

export function ItemDetail({ id }: { id: string }) {
  const { navigate } = useRouter();
  const [item, setItem] = useState<Item | null>(null);
  const [loading, setLoading] = useState(true);
  const [alert, setAlert] = useState<string | null>(null);
  const [delta, setDelta] = useState("");
  const [busy, setBusy] = useState<null | "adjust" | "archive" | "delete">(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    let live = true;
    api<Item>("GET", `/items/${encodeURIComponent(id)}`)
      .then((row) => {
        if (!live) return;
        setItem(row);
        setLoading(false);
      })
      .catch((err) => {
        if (!live) return;
        setAlert(errorMessage(err));
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [id]);

  // ConfirmDialog's confirm button takes no props: name it after render.
  useLayoutEffect(() => {
    const button = document.querySelector(".items-confirm-dialog .pf-dialog-actions button:last-of-type");
    button?.setAttribute("data-testid", "items-confirm-delete");
  });

  async function adjust(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("adjust");
    setAlert(null);
    try {
      const row = await api<Item>("POST", `/items/${encodeURIComponent(id)}/adjust`, { delta: toAmount(delta) });
      setItem(row);
      setDelta("");
    } catch (err) {
      setAlert(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function archive() {
    setBusy("archive");
    setAlert(null);
    try {
      setItem(await api<Item>("POST", `/items/${encodeURIComponent(id)}/archive`));
    } catch (err) {
      setAlert(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy("delete");
    setAlert(null);
    try {
      await api<void>("DELETE", `/items/${encodeURIComponent(id)}`);
      setConfirmOpen(false);
      navigate("/items");
    } catch (err) {
      setConfirmOpen(false);
      setAlert(errorMessage(err));
      setBusy(null);
    }
  }

  if (loading) {
    return (
      <div className="app-stack">
        <PageHeader title="Item" />
        <div aria-busy="true" aria-label="Loading item">
          <Skeleton className="app-skeleton-line" />
          <Skeleton className="app-skeleton-line" />
          <Skeleton className="app-skeleton-line" />
        </div>
      </div>
    );
  }

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow="Item"
        title={item ? item.name : "Item"}
        actions={
          item ? (
            <>
              <Button variant="secondary" data-testid="items-edit" onClick={() => navigate(`/items/${item.id}/edit`)}>
                Edit
              </Button>
              <Button variant="danger" data-testid="items-delete" onClick={() => setConfirmOpen(true)}>
                Delete
              </Button>
            </>
          ) : null
        }
      />
      {alert ? (
        <Alert tone="error" data-testid="items-alert">
          {alert}
        </Alert>
      ) : null}
      {item ? (
        <>
          <Card>
            {item.archived ? <Badge tone="warning">Archived</Badge> : null}
            <DescriptionList
              data-testid="items-detail"
              items={[
                { label: "Id", value: item.id },
                { label: "Sku", value: item.sku },
                { label: "Name", value: item.name },
                { label: "Quantity", value: String(item.quantity) },
                { label: "Archived", value: item.archived ? "Yes" : "No" },
              ]}
            />
          </Card>
          <Card>
            <form className="app-row" onSubmit={adjust} noValidate>
              <TextField
                id="items-counter-adjust-input"
                data-testid="items-counter-adjust-input"
                label="Adjust delta"
                type="text"
                inputMode="numeric"
                name="delta"
                value={delta}
                onChange={(event) => setDelta(event.target.value)}
              />
              <Button type="submit" data-testid="items-counter-adjust-button" disabled={busy === "adjust"}>
                Adjust
              </Button>
              <Button
                variant="secondary"
                data-testid="items-action-archive"
                disabled={busy === "archive"}
                onClick={archive}
              >
                Archive
              </Button>
            </form>
          </Card>
          <ConfirmDialog
            className="items-confirm-dialog"
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title="Delete this item?"
            description={`${item.sku} — ${item.name} will be removed. This cannot be undone.`}
            confirmLabel="Delete"
            confirmDisabled={busy === "delete"}
            onConfirm={remove}
          />
        </>
      ) : null}
    </div>
  );
}

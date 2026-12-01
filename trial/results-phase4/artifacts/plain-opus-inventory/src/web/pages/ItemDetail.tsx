import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DescriptionList,
  PageHeader,
  Skeleton,
  TextField,
} from "panel-frame-ui";
import { parseNumberInput, type Item } from "../../shared/items.ts";
import { api, errorMessage } from "../api.ts";
import { fieldLabel, showValue } from "../format.ts";
import { navigate } from "../router.tsx";

type LoadState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; item: Item };

export function ItemDetail({ id }: { id: string }) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [alert, setAlert] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState<null | "adjust" | "archive" | "delete">(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const url = `/items/${encodeURIComponent(id)}`;

  useEffect(() => {
    let active = true;
    setState({ status: "loading" });
    setAlert(null);
    api<Item>("GET", url)
      .then((item) => active && setState({ status: "ready", item }))
      .catch((error: unknown) => active && setState({ status: "error", message: errorMessage(error) }));
    return () => {
      active = false;
    };
  }, [url]);

  // ConfirmDialog's confirm button takes no props: mark it after render.
  useLayoutEffect(() => {
    const buttons = dialogRef.current?.querySelectorAll(".pf-dialog-actions button");
    const confirm = buttons?.[buttons.length - 1];
    confirm?.setAttribute("data-testid", "items-confirm-delete");
  });

  async function adjust(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("adjust");
    try {
      const item = await api<Item>("POST", `${url}/adjust`, { amount: parseNumberInput(amount) });
      setState({ status: "ready", item });
      setAlert(null);
      setAmount("");
    } catch (error) {
      setAlert(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function archive() {
    setBusy("archive");
    try {
      const item = await api<Item>("POST", `${url}/archive`);
      setState({ status: "ready", item });
      setAlert(null);
    } catch (error) {
      setAlert(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy("delete");
    try {
      await api<void>("DELETE", url);
      setConfirmOpen(false);
      navigate("/items");
    } catch (error) {
      setConfirmOpen(false);
      setAlert(errorMessage(error));
      setBusy(null);
    }
  }

  if (state.status === "loading") {
    return (
      <>
        <PageHeader title="Item" />
        <div aria-busy="true" className="app-loading">
          <Skeleton className="app-skeleton-row" />
          <Skeleton className="app-skeleton-row" />
          <Skeleton className="app-skeleton-row" />
        </div>
      </>
    );
  }

  if (state.status === "error") {
    return (
      <>
        <PageHeader title="Item" />
        <Alert tone="error" data-testid="items-alert">
          {state.message}
        </Alert>
        <div className="app-actions">
          <Button variant="secondary" onClick={() => navigate("/items")}>
            Back to items
          </Button>
        </div>
      </>
    );
  }

  const { item } = state;

  return (
    <>
      <PageHeader
        eyebrow={`SKU ${item.sku}`}
        title={
          <span className="app-title">
            {item.sku}
            {item.archived ? <Badge tone="warning">Archived</Badge> : null}
          </span>
        }
        description={item.name}
        actions={
          <>
            <Button variant="secondary" data-testid="items-edit" onClick={() => navigate(`/items/${item.id}/edit`)}>
              Edit
            </Button>
            <Button
              variant="danger"
              data-testid="items-delete"
              disabled={busy === "delete"}
              onClick={() => setConfirmOpen(true)}
            >
              Delete
            </Button>
          </>
        }
      />

      {alert ? (
        <Alert tone="error" data-testid="items-alert">
          {alert}
        </Alert>
      ) : null}

      <Card className="app-card">
        <DescriptionList
          data-testid="items-detail"
          items={[
            { label: "Id", value: item.id },
            { label: fieldLabel("sku"), value: item.sku },
            { label: fieldLabel("name"), value: item.name },
            { label: fieldLabel("quantity"), value: showValue(item.quantity) },
            { label: fieldLabel("archived"), value: showValue(item.archived) },
          ]}
        />
      </Card>

      <Card className="app-card">
        <h2 className="app-section-title">Stock</h2>
        <form className="app-counter" onSubmit={adjust} noValidate>
          <TextField
            id="items-counter-adjust-input"
            data-testid="items-counter-adjust-input"
            label="Adjust amount"
            type="text"
            inputMode="numeric"
            name="amount"
            value={amount}
            hint="A whole number: positive adds stock, negative removes it."
            onChange={(event) => setAmount(event.target.value)}
          />
          <Button type="submit" data-testid="items-counter-adjust-button" disabled={busy === "adjust"}>
            Adjust
          </Button>
        </form>
        <div className="app-actions">
          <Button
            variant="secondary"
            data-testid="items-action-archive"
            disabled={busy === "archive"}
            onClick={archive}
          >
            Archive
          </Button>
        </div>
      </Card>

      <div ref={dialogRef}>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Delete this item?"
          description={`${item.sku} (${item.name}) will be removed. This cannot be undone.`}
          confirmLabel="Delete"
          confirmDisabled={busy === "delete"}
          onConfirm={remove}
        />
      </div>
    </>
  );
}

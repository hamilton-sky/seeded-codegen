import { useState } from "react";
import { Alert, Button } from "@mui/material";
import { ConfirmDialog, DefinitionList, Loading, PageHeader, Problem, errorText, shown } from "../components";
import { useDeleteReading, useReading, useVans } from "../data";
import { navigate } from "../router";

export function ReadingDetailPage({ id }: { id: string }) {
  const reading = useReading(id);
  const vans = useVans();
  const remove = useDeleteReading();
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (reading.error) return <Problem testId="readings-alert" error={reading.error} />;
  if (!reading.data) return <Loading />;
  const r = reading.data;
  const plate = vans.data?.find((van) => van.id === r.vanId)?.plate ?? r.vanId;

  return (
    <>
      <PageHeader title="Reading">
        <Button data-testid="readings-edit" variant="outlined" onClick={() => navigate(`/ui/readings/${r.id}/edit`)}>
          Edit
        </Button>
        <Button
          data-testid="readings-delete"
          variant="outlined"
          color="error"
          onClick={() => {
            setActionError(null);
            setConfirming(true);
          }}
        >
          Delete
        </Button>
      </PageHeader>

      {actionError ? (
        <Alert severity="error" data-testid="readings-alert" sx={{ mb: 2 }}>
          {actionError}
        </Alert>
      ) : null}

      <DefinitionList
        testId="readings-detail"
        rows={[
          { label: "Id", value: r.id },
          { label: "Van", value: plate },
          { label: "Read at", value: r.readAt },
          { label: "Odometer km", value: r.odometerKm },
          { label: "Litres", value: shown(r.litres) },
          { label: "Cost", value: shown(r.cost) },
          { label: "Driver", value: r.driver },
        ]}
      />

      <ConfirmDialog
        open={confirming}
        message="Delete this reading? This cannot be undone."
        confirmTestId="readings-confirm-delete"
        busy={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() =>
          remove.mutate(r.id, {
            onSuccess: () => navigate("/ui/readings"),
            onError: (err) => {
              setConfirming(false);
              setActionError(errorText(err));
            },
          })
        }
      />
    </>
  );
}

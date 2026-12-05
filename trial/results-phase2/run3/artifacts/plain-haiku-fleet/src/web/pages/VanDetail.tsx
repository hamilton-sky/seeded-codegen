import { useState } from "react";
import { Alert, Button, Typography } from "@mui/material";
import { ConfirmDialog, DefinitionList, Loading, PageHeader, Problem, ReadingsTable, errorText, shown } from "../components";
import { useDeleteVan, useVan, useVanReadings } from "../data";
import { navigate } from "../router";

export function VanDetailPage({ id }: { id: string }) {
  const van = useVan(id);
  const readings = useVanReadings(id);
  const remove = useDeleteVan();
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (van.error) return <Problem testId="vans-alert" error={van.error} />;
  if (!van.data) return <Loading />;
  const v = van.data;

  return (
    <>
      <PageHeader title={v.plate}>
        <Button data-testid="vans-edit" variant="outlined" onClick={() => navigate(`/ui/vans/${v.id}/edit`)}>
          Edit
        </Button>
        <Button
          data-testid="vans-delete"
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
        <Alert severity="error" data-testid="vans-alert" sx={{ mb: 2 }}>
          {actionError}
        </Alert>
      ) : null}

      <DefinitionList
        testId="vans-detail"
        rows={[
          { label: "Id", value: v.id },
          { label: "Plate", value: v.plate },
          { label: "Make", value: v.make },
          { label: "Fuel", value: v.fuel },
          { label: "Tank litres", value: shown(v.tankLitres) },
          { label: "Odometer km", value: shown(v.odometerKm) },
          { label: "Reading count", value: v.readingCount },
          { label: "Litres total", value: v.litresTotal },
          { label: "Cost total", value: v.costTotal },
        ]}
      />

      <Typography variant="h6" component="h2" sx={{ mt: 3, mb: 1 }}>
        Readings
      </Typography>
      {readings.error ? <Problem testId="readings-alert" error={readings.error} /> : null}
      {readings.data && readings.data.length === 0 ? (
        <Typography data-testid="readings-empty" color="text.secondary">
          This van has no readings yet.
        </Typography>
      ) : null}
      {readings.data && readings.data.length > 0 ? <ReadingsTable rows={readings.data} /> : null}
      {readings.isPending ? <Loading /> : null}

      <ConfirmDialog
        open={confirming}
        message={`Delete the van ${v.plate}? This cannot be undone.`}
        confirmTestId="vans-confirm-delete"
        busy={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() =>
          remove.mutate(v.id, {
            onSuccess: () => navigate("/ui/vans"),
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

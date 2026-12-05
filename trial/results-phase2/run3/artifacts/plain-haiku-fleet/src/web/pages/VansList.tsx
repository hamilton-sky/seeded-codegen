import { useEffect, type FormEvent } from "react";
import { Alert, Box, Button, Skeleton, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import { qs } from "../api";
import { PageHeader, Problem, SelectBox, shown } from "../components";
import { useVans } from "../data";
import { linkProps, navigate, useLocation } from "../router";
import { useVansDraftStore } from "../stores";

const FUEL_OPTIONS = [
  { value: "diesel", label: "diesel" },
  { value: "petrol", label: "petrol" },
  { value: "electric", label: "electric" },
];

const COLUMNS = ["Plate", "Make", "Fuel", "Tank litres", "Odometer km", "Reading count", "Litres total", "Cost total"];

export function VansListPage() {
  const { search } = useLocation();
  const applied = new URLSearchParams(search).get("fuel") ?? "";
  const draft = useVansDraftStore((state) => state.fuel);
  const setDraft = useVansDraftStore((state) => state.setFuel);

  useEffect(() => {
    setDraft(applied);
  }, [applied, setDraft]);

  const vans = useVans(applied === "" ? undefined : applied);
  const rows = vans.data ?? [];

  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    navigate(`/ui/vans${qs({ fuel: draft })}`);
  };

  return (
    <>
      <PageHeader title="Vans">
        <Button data-testid="vans-new" variant="contained" onClick={() => navigate("/ui/vans/new")}>
          New
        </Button>
      </PageHeader>

      <Box
        component="form"
        onSubmit={apply}
        sx={{ display: "flex", gap: 1.5, alignItems: "flex-end", flexWrap: "wrap", mb: 2 }}
      >
        <SelectBox
          id="vans-filter-fuel"
          label="Fuel"
          value={draft}
          onChange={setDraft}
          options={FUEL_OPTIONS}
          emptyLabel="Any"
        />
        <Button type="submit" variant="outlined">
          Apply
        </Button>
        <Button
          data-testid="vans-clear-filters"
          onClick={() => {
            setDraft("");
            navigate("/ui/vans");
          }}
        >
          Clear
        </Button>
      </Box>

      {vans.error ? <Problem testId="vans-alert" error={vans.error} /> : null}

      <Box aria-busy={vans.isFetching ? "true" : undefined}>
        {vans.isPending ? <Skeleton variant="rounded" height={160} /> : null}

        {vans.data && rows.length === 0 ? (
          <Box data-testid="vans-empty" sx={{ py: 2 }}>
            <Typography color="text.secondary">
              {applied ? "No vans have this fuel." : "No vans yet. Add the first one with New."}
            </Typography>
            {applied ? (
              <Button onClick={() => navigate("/ui/vans")}>Show all vans</Button>
            ) : null}
          </Box>
        ) : null}

        {rows.length > 0 ? (
          <Box sx={{ overflowX: "auto" }}>
            <Table size="small" data-testid="vans-table">
              <TableHead>
                <TableRow>
                  {COLUMNS.map((column) => (
                    <TableCell key={column}>{column}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((van) => (
                  <TableRow key={van.id} data-testid={`vans-row-${van.id}`} hover>
                    <TableCell>
                      <a {...linkProps(`/ui/vans/${van.id}`)}>{van.plate}</a>
                    </TableCell>
                    <TableCell>{van.make}</TableCell>
                    <TableCell>{van.fuel}</TableCell>
                    <TableCell>{shown(van.tankLitres)}</TableCell>
                    <TableCell>{shown(van.odometerKm)}</TableCell>
                    <TableCell>{van.readingCount}</TableCell>
                    <TableCell>{van.litresTotal}</TableCell>
                    <TableCell>{van.costTotal}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        ) : null}
      </Box>
    </>
  );
}

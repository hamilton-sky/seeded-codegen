import {
  Box,
  Button,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api } from "./api";
import { PAGE_SIZE, type Resource } from "./config";
import { SessionFilters } from "./SessionFilters";
import { cellNode, ErrorAlert, Loading, Row, useRefLists } from "./lib";

export function ListPage({ res }: { res: Resource }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const lists = useRefLists();
  const page = Math.max(1, Number(params.get("page")) || 1);

  // The applied filters, as the API takes them, plus paging.
  const apiParams = new URLSearchParams();
  for (const key of res.filterKeys ?? []) {
    for (const v of params.getAll(key)) apiParams.append(key, v);
  }
  if (res.paged) {
    apiParams.set("limit", String(PAGE_SIZE));
    apiParams.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const qs = apiParams.toString();

  const query = useQuery({
    queryKey: [res.path, "list", qs],
    queryFn: () => api<any>("GET", `/${res.path}${qs ? `?${qs}` : ""}`),
  });

  const rows: Row[] = query.data ? (res.paged ? query.data.items : query.data) : [];
  const total: number = query.data ? (res.paged ? query.data.total : rows.length) : 0;
  const empty = query.isSuccess && rows.length === 0;
  const hasFilters = (res.filterKeys ?? []).some((k) => params.has(k));

  const goToPage = (n: number) => {
    const next = new URLSearchParams(params);
    next.set("page", String(n));
    setParams(next);
  };

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
        <Typography variant="h4" component="h1">
          {res.title}
        </Typography>
        <Button variant="contained" data-testid={`${res.path}-new`} onClick={() => navigate(`/${res.path}/new`)}>
          New
        </Button>
      </Stack>

      {res.filterKeys && (
        <SessionFilters
          params={params}
          onApply={(p) => setParams(p)}
          onClear={() => setParams(new URLSearchParams())}
        />
      )}

      {query.isPending && <Loading />}
      <ErrorAlert testid={`${res.path}-alert`} error={query.error} />

      {empty && (
        <Box data-testid={`${res.path}-empty`} sx={{ py: 4, textAlign: "center" }}>
          <Typography color="text.secondary">
            {hasFilters ? "No matches for these filters." : `No ${res.title.toLowerCase()} yet.`}
          </Typography>
          {hasFilters && (
            <Button sx={{ mt: 1 }} onClick={() => setParams(new URLSearchParams())}>
              Clear filters
            </Button>
          )}
        </Box>
      )}

      {rows.length > 0 && (
        <TableContainer component={Paper} variant="outlined">
          <Table data-testid={`${res.path}-table`} size="small">
            <TableHead>
              <TableRow>
                {res.fields.map((f) => (
                  <TableCell key={f.name}>{f.label}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id} data-testid={`${res.path}-row-${row.id}`} hover>
                  {res.fields.map((f, i) => (
                    <TableCell key={f.name} sx={{ verticalAlign: "top", maxWidth: 360 }}>
                      {i === 0 ? (
                        <Link to={`/${res.path}/${row.id}`}>{cellNode(f, row, lists) || row.id}</Link>
                      ) : (
                        cellNode(f, row, lists)
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {res.paged && total > 0 && (
        <Stack data-testid={`${res.path}-pagination`} direction="row" alignItems="center" gap={2} sx={{ mt: 2 }}>
          <Button disabled={page <= 1} onClick={() => goToPage(page - 1)}>
            Previous
          </Button>
          <Typography component="span" className="pf-pagination-status">
            Page {page}
          </Typography>
          <Button disabled={page * PAGE_SIZE >= total} onClick={() => goToPage(page + 1)}>
            Next
          </Button>
        </Stack>
      )}
    </Box>
  );
}

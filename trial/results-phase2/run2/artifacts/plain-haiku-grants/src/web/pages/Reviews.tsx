import { Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { Review } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Busy, ErrorAlert, Page } from '../ui.tsx';

export function ReviewList() {
  const list = useQuery({ queryKey: ['reviews'], queryFn: () => api<Review[]>('GET', 'reviews') });
  const rows = list.data ?? [];
  return (
    <Page title="Reviews">
      {list.isError ? (
        <ErrorAlert testid="reviews-alert" error={list.error} />
      ) : list.isPending ? (
        <Busy />
      ) : rows.length === 0 ? (
        <Typography data-testid="reviews-empty">No reviews yet.</Typography>
      ) : (
        <TableContainer component={Paper}>
          <Table data-testid="reviews-table" size="small">
            <TableHead>
              <TableRow>
                <TableCell>Score</TableCell>
                <TableCell>Application</TableCell>
                <TableCell>Reviewer</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id} data-testid={`reviews-row-${r.id}`}>
                  <TableCell>
                    <Link to={`/proposals/${r.proposalId}`}>{r.score}</Link>
                  </TableCell>
                  <TableCell>{r.proposalId}</TableCell>
                  <TableCell>{r.reviewerId}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Page>
  );
}

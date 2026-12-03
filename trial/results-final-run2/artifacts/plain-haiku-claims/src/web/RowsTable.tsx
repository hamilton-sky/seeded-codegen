import { Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from '@mui/material';
import { AppLink } from './router.tsx';
import { CellValue } from './cells.tsx';
import type { Field, Row } from './resources.ts';

/** A table of rows, following the list rules: the first column links to the row. */
export function RowsTable({ path, columns, rows }: { path: string; columns: Field[]; rows: Row[] }) {
  return (
    <TableContainer component={Paper} elevation={0} sx={{ border: 1, borderColor: 'divider' }}>
      <Table size="small" data-testid={`${path}-table`}>
        <TableHead>
          <TableRow>
            {columns.map((f) => (
              <TableCell key={f.name} sx={{ fontWeight: 700 }}>
                {f.label}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id} hover data-testid={`${path}-row-${row.id}`}>
              {columns.map((f, i) => (
                <TableCell key={f.name}>
                  {i === 0 ? (
                    <AppLink to={`/ui/${path}/${row.id}`}>
                      <CellValue field={f} row={row} />
                    </AppLink>
                  ) : (
                    <CellValue field={f} row={row} />
                  )}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

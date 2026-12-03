import { useQuery } from '@tanstack/react-query';
import { api } from './api.ts';
import { displayOf, formatValue, resourceByPath, type Field, type Row } from './resources.ts';

/** The display value of the row another resource refers to; falls back to the id. */
export function RefValue({ path, id }: { path: string; id: unknown }) {
  const key = typeof id === 'string' ? id : '';
  const row = useQuery({
    queryKey: ['detail', path, key],
    queryFn: () => api<Row>(`/${path}/${key}`),
    enabled: key !== '',
  });
  if (!key) return null;
  const target = resourceByPath(path);
  if (row.data && target) return <>{displayOf(target, row.data)}</>;
  return <>{key}</>;
}

export function CellValue({ field, row }: { field: Field; row: Row }) {
  if (field.kind === 'ref' && field.ref) return <RefValue path={field.ref} id={row[field.name]} />;
  return <>{formatValue(row[field.name])}</>;
}

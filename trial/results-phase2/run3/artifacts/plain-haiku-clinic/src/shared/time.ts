import { z } from 'zod';

const ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

// A date-time that names its time zone, e.g. 2031-04-10T09:30:00Z or 2031-04-10T10:30:00+01:00.
export function parseZoned(value: string): Date | null {
  if (!ZONED.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export const zonedDateTime = z
  .string()
  .refine((value) => parseZoned(value) !== null, {
    message: 'must be a date-time with a time zone, like 2031-04-10T09:30:00Z',
  });

// The UTC form the server answers with, ending in Z.
export function isoUtc(value: Date): string {
  return value.toISOString().replace('.000Z', 'Z');
}

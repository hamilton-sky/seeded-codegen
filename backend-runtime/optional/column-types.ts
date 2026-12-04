// The drizzle column types of the field kinds the pg-core builders do not cover: an instant as ISO text, money as an
// integer of minor units (a bigint) read and written as a decimal string. Copied as is into an app that has such a field
// (src/db/column-types.ts). A row from the database is already what the API answers.
import { customType } from "drizzle-orm/pg-core";
import { decimalOfMinor, moneyMinor } from "../shared/kinds.ts";

/** What a timestamptz reads as, whichever way the driver hands it over: ISO text in UTC, `YYYY-MM-DDTHH:mm:ss.sssZ`. */
function isoOf(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)(Z|[+-]\d{2}(?::?\d{2})?)$/.exec(String(value));
  if (!m) return String(value);
  const zone = m[3] === "Z" ? "Z" : m[3]!.length === 3 ? `${m[3]}:00` : m[3]!.length === 5 ? `${m[3]!.slice(0, 3)}:${m[3]!.slice(3)}` : m[3]!;
  return new Date(`${m[1]}T${m[2]}${zone}`).toISOString();
}

/** timestamptz, read and written as ISO text in UTC: the text sorts as the time does. */
export const timestampIso = customType<{ data: string; driverData: string }>({
  dataType: () => "timestamp with time zone",
  toDriver: (value) => value,
  fromDriver: (value) => isoOf(value),
});

/** An amount at `scale` decimals, stored as a bigint of minor units (at most 2^53 - 1) and handled as a decimal string. */
export const moneyMinorUnits = (scale: number) =>
  customType<{ data: string; driverData: string }>({
    dataType: () => "bigint",
    toDriver: (value) => String(moneyMinor(value, scale)),
    fromDriver: (value) => decimalOfMinor(value as string | number | bigint, scale),
  });

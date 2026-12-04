// A PGlite database for tests. Loaded with require so the package's type declarations (which need @types/emscripten and
// a tsconfig `types` entry for it) stay out of the build; the tests only need query, exec and close.
export type TestPg = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
  exec: (sql: string) => Promise<unknown>;
  close: () => Promise<void>;
};

/** An in-process Postgres (PGlite 0.6.1, the version the generated apps use). */
export function openTestPg(): TestPg {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PGlite } = require("@electric-sql/pglite") as { PGlite: new () => TestPg };
  return new PGlite();
}

// Renders the background half of a generated app: src/server/webhooks.ts (the spec's webhooks), src/server/jobs.ts (the
// spec's jobs, plus webhook delivery) and src/server/main.ts with the jobs started. Only for a spec with jobs or webhooks.
import { hasWorkspaces, isAudited, type ApiModel } from "../model/api-model";
import { everyMs, exportName } from "../http/business";
import { TS_BACKEND_HEADER as HEADER } from "../shared/headers";
import { kebab, tableConst } from "./names";
import { whereCode } from "./render-rules";

const q = (s: string): string => JSON.stringify(s);

/** The internal job that sends queued webhook events; a spec job may not take its name. */
export const DELIVERY_JOB = "deliver-webhooks";

/** `complete-past` -> `CompletePast`. */
const pascal = (name: string): string => {
  const c = name.replace(/-([a-z0-9])/g, (_, ch: string) => ch.toUpperCase());
  return `${c[0]!.toUpperCase()}${c.slice(1)}`;
};

export function renderWebhooks(model: ApiModel): string {
  return `${[
    HEADER,
    ``,
    `/** Each webhook: where it posts (the URL is read from the environment variable urlEnv when sending) and what it hears. */`,
    `export const WEBHOOKS: readonly { name: string; urlEnv: string; events: readonly string[] }[] = [`,
    ...model.webhooks.map((w) => `  { name: ${q(w.name)}, urlEnv: ${q(w.urlEnv)}, events: [${w.events.map(q).join(", ")}] },`),
    `];`,
  ].join("\n")}\n`;
}

/** The custom file of custom jobs. */
export const JOBS_CUSTOM = "src/server/jobs.custom.ts";

export function renderJobs(model: ApiModel): string {
  const drizzle = new Set<string>();
  const imports: string[] = [];
  const fns: string[] = [];
  const entries: string[] = [];
  let usesHttpError = false;
  let custom = false;
  const W = hasWorkspaces(model);
  const wsImports = new Set<string>();
  const auditImports = new Set<string>();
  for (const j of model.jobs) {
    const fn = `run${pascal(j.name)}`;
    if (j.transition) {
      const r = model.resources.find((x) => x.name === j.transition!.resource)!;
      const t = r.sm!.transitions.find((x) => x.name === j.transition!.name)!;
      const table = `schema.${tableConst(r.path)}`;
      const transitions = `${r.name[0]!.toLowerCase()}${r.name.slice(1)}Transitions`;
      imports.push(`import { ${transitions} } from "./${kebab(r.name)}-router.ts";`);
      drizzle.add("and").add("asc").add("eq").add("inArray");
      const conds = [`inArray(${table}.${r.sm!.field}, [${t.from.map(q).join(", ")}])`, ...whereCode(j.transition.where, r, table, drizzle)];
      usesHttpError = true;
      const audited = isAudited(model, r);
      if (W) wsImports.add("everyWorkspace").add("scoped");
      if (audited) auditImports.add("audit").add("systemActor");
      const found = W ? `everyWorkspace(${conds.join(", ")})` : `and(${conds.join(", ")})`;
      const rowWhere = W ? `scoped(${table}, workspaceId, eq(${table}.id, id))` : `eq(${table}.id, id)`;
      fns.push(
        ``,
        `/**`,
        ` * ${j.name}: applies ${r.name}'s ${t.name} to every ${r.name} in ${t.from.join(" or ")} that matches the job's where, each in its own`,
        ` * transaction. A row a guard refuses (409) is left as it is. Answers how many moved.`,
        ` */`,
        `export async function ${fn}(db: Db): Promise<number> {`,
        `  const due = await db.select({ id: ${table}.id${W ? `, workspaceId: ${table}.workspaceId` : ""} }).from(${table}).where(${found}).orderBy(asc(${table}.createdAt), asc(${table}.id)).limit(500);`,
        `  let moved = 0;`,
        `  for (const { id${W ? ", workspaceId" : ""} } of due) {`,
        `    try {`,
        `      await db.transaction(async (tx) => {`,
        `        const row = (await tx.select().from(${table}).where(${rowWhere}))[0];`,
        ...(audited
          ? [`        if (!row) return;`, `        const done = await ${transitions}[${q(t.name)}](tx, row, {});`, `        await audit(tx, systemActor(${W ? "row.workspaceId" : "null"}), { resource: ${q(r.name)}, action: ${q(t.name)}, before: row, after: done });`]
          : [`        if (row) await ${transitions}[${q(t.name)}](tx, row, {});`]),
        `      });`,
        `      moved++;`,
        `    } catch (e) {`,
        `      if (!(e instanceof HttpError && e.status === 409)) throw e;`,
        `    }`,
        `  }`,
        `  return moved;`,
        `}`,
      );
    } else {
      custom = true;
      fns.push(``, `/** ${j.name}: ${exportName(j.name, "Job")} in jobs.custom.ts. */`, `export const ${fn} = (db: Db): Promise<void> => custom.${exportName(j.name, "Job")}({ db });`);
    }
    entries.push(`  { name: ${q(j.name)}, everyMs: ${everyMs(j.every)}, run: ${fn} },`);
  }
  if (model.webhooks.length) {
    imports.push(`import { deliverWebhooks } from "./events.ts";`);
    entries.push(`  { name: ${q(DELIVERY_JOB)}, everyMs: Number(process.env.WEBHOOK_INTERVAL_MS ?? 2000) || 2000, run: deliverWebhooks },`);
  }
  const sorted = [...drizzle].sort();
  return `${[
    HEADER,
    ...(sorted.length ? [`import { ${sorted.join(", ")} } from "drizzle-orm";`] : []),
    `import type { Db } from "../db/client.ts";`,
    ...(model.jobs.some((j) => j.transition) ? [`import * as schema from "../db/schema.ts";`] : []),
    ...(usesHttpError ? [`import { HttpError } from "./http.ts";`] : []),
    ...(auditImports.size ? [`import { ${[...auditImports].sort().join(", ")} } from "./audit.ts";`] : []),
    ...(wsImports.size ? [`import { ${[...wsImports].sort().join(", ")} } from "./workspaces.ts";`] : []),
    `import type { Job } from "./scheduler.ts";`,
    ...(custom ? [`import * as custom from "./jobs.custom.ts";`] : []),
    ...imports,
    ...fns,
    ``,
    `/** Every background job and how often it runs (main.ts starts them; JOBS=off starts none). */`,
    `export const JOBS: readonly Job[] = [`,
    ...entries,
    `];`,
  ].join("\n")}\n`;
}

/** The runtime's main.ts, with the jobs started once the server listens. */
export function renderMain(runtimeMain: string): string {
  const withImports = runtimeMain.replace(`import { createApp } from "./app.ts";\n`, `import { createApp } from "./app.ts";\nimport { JOBS } from "./jobs.ts";\nimport { startJobs } from "./scheduler.ts";\n`);
  if (withImports === runtimeMain) throw new Error("backend-runtime/main.ts no longer imports createApp as render-jobs expects");
  return `${withImports.replace(/^\/\/ Starts the app[^\n]*\n\/\/[^\n]*\n/, `${HEADER}\n// Starts the app: opens the database, listens on PORT (3000 when unset), then starts the background jobs.\n`)}startJobs(db, JOBS);\n`;
}

/** The stub of src/server/jobs.custom.ts: one function per custom job. */
export function renderJobsStub(model: ApiModel): string | null {
  const jobs = model.jobs.filter((j) => j.custom);
  if (!jobs.length) return null;
  const out = [
    `// Hand-written background jobs: each runs on the schedule the spec gives it. seeded-codegen wrote this stub once and`,
    `// never touches this file again; it is yours to edit. A job that throws is logged and runs again next time.`,
    `import type { JobContext } from "./scheduler.ts";`,
  ];
  for (const j of jobs)
    out.push(``, `/** ${j.name}: runs every ${j.every}. ctx.db is the app's database (open a transaction for writes that belong together). */`, `export async function ${exportName(j.name, "Job")}(_ctx: JobContext): Promise<void> {`, `}`);
  return `${out.join("\n")}\n`;
}

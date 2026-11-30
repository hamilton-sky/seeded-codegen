# seeded-codegen (proof of concept)

**What we are building next:** [docs/WHAT-WE-ARE-BUILDING.md](docs/WHAT-WE-ARE-BUILDING.md).

The Shifting Front map-generation pattern applied to code: a spec (from a seed **or** from an AI model)
goes through phases into a typed model, then the generator renders the code **and its tests** from that
same model, and a gate accepts nothing that does not compile and pass.

```
src/rng.ts       named random streams (same idea as shiftingfront lib/seed/rng.ts)
src/spec.ts      ProjectSpec: the only thing an AI model fills in, its JSON Schema, and validateSpec()
src/generate.ts  specFromSeed() -> buildModel() -> render() code + app.test.ts, hand-written stamps
src/gate.ts      determinism + affordances per spec, one strict tsc over everything, then all generated tests
examples/        library.spec.json (valid, as a model would write it) and broken.spec.json (rejected)
```

## Run

```bash
npm i -D typescript@5 @types/node
npx tsc -p tsconfig.json
node dist/gate.js 1000     # 1,000 seed specs + every examples/*.spec.json
```

Result on the build machine: 1,000 seed specs + 1 model-filled spec, all deterministic, strict `tsc` clean,
1,001 generated test files passing, in about 18 seconds. `broken.spec.json` is rejected with:

```
- Invoice.id is generated; remove it from fields.
- Invoice refers to unknown entity "Customer". Known: Invoice, Payment, Refund.
- Reference cycle: Payment -> Refund -> Payment.
```

## Using it with a model

Pass `SPEC_JSON_SCHEMA` (src/spec.ts) as the structured-output or tool input schema, send the request,
run `validateSpec` on the reply, and send any messages back to the model until the list is empty.
Then `render(buildModel(spec))`.

Generated tests prove the code matches the spec. They cannot prove the spec matches the request,
so keep acceptance tests written from the request itself.

## v2: HTTP CRUD APIs (`src/http/`)

The model fills an `ApiSpec` (resources, typed fields with constraints, operations, filters, sort, paging,
refs with restrict/cascade, counters). `node dist/http/build.js <spec.json> <outDir>` validates it (errors
are written for the model to fix), renders a zero-dependency `server.ts` plus `app.test.ts` from the same model,
and gates it with strict `tsc` and the generated tests. `examples/http/` holds hand-written specs.

`trial/` compares this workflow with a plain AI coding agent on 5 tasks, judged by acceptance tests written
from the requests. See [trial/REPORT.md](trial/REPORT.md).

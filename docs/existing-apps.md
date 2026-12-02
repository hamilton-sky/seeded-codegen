# Changing an existing app

How an agent should change an app that already exists, so that it writes only the code the change needs and never has
to read the whole app. There are two cases, and they have different answers.

## 1. An app the generator built: done, through the spec

Here the spec is the map. The generator owns every generated file (`.codegen-manifest.json`, the layout check), and
everything else lives in the custom files. To change the app, the agent therefore needs only three things:

- **the spec.** The helpdesk is 3 KB; its generated app is hundreds of files.
- **the change request.**
- **the custom files the change touches.**

Edit mode (`trial/edit/run-edit.mjs`, `src/backend/edit.ts`, `src/http/patch.ts`) works in three steps:

1. **Patch the spec.** The agent returns a patch whose paths use names, such as
   `/resources/Ticket/stateMachine/transitions/-`. The patch is applied whole or not at all, then validated. The
   result is a list of changes a person can review, for example `+ /resources/SlaPolicy` or
   `~ /resources/Ticket/fields/priority/default`.
2. **Regenerate.** The generator rewrites only the generated files that changed and keeps every custom file. It
   writes stubs only for new hooks, actions, effects and jobs.
3. **Write the custom code.** The agent sees only the new stubs, plus the existing custom files whose resource gained
   or lost something. The gate (strict tsc and the generated tests) checks the whole app, and the check on custom
   exports catches a handler the spec forgot to declare.

**Measured on 2026-12-02 (`trial/edit/README.md`).** Two models each made a four-part change to a running helpdesk app.
Each:

- took 2 calls;
- passed the gate;
- was shown only `jobs.custom.ts`;
- left the hand-written `escalate` effect untouched.

The agent's context grows with the size of the spec and of the change, not with the size of the app.

## 2. An app the generator did not build: three options

Here there is no spec, so something has to play its part. From most guaranteed to most general:

### a. Adopt: derive a spec from the app, then treat it as case 1

An importer reads what the app already declares and writes a spec for it:

- its database schema (drizzle, Prisma, or SQL introspection);
- its OpenAPI document;
- its zod schemas.

From then on, new resources and rules go through the generator, and the existing code is kept by `.codegen-keep`.

- **Best for:** apps on the house stack or close to it (Express or Fastify, Postgres, React). The spec language
  already covers their data and most of their rules.
- **Limits:**
  - Logic that lives in handlers does not come across. It stays hand-written, and adoption only covers the data
    model and routes.
  - Choosing which existing files the generator may take over is a real decision. The safe default is none: adopt
    the spec for new features only.
- **Cost to build:** one importer per source format. Drizzle and OpenAPI first, since our own output is both.

### b. Side-car module: generate the new feature next to the app

The generator writes the new feature as its own module: resources, router, pages and tests. It plugs into the app
through a small adapter:

- mount the router;
- read the current user;
- refer to a few existing tables by id.

The agent fills in a **context card**, a page listing only what the new feature touches: those tables' columns, the
auth function and the URL prefix. It never reads the rest of the app.

- **Best for:** any stack the generator targets. The existing app only needs to host a router and give the adapter a
  user.
- **Limits:**
  - A feature that changes existing behaviour cannot be a side-car. "Orders now need approval" is an example.
  - Joins across the boundary go through the adapter, not the ORM.

### c. A map of the app, and free-form edits

The agent works without the generator: it edits the code directly and reads a compact map instead of the whole app.

- The map lists routes, models, types and the project's conventions.
- Aider builds its repo map from tree-sitter symbols, and Claude Code reads files on demand. Both follow this
  pattern.

- **Best for:** apps on stacks the generator does not know, and changes to logic inside handlers.
- **Limits:** this is ordinary agent coding. It has none of the generator's guarantees (layout, generated tests,
  validation), so quality depends on the model and on the app's own tests.

## Recommendation

1. Case 1 is built. Make it the default way to change generated apps, and use it in the final trial to show an app
   changing after it ships.
2. Build **adopt** next, for drizzle and OpenAPI. It turns the most common brownfield case (an app close to our
   stack) into case 1, and it reuses everything above.
3. Offer the **side-car** where adopting is not possible. It needs a context-card format and an adapter per host stack.
4. Leave the **map** approach to general coding agents. It is what they already do, and the generator adds nothing
   there.

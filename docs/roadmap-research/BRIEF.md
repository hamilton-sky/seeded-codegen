# Roadmap research brief (2026-12-04)

seeded-codegen: an agent writes a spec.json from a plain request; the generator writes a
TypeScript (Express/zod/drizzle) or Python (FastAPI) backend + React UI over a component
contract (web-ui/contract.ts) with kits panel-frame-ui (fork at /home/claude/hamilton-sky-panel-frame-ui),
shadcn and mui, 5 themes, motion levels. playwright-stepper-framework (/home/claude/playwright-stepper-framework)
checks the UI + HTTP. Final trial: trial/REPORT-final.md, docs/final-trial.md.
Reviewer complaints: no title on records, robotic messages, loose layouts, unclear delete warnings,
long text breaks layout, MUI sidebar is a permanent 240px drawer even on phones, panel-frame-ui has
no <nav> landmark and its collapse hides links, generated tests ignore hooks, no exclusiveMin/Max.

The agent that writes the spec (trial/phase4/run-seeded.mjs) gets spec types + HOUSE-STACK.md +
UI-CONTRACT.md + the request, no tools, no examples, no mistakes list.

Roadmap the user approved:
Phase 1 Make it look right: long-text/CSS fixes; long-text screenshot test across kits x themes x
light/dark x desktop/phone (stepper screenshots fed back to the agent when wrong); layout system with
collapsible side panel + phone menu; title field + human messages + status badges; stricter
number/text limits (min, max, length, field vs field); hook-aware generated tests; the codegen
"book" with a table of contents (style, layout, fields, hooks, tests...) + spec checker that warns.
Phase 2 Make it smarter: finish gate (run spec checks + screenshots on the started app, send failures
back, cost cap); more layouts (sidebar, top bar, dashboard home, side sheets, tabs, status board);
more field types (date-time, money, long text, range filters, search, many-to-many); bigger trial
(12+ unseen apps x 3 runs, design score).
Phase 3 Make it a product: CLI + MCP server + plugin (serving the same book); safe migrations for
live apps; real login, workspaces, audit log; adopt existing apps from a database or OpenAPI
(see docs/existing-apps.md).

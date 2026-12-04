# Decisions for the build (integrator, 2026-12-04)

Where the research files disagree, this file wins. Follow implementation-plan.md for package
scope; take details from ux-designer.md, product-owner.md and book-design.md.

Spec keys (house schema only; API_SPEC_JSON_SCHEMA v2 stays frozen):
- Resource `title?: string | string[]` (field names, max 3, joined with " · "). Default inference
  per implementation-plan WP1.3; never show a full UUID (fallback "<Resource> 3F2A1C").
- Field `label?: string`; field `tones?: Record<value, "success"|"neutral"|"warning"|"danger"|"info">`
  on fields with `values`; state machines may also carry `tones` (same shape).
- Limits: `exclusiveMin`, `exclusiveMax`, `minLength`, `maxLength`, and Resource
  `compare?: { left, op: "lt"|"lte"|"gt"|"gte"|"ne", right, message? }[]` (plan's shape, not the
  PO's `rules`/`where`). Errors become `{ error, field? }` (additive).
- Hooks: Resource `hookSets?: string[]` + custom test stub `*.custom.test.ts` / `test_*_custom.py`.
- Layout: `ui.layout?: "auto" | "sidebar"` in Phase 1 ("topbar", "dashboard"... in Phase 2).
  Nav is data (`ShellProps.nav.items`), real `<nav aria-label="Main">`, collapsible rail that keeps
  accessible names, phone drawer below 768px in every kit (one breakpoint).
- Lint codes are snake_case (book-design.md), results `{code, severity, path, message, fix, chapter}`.
  Book lives in `book/chapters/*.md` (+ generated) with `src/book/*.ts`; CLI name `codegen`.
- Login (Phase 3, user's choice): `auth: { roles, providers: ["password","google"] }`; Better Auth (TS),
  Authlib (Python); session feeds identify(); env-gated test "sign in as" provider; fake OIDC server
  in tests; the user creates Google client id/secret per app.

Golden hashes: run `npm run golden:update` and review `git diff src/render-golden.test.json`.
Never weaken or skip a test to get green. Both backends keep parity, or the backend that lacks a
feature refuses it via src/model/features.ts.

# Builder experiment

Compares ways an LLM can author the generator's ApiSpec. Code only; run outputs live outside the repo
(`/home/claude/builder-exp-runs/`, override with `BUILDER_EXP_RUNS`). Needs `npm ci && npm run build` at the repo root, and
`npm install` in this folder (the MCP SDK).

| file | what |
|---|---|
| `requests/*.md` | `helpdesk` (the reference helpdesk spec is a correct answer), `big` (11-resource clinic), `edit` (change to the helpdesk spec) |
| `requests/*.rubric.json`, `score.mjs` | checkable facts per request; `node score.mjs <rubric> <spec>`; `negative-controls.mjs` shows the scorer does not give credit for nothing |
| `requests/big.reference.spec.json`, `edit.reference.spec.json` | hand-written yardsticks (both pass the validators and score 100%) |
| `lib.mjs` | JSON Schema, prompt context, and `validateSpec` = what `dist/backend/build.js` runs before it writes anything (shape check, `validateHouseSpec`, `buildApiModel`, `uiSpecErrors`) |
| `oneshot.mjs` | mode A: whole spec as structured output, validator messages back via `--resume`, 3 retries |
| `builder-mcp.mjs`, `builder.mjs` | mode B: stdio MCP server holding one spec (17 typed tools), driven by one `claude -p` session; `BUILDER_TOOLSET=patch` gives mode C (`apply_json_patch`) |
| `run-all.mjs` | the grid; `results.json`, `results.md` |
| `test-mcp.mjs`, `test-patch.mjs` | model-free smoke tests of the servers |

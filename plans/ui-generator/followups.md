# Follow-ups: ui-generator

What the run left for later: minor findings of passing reviews, the findings a level 2 ticket passed with after 2 review rounds, and Done when checks this host could not pass. Each is a candidate for a cleanup ticket.

## 01-ui-scaffold-and-serving (left for later)

- 1. minor vendor/panel-frame-ui/pack.mjs: when a build step fails, sh() calls process.exit(1) inside the try, so the finally never runs and the pfu-pack-* temp folder is left behind. Fix: throw from sh() and exit after the finally, or clean up before exiting. (single review)
- 2. minor web-runtime/test/web-serve.test.ts: no unit test covers "UI not built (dist/web missing): /ui/ is 404 JSON". Behaviour is correct and edge_cases.test.mjs covers it; a unit-level check would catch a regression sooner. (single review)

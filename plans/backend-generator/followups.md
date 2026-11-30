# Follow-ups: backend-generator

What the run left for later: minor findings of passing reviews, the findings a level 2 ticket passed with after 2 review rounds, and Done when checks this host could not pass. Each is a candidate for a cleanup ticket.

## 03-zod-and-drizzle-emitters (left for later)

- 1. minor /home/claude/seeded-codegen/src/backend/render-zod.ts: the int32 clamp can produce a range nothing can satisfy. For an integer field with spec `min: 3000000000`, `max` is clamped to 2147483647, so the schema refuses every value with no error at generation time. Fix: in checkNames (or validation), refuse an integer field whose min/max lies outside int32. (single review)
- 2. minor /home/claude/seeded-codegen/src/backend/render-drizzle.ts: check constraint names (`<table>_<column>_min`/`_max`) have no length limit. Postgres cuts identifiers to 63 bytes, so two long names could cut to the same name and the migration would fail. Fix: refuse names over 63 bytes in checkNames, or shorten them. (single review)
- 3. minor /home/claude/seeded-codegen/src/backend/render-zod.ts: string fields have no length bound. Ticket 05's body-size limit is the only cap. Note it for followups and ticket 05. (single review)

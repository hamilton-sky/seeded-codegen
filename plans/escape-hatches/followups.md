# Follow-ups: escape-hatches

What the run left for later: minor findings of passing reviews, the findings a level 2 ticket passed with after 2 review rounds, and Done when checks this host could not pass. Each is a candidate for a cleanup ticket.

## 02-hooks-and-actions-on-the-server (left for later)

- 1. minor src/backend/build.ts: stub write checks existsSync then writes with flag wx; a dangling symlink or a race makes the write throw a raw stack trace. Catch EEXIST and skip or report it. (single review)
- 2. minor src/backend/render-express.ts: beforeUpdate checks the loaded row, then the write runs separately with no transaction; say so in the beforeUpdate stub comment. (single review)

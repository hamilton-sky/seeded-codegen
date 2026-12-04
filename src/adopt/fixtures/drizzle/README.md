# drizzle-kit fixtures

Each `<target>.sql` is the real `drizzle-kit generate` output for `targets/<target>/spec.json`, made by rendering the
backend (`renderBackend(buildApiModel(spec))`), running `npm i` in the generated app and `npx drizzle-kit generate`
(drizzle-kit 0.31.11, drizzle-orm 0.45.4, as pinned by the generator). The first two lines are comments: what it is and
the sha256 of the spec it came from. `src/adopt/roundtrip.test.ts` fails when a target's spec no longer hashes to it, so
a changed target forces these to be regenerated.

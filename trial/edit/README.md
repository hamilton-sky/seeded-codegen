# Edit mode

`run-edit.mjs` changes an existing app the way the generator is meant to be used. The model returns a **patch to the
spec**: RFC 6902 operations whose paths name things instead of numbering them, such as
`/resources/Ticket/stateMachine/transitions/-`. It never returns the whole spec or the app's code.

1. **Patch.** One claude call, with no tools, whose structured output is `{ops}`. `editSpec`
   (`src/backend/edit.ts`) applies the patch whole or not at all, then validates it as `build` does. A refusal goes
   back in the same session, up to 3 retries.
2. **Regenerate.** With `--app`, `build` regenerates the app from the edited spec. It keeps every custom file as it
   is and writes stubs only for new ones.
3. **Custom files.** The model sees only the custom files the change touches: new stubs, and existing files whose
   resource gained or lost a hook, action or effect. It returns their full contents. A gate failure goes back to it.
   It never sees the rest of the app.

The same patch works by hand: `node dist/backend/edit.js <spec.json> <patch.json> [--dry-run]` prints one line per
change and rewrites the spec.

## Results, 2026-12-02

### Spec only

These runs used the experiment's edit tasks (`trial/builder-experiment/requests/edit*.md`), n=2 per cell. Every run
was one call with no retry and 5 operations, and scored 100% on its rubric. The change lists named exactly the
requested parts:

- helpdesk: `+ /resources/Ticket/fields/breached`, `+ .../transitions/cancel`, `+ .../permissions/actions/cancel`,
  `+ /resources/SlaPolicy`, `+ /jobs/mark-breached`.
- clinic: `+ /resources/Patient/fields/insuranceNumber`, `+ .../transitions/reschedule`,
  `+ .../permissions/actions/reschedule`, `+ /resources/Referral`, `~ /webhooks/clinic-events/events`.

| task | model | rubric | calls | cost $ | s |
|---|---|---|---|---|---|
| helpdesk edit | haiku | 14/14, 14/14 | 1, 1 | 0.004, 0.004 | 12, 11 |
| helpdesk edit | opus | 14/14, 14/14 | 1, 1 | 0.024, 0.125 | 9, 8 |
| clinic edit (11 resources) | haiku | 13/13, 13/13 | 1, 1 | 0.006, 0.005 | 18, 14 |
| clinic edit (11 resources) | opus | 13/13, 13/13 | 1, 1 | 0.163, 0.129 | 9, 8 |

For comparison, the experiment's Opus medians were:

| method | helpdesk edit | clinic edit |
|---|---|---|
| whole rewrite | $0.043 / 13 s | $0.099 / 30 s |
| builder tools | $0.101 | $0.130 |
| patch through tools | $0.063 | $0.103 |

The spread in Opus cost comes from prompt-cache creation, not from output length.

### On a running app

These runs started from the helpdesk app, built and gated, with a hand-written `escalate` effect in
`ticket.custom.ts`. Each edit added the SLA policy, the breached flag, owner-only `cancel` and a custom hourly job.

| model | calls | custom files shown | hand-written code kept | gate | cost $ | s |
|---|---|---|---|---|---|---|
| haiku | 2 | `jobs.custom.ts` only | yes | passed | 0.008 | 30 |
| opus | 2 | `jobs.custom.ts` only | yes | passed | 0.189 | 26 |

- The model was never shown `ticket.custom.ts`, because `cancel` has no effect, and its hand-written `escalate` was
  untouched.
- Both models wrote `markBreached` as a single drizzle `update ... where` that matches the request.
- The gate covers strict tsc and the generated tests, which now include the new resource and transition.

# The final trial, in pictures

The full report is [trial/REPORT-final.md](../trial/REPORT-final.md). This page is the short version with the
screens: four apps the generator was never tuned on, each built by a plain AI agent writing the whole app and by
codegen (the agent writes only the spec; the generator writes the app), on Haiku 5.5 and Opus 5.5, run twice.

## The numbers (run 2)

| | Codegen | Plain |
|---|---|---|
| Acceptance tests passed (of 122) | 109 | 103 |
| UI workflows passed (of 8) | 6 | 6 |
| Fits the stack: types, tests, build, requested libraries (of 8) | 7 | 3 |
| Model cost, 8 apps | $6.10 | $11.41 |
| Build time per app | 2.1 min | 7.9 min |

With Opus alone, both arms are equally correct (codegen 58 of 61 tests, plain 59) and both pass every UI workflow;
codegen does it for $5.97 against $10.54, in 2.3 minutes against 9.9 per app, and its results barely moved between
the two runs. With Haiku, neither arm is reliable, but codegen's apps still build and look like the Opus ones.

## What the apps look like

Each pair is the same page of the same app: plain Opus on the left, codegen Opus on the right. Every page of every
app, light and dark, is under [trial/results-final-run2/screenshots/](../trial/results-final-run2/screenshots/).

### Claims (MUI on a paper-like theme was requested)

| Plain, Opus | Codegen, Opus |
|---|---|
| ![plain claims list](../trial/results-final-run2/screenshots/plain-opus-claims/claims-list-light.png) | ![codegen claims list](../trial/results-final-run2/screenshots/seeded-opus-claims/claims-list-light.png) |
| ![plain claim detail](../trial/results-final-run2/screenshots/plain-opus-claims/claims-detail-dark.png) | ![codegen claim detail](../trial/results-final-run2/screenshots/seeded-opus-claims/claims-detail-dark.png) |

### Hiring (panel-frame-ui on the terminal theme was requested)

| Plain, Opus | Codegen, Opus |
|---|---|
| ![plain applications list](../trial/results-final-run2/screenshots/plain-opus-hiring/applications-list-light.png) | ![codegen applications list](../trial/results-final-run2/screenshots/seeded-opus-hiring/applications-list-light.png) |
| ![plain application detail](../trial/results-final-run2/screenshots/plain-opus-hiring/applications-detail-dark.png) | ![codegen application detail](../trial/results-final-run2/screenshots/seeded-opus-hiring/applications-detail-dark.png) |

### Freight (a dark, compact Tailwind look was requested)

| Plain, Opus | Codegen, Opus |
|---|---|
| ![plain shipments list](../trial/results-final-run2/screenshots/plain-opus-freight/shipments-list-dark.png) | ![codegen shipments list](../trial/results-final-run2/screenshots/seeded-opus-freight/shipments-list-dark.png) |
| ![plain shipment form error](../trial/results-final-run2/screenshots/plain-opus-freight/shipments-new-invalid-light.png) | ![codegen shipment form error](../trial/results-final-run2/screenshots/seeded-opus-freight/shipments-new-invalid-light.png) |

### Courses (panel-frame-ui on the ocean theme was requested)

| Plain, Opus | Codegen, Opus |
|---|---|
| ![plain courses list](../trial/results-final-run2/screenshots/plain-opus-courses/courses-list-light.png) | ![codegen courses list](../trial/results-final-run2/screenshots/seeded-opus-courses/courses-list-light.png) |
| ![plain course detail](../trial/results-final-run2/screenshots/plain-opus-courses/courses-detail-dark.png) | ![codegen course detail](../trial/results-final-run2/screenshots/seeded-opus-courses/courses-detail-dark.png) |

## What a designer and a product owner said

- **Designer:** between the Opus builds, plain looks better in claims and freight and level in hiring and courses;
  codegen is the better floor, consistent in both themes whatever the model. The generator's first three fixes:
  a human label column and heading on every page (no UUID headings), messages written from field labels, and a
  compact density with a red confirm that names the record.
- **Product owner:** would trust codegen with Opus to deliver these apps, for the same correctness as plain Opus at
  about half the cost, a quarter of the time and with far steadier results between runs. Neither arm is ready with
  Haiku. Before real use: generated tests that respect hooks, a strict lower bound in the spec, a completion gate
  for the plain agent, and requests written to a checklist.

The full reviews, what each run surfaced and how to continue are in the [report](../trial/REPORT-final.md).

# Follow-up: a vague request (equipment rental)

`requests/vague.md` names no fields, paths or values, only the business. Run 2026-12-02, n=2 per cell, no rubric
(judged by reading the specs). Outputs in /home/claude/builder-exp-runs/vague/.

| mode | model | valid | retries | tool calls | tool errors | cost $ | s |
|---|---|---|---|---|---|---|---|
| A one-shot | haiku | 2/2 | 1, 1 | - | - | 0.017, 0.020 | 52, 65 |
| A one-shot | opus | 2/2 | 1, 1 | - | - | 0.448, 0.441 | 65, 65 |
| B builder | haiku | 2/2 | 0, 0 | 20, 19 | 1, 0 | 0.013, 0.012 | 62, 60 |
| B builder | opus | 2/2 | 0, 0 | 20, 21 | 0, 0 | 0.289, 0.312 | 57, 60 |

- Every one-shot first attempt was refused for the same reason: a transition named `return`, a reserved export name
  (`Rental.stateMachine.transitions[n]: "return" would be exported as return, a reserved or hook name`). One Opus run
  also had `Item.serialNumber: a unique field cannot be optional.` Each was fixed in one retry.
- No builder run named a transition `return` (they chose `check-in` / `mark-returned`); the one builder tool error was
  a guard naming `RentalLine` before it existed, resent after.
- All eight specs model the same app: Customer, Item (service state machine), Rental (quote, confirm, hand-over with a
  guard on lines, cancel, overdue, returned with an effect), RentalLine (computed cost, whileParent), Damage, a
  nightly overdue job, an accounting webhook on return and damage, a manager-only waive-late-fee action. Neither mode
  is visibly better at the design.

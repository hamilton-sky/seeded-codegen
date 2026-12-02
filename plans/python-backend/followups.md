# Follow-ups: python-backend

What the run left for later: minor findings of passing reviews, the findings a level 2 ticket passed with after 2 review rounds, and Done when checks this host could not pass. Each is a candidate for a cleanup ticket.

## 01-python-backend-core (left for later)

- 1. minor python-runtime/tests/test_runtime.py: the only regression tests for the round-1 fixes, and nothing runs them (not node --test, not the app gate, not CI). Fix: ticket 05 adds a step that runs `python -m pytest python-runtime/tests` with a 3.13 venv. (single review)
- 2. minor python-runtime/server/http.py `_route_path`: every segment is percent-decoded before routing, so `GET /%70layers` answers 200 with the players list where Express answers 404. Not a hole (Starlette decoded it the same way before). Fix: route on the raw segment text and only decode the id, if exact parity matters. (single review)

"""The counters of the human record numbers: one row per sequence (``<path>.<column>``, with ``:<year>`` for a yearly one).

Copied as is into a generated Python app (server/tables/number_sequences.py) only when a resource declares ``number``:
the counterpart of the TypeScript app's src/db/number-sequences-schema.ts.
"""

import sqlalchemy as _sa

from server.tables import metadata as _metadata

number_sequences = _sa.Table(
    "codegen_number_sequences",
    _metadata,
    _sa.Column("key", _sa.Text(), primary_key=True),
    _sa.Column("value", _sa.Integer(), nullable=False),
)

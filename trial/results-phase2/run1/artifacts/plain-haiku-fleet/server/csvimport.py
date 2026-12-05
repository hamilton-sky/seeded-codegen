"""Import of last year's spreadsheet: all rows go in, or none does."""

import csv
import io

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import VanRow
from .errors import ApiError
from .rules import write_reading
from .schemas import ReadingIn, validation_message

HEADER = ["plate", "readAt", "odometerKm", "litres", "cost", "driver"]


def import_csv(session: Session, text: str) -> int:
    """Add every row, in file order, inside the caller's transaction. Returns the row count."""
    reader = csv.reader(io.StringIO(text))
    count = 0
    seen_header = False
    for row in reader:
        line = reader.line_num
        cells = [cell.strip() for cell in row]
        if not seen_header:
            if cells != HEADER:
                raise ApiError(400, f"line 1: the header must be {','.join(HEADER)}")
            seen_header = True
            continue
        if not any(cells):
            continue
        try:
            if len(cells) != 6:
                raise ApiError(400, "expected 6 columns")
            plate, read_at, odometer, litres, cost, driver = cells
            van = session.scalar(select(VanRow).where(VanRow.plate == plate))
            if van is None:
                raise ApiError(400, f"no van has the plate {plate!r}")
            data = ReadingIn.model_validate(
                {
                    "vanId": van.id,
                    "readAt": read_at,
                    "odometerKm": odometer,
                    "litres": litres or None,
                    "cost": cost or None,
                    "driver": driver,
                }
            )
            write_reading(session, data, None)
        except ApiError as error:
            raise ApiError(400, f"line {line}: {error.message}") from error
        except ValidationError as error:
            raise ApiError(400, f"line {line}: {validation_message(error)}") from error
        count += 1
    if not seen_header:
        raise ApiError(400, "line 1: the header is missing")
    return count

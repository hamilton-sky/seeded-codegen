from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, Field, Strict

Kind = Literal["blood", "tissue", "water", "soil"]
Status = Literal["received", "in-analysis", "reported", "disposed"]
Step = Literal["received", "moved", "aliquoted", "analysed", "disposed"]

# Samples are kept below 8 degrees Celsius; nothing is colder than -90.
Temperature = Annotated[float, Strict(), Field(ge=-90, lt=8, allow_inf_nan=False)]
Location = Annotated[str, Field(min_length=1, max_length=60)]
Notes = Annotated[str, Field(max_length=4000)]
HandledBy = Annotated[str, Field(min_length=2, max_length=80)]
HandlingNote = Annotated[str, Field(max_length=500)]


class SampleIn(BaseModel):
    kind: Kind
    collectedAt: AwareDatetime
    location: Location
    temperature: Temperature
    notes: Notes | None = None


class SamplePatch(BaseModel):
    # A field that is sent as null is refused by the handler; only notes may be cleared.
    kind: Kind | None = None
    collectedAt: AwareDatetime | None = None
    location: Location | None = None
    temperature: Temperature | None = None
    notes: Notes | None = None


class HandlingIn(BaseModel):
    sampleId: str
    handledBy: HandledBy
    handledAt: AwareDatetime
    step: Step
    note: HandlingNote | None = None

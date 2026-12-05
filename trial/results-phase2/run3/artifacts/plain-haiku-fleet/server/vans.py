from fastapi import APIRouter, Response

from server.deps import SessionDep
from server.domain import FUELS, bad_request
from server.schemas import ReadingOut, VanIn, VanOut, VanPatch
from server.service import (
    create_van,
    delete_van,
    get_van,
    list_vans,
    reading_out,
    update_van,
    van_out,
    van_readings,
)

router = APIRouter()


@router.get("", response_model=list[VanOut])
def list_vans_route(session: SessionDep, fuel: str | None = None) -> list[VanOut]:
    if fuel is not None and fuel not in FUELS:
        raise bad_request("fuel must be diesel, petrol or electric")
    return [van_out(session, van) for van in list_vans(session, fuel)]


@router.post("", status_code=201, response_model=VanOut)
def create_van_route(body: VanIn, session: SessionDep) -> VanOut:
    return van_out(session, create_van(session, body))


@router.get("/{van_id}", response_model=VanOut)
def get_van_route(van_id: str, session: SessionDep) -> VanOut:
    return van_out(session, get_van(session, van_id))


@router.patch("/{van_id}", response_model=VanOut)
def update_van_route(van_id: str, body: VanPatch, session: SessionDep) -> VanOut:
    return van_out(session, update_van(session, van_id, body))


@router.delete("/{van_id}", status_code=204, response_class=Response)
def delete_van_route(van_id: str, session: SessionDep) -> Response:
    delete_van(session, van_id)
    return Response(status_code=204)


@router.get("/{van_id}/readings", response_model=list[ReadingOut])
def van_readings_route(van_id: str, session: SessionDep) -> list[ReadingOut]:
    return [reading_out(row) for row in van_readings(session, van_id)]

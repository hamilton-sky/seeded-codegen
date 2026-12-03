"""/packages: the collection and one package. A package changes only while its shipment is planned or loading."""

from typing import Annotated

from fastapi import APIRouter, Query, Response

from server import service
from server.deps import SessionDep
from server.schemas import PackageIn, PackageOut, PackagePatch

router = APIRouter(prefix="/packages")


@router.get("", response_model=list[PackageOut])
def list_packages(
    session: SessionDep,
    shipment_id: Annotated[str | None, Query(alias="shipmentId")] = None,
    fragile: bool | None = None,
) -> list[PackageOut]:
    return service.package_outs(service.list_packages(session, shipment_id, fragile))


@router.post("", status_code=201, response_model=PackageOut)
def create_package(body: PackageIn, session: SessionDep) -> PackageOut:
    return service.package_outs([service.create_package(session, body)])[0]


@router.get("/{package_id}", response_model=PackageOut)
def get_package(package_id: str, session: SessionDep) -> PackageOut:
    return service.package_outs([service.get_package(session, package_id)])[0]


@router.patch("/{package_id}", response_model=PackageOut)
def update_package(package_id: str, body: PackagePatch, session: SessionDep) -> PackageOut:
    package = service.update_package(session, service.get_package(session, package_id), body)
    return service.package_outs([package])[0]


@router.delete("/{package_id}", status_code=204)
def delete_package(package_id: str, session: SessionDep) -> Response:
    service.delete_package(session, service.get_package(session, package_id))
    return Response(status_code=204)

"""One router per resource."""

from server.routers import packages, shipments, trucks

__all__ = ["packages", "shipments", "trucks"]

"""The statuses a truck and a shipment can have. The server sets them; clients never do."""

from enum import StrEnum


class TruckStatus(StrEnum):
    AVAILABLE = "available"
    ON_ROUTE = "on-route"
    MAINTENANCE = "maintenance"


class ShipmentStatus(StrEnum):
    PLANNED = "planned"
    LOADING = "loading"
    IN_TRANSIT = "in-transit"
    DELIVERED = "delivered"
    REFUSED = "refused"
    CANCELLED = "cancelled"

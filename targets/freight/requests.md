# Freight dispatch desk: requests

I run the dispatch desk of a regional haulage firm. We plan shipments onto our trucks, load them and send them out,
and right now it all happens on a whiteboard. I want an app for the desk.

Every truck has its number plate, which no two trucks share, and how many kilograms it can carry (always more than nothing). A truck is either
free, out on the road, or in the workshop. We send a free truck to the workshop and take it back when it's fixed; a
truck that is out on the road can't go to the workshop, and nobody may set where a truck is by hand. Each truck shows
how many shipments have been planned on it. A truck that has shipments can't be removed from the system.

A shipment has our own reference (never used twice), where it comes from, where it goes, and whether it is standard or
express. It is planned onto one truck, and a truck that is in the workshop can't be given new shipments. A shipment is
made of packages: a label, the weight in kilograms, the length, width and height in centimetres, and whether it is
fragile. Each package shows its volume in cubic metres, and each shipment shows how many packages it has, how many of
them are fragile, and their total weight and total volume.

A shipment starts out planned. When we start loading, it must have at least one package. Packages can be added,
changed or taken off while the shipment is planned or being loaded, never after it has left. When it leaves, the truck
must be free, and the packages together may not weigh more than the truck can carry; the truck is then out on the
road, so it can't leave with a second shipment until it's back. Out on the road, the shipment is either delivered, or
refused at the door and brought back. Either way the truck is free again. A shipment can be cancelled before it
leaves, but not after; delivered, refused and cancelled shipments are finished. Removing a shipment removes its
packages.

There are many shipments: I want to see them a page at a time and find them by status, by priority, by destination and
by truck. I want to find trucks by where they are, and packages by shipment and by whether they're fragile.

## The look

Build the screens with shadcn-style components (Tailwind) on a dark, compact theme, with subtle motion.

## The judge uses

- Resources: trucks at `/trucks` (`plate`, `capacityKg`, `status`, `shipmentCount`); shipments at `/shipments`
  (`reference`, `origin`, `destination`, `priority` one of `standard`, `express` (`standard` when not given),
  `truckId`, `status`, `packageCount`, `fragileCount`, `totalWeightKg`, `totalVolumeM3`); packages at `/packages`
  (`shipmentId`, `label`, `weightKg`, `lengthCm`, `widthCm`, `heightCm`, `fragile` (`false` when not given),
  `volumeM3`). Each has `id`, set by the server.
- A truck's `status` is one of `available`, `on-route`, `maintenance`; a shipment's is one of `planned`, `loading`,
  `in-transit`, `delivered`, `refused`, `cancelled`. The server sets both; a `status` sent when a row is made or
  changed is ignored.
- Moves are `POST /<path>/<id>/<move>` with no body, answering the moved row. Trucks: `/service` (to the workshop),
  `/release` (back from it). Shipments: `/load`, `/depart`, `/deliver`, `/refuse`, `/cancel`.
- Every collection has `GET`, `POST`, `GET /<path>/<id>`, `PATCH /<path>/<id>` and `DELETE /<path>/<id>`.
  `GET /trucks/<id>/shipments` and `GET /shipments/<id>/packages` list a row's children (404 for an unknown parent).
- Filters are query parameters: `/trucks?status=`; `/shipments?status=`, `priority`, `destination`, `truckId`;
  `/packages?shipmentId=`, `fragile=true` (or `false`). `/shipments` comes a page at a time as
  `{"items": [...], "total": <n>}`, with `limit` (15 when not given) and `offset` query parameters.
- Answers: 201 for a new row, 200 for reads, changes and moves, 204 with no body for a delete. 400 for bad input (a
  missing or wrong field, an unknown truck or shipment), 404 for an unknown id, 409 for a move or change the rules
  refuse (and for a plate or reference already taken, or a truck that still has shipments). Every error is JSON with
  its message under `error`.
